import {
  POS_SR_CATALOG,
  type PlantOperatingState,
  type PlantOperatingStatesAnalysis,
  type PosOutageStateHours,
  type PosOutageType,
  type PosUncertainInput,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { posAssumptions } from "./posAssumptions";
import { type PosDaOutage } from "./posDaLinks";
import { decayHeatFraction, decayHeatMethod, decayHeatMw, isAtPower, shutdownHours } from "./posDecayHeat";
import { DURATION_INPUTS, STATE_INPUTS, evidenceCountText, evidencesOfStep, type PosEvidenceInputGroup } from "./posDocumentEvidences";
import { reasonsNotKept, stateTemperature, temperatureUnit } from "./posOperatingStates";
import { hoursPerOutage, restOfYearState, stateYears, withOutageTypes } from "./posOutageTypes";
import { OUTAGE_TYPES_PER_PAGE, POS_CARDS, POS_FIELDS, nameOr, pageOf, type PosPlace } from "./posPlaces";
import { radioactiveSources } from "./posRadioactiveSources";
import { thermalPowerMw } from "./posThermalPower";
import { INPUT_NAMES, PARAMETER_NAMES, inputRange, inputTarget, isPlantKind, parameterProblem, targetMean, uncertainInputs } from "./posUncertainInputs";
import { POS_STEPS } from "./posViewData";

interface PosFinding {
  text: string;
  place: PosPlace;
}

type PosFindings = readonly (PosFinding | undefined)[];

type PosInputGap = "INPUT" | "THERMAL_POWER" | "TARGET" | "MEAN" | "DISTRIBUTION" | "PARAMETER";

interface PosConformanceRow extends PosFinding {
  id: string;
  requirements: readonly string[];
}

interface PosConformanceCheck extends PosConformanceRow {
  isMet: boolean;
}

interface PosRequirement {
  code: string;
  isMet: boolean;
  evidence: string;
}

interface PosConformance {
  checks: PosConformanceCheck[];
  requirements: PosRequirement[];
  notApplicable: PosConformanceRow;
}

interface PosListed<T> {
  item: T;
  place: number;
  name: string;
}

interface PosFacts {
  pos: PlantOperatingStatesAnalysis;
  states: PosListed<PlantOperatingState>[];
  keptStates: PosListed<PlantOperatingState>[];
  types: PosListed<PosOutageType>[];
  keptTypes: PosListed<PosOutageType>[];
  reasons: ReadonlyMap<string, string>;
  restState: PosListed<PlantOperatingState> | undefined;
  isPowerOnly: boolean;
}

const NAMES_SHOWN = 3;
const NAME_SEPARATOR = " · ";
const CURVE_POINTS_NEEDED = 2;
const HAZARD_REQUIREMENT = "POS-A10";

const SOURCES_PLACE: PosPlace = { stepId: "setup", card: POS_CARDS.sources };
const STATES_PLACE: PosPlace = { stepId: "states", card: POS_CARDS.states };
const ASSUMPTIONS_PLACE: PosPlace = { stepId: "states", card: POS_CARDS.assumptions };
const OUTAGE_TYPES_PLACE: PosPlace = { stepId: "durations", card: POS_CARDS.outageTypes };
const HOURS_PLACE: PosPlace = { stepId: "durations", card: POS_CARDS.stateHours };
const INPUTS_PLACE: PosPlace = { stepId: "uncertainty", card: POS_CARDS.uncertainInputs };
const DOCUMENTS_PLACE: PosPlace = { stepId: "draft", card: POS_CARDS.documents };
const COMMENTS_PLACE: PosPlace = { stepId: "review", card: POS_CARDS.comments };

const ENTER_THERMAL_POWER: PosFinding = { text: "Enter the thermal power", place: { stepId: "setup", card: POS_CARDS.plant, fields: [POS_FIELDS.thermalPower] } };

const NEED_STATES = ["POS-A3", "POS-A4", "POS-A5", "POS-A9", "POS-A10", "POS-B2", "POS-B7", "POS-C1", "POS-C4", "POS-D1"];
const NEED_OUTAGE_TYPES = ["POS-A1", "POS-A5", "POS-B1", "POS-C1", "POS-D1"];
const DEFINITION_UNCERTAINTY = ["POS-A12", "POS-D2"];
const MISSING_DETAIL = ["POS-A13", "POS-D3"];

function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function listed<T extends { name: string }>(items: readonly T[], noun: string): PosListed<T>[] {
  return items.map((item, index) => ({ item, place: index + 1, name: nameOr(item.name, `${noun} ${index + 1}`) }));
}

function isUnnamed({ item }: PosListed<{ name: string }>): boolean {
  return item.name.trim().length === 0;
}

function namesText(names: readonly string[], noun: string): string {
  const shown = names.slice(0, NAMES_SHOWN).join(NAME_SEPARATOR);
  if (names.length === 1) return shown;
  const more = names.length - NAMES_SHOWN;
  return `${counted(names.length, noun)}: ${shown}${more > 0 ? ` and ${more} more` : ""}`;
}

function missingIn<T>(items: readonly PosListed<T>[], noun: string, order: string, placeOf: (first: PosListed<T>) => PosPlace): PosFinding | undefined {
  if (items.length === 0) return undefined;
  return { text: `${order} ${namesText(items.map(({ name }) => name), noun)}`, place: placeOf(items[0]) };
}

function checksOf(id: string, requirements: readonly string[], met: PosFinding, open: PosFindings): PosConformanceCheck[] {
  const missing = open.filter((finding) => finding !== undefined);
  if (missing.length === 0) return [{ id, requirements, isMet: true, ...met }];
  return missing.map((finding, index) => ({ id: `${id} ${index + 1}`, requirements, isMet: false, ...finding }));
}

function allKeptText(count: number, noun: string): string {
  return count === 1 ? `1 ${noun} kept` : `All ${counted(count, noun)} kept`;
}

function inState(field: (place: number) => string): (state: PosListed<PlantOperatingState>) => PosPlace {
  return ({ place }) => ({ ...STATES_PLACE, fields: [field(place)], pages: [{ view: "states.page", page: pageOf(place) }] });
}

function inOutageType(field: (place: number) => string): (type: PosListed<PosOutageType>) => PosPlace {
  return ({ place }) => ({ ...OUTAGE_TYPES_PLACE, fields: [field(place)], pages: [{ view: "durations.outages.page", page: pageOf(place) }] });
}

function factsOf(saved: PlantOperatingStatesAnalysis, daOutages: readonly PosDaOutage[]): PosFacts {
  const pos = withOutageTypes(saved, daOutages);
  const reasons = reasonsNotKept(pos);
  const states = listed(pos.plantOperatingStates, "state");
  const keptStates = states.filter(({ item }) => !reasons.has(item.uuid));
  const types = listed(pos.outageTypes ?? [], "outage type");
  const rest = restOfYearState(pos);
  return {
    pos,
    states,
    keptStates,
    types,
    keptTypes: types.filter(({ item }) => item.retained),
    reasons,
    restState: states.find(({ item }) => item === rest),
    isPowerOnly: pos.capabilityCategory === "CC-I" && types.length === 0 && keptStates.length > 0 && keptStates.every(({ item }) => item === rest),
  };
}

function sourceChecks({ pos }: PosFacts): PosConformanceCheck[] {
  const sources = listed(radioactiveSources(pos), "source");
  const open =
    sources.length === 0
      ? { text: "Add the sources of radioactive material", place: { ...SOURCES_PLACE, fields: [POS_FIELDS.addSource] } }
      : missingIn(sources.filter(isUnnamed), "source", "Enter the name of", ({ place }) => ({ ...SOURCES_PLACE, fields: [POS_FIELDS.sourceName(place)], pages: [{ view: "scope.sources.page", page: pageOf(place) }] }));
  return checksOf("sources", ["POS-A3"], { text: `${counted(sources.length, "source")} of radioactive material`, place: SOURCES_PLACE }, [open]);
}

function missingInStates({ pos, states, keptStates }: PosFacts): PosFindings {
  if (states.length === 0) return [{ text: "Add the operating states", place: { ...STATES_PLACE, fields: [POS_FIELDS.addState] } }];
  if (keptStates.length === 0) return [{ text: "Keep at least one state", place: inState(POS_FIELDS.keepState)(states[0]) }];
  const unit = temperatureUnit(pos);
  return [
    missingIn(states.filter(isUnnamed), "state", "Enter the name of", inState(POS_FIELDS.stateName)),
    missingIn(keptStates.filter(({ item }) => stateTemperature(item, unit) === undefined), "state", "Enter the temperature of", inState(POS_FIELDS.stateTemperature)),
  ];
}

function stateChecks(facts: PosFacts): PosConformanceCheck[] {
  const kept = facts.keptStates.length;
  const noun = kept === facts.states.length ? "state" : "kept state";
  return checksOf("states", kept === 0 ? NEED_STATES : ["POS-A3", "POS-A9", "POS-D1"], { text: `${counted(kept, noun)} with a mode and a temperature`, place: STATES_PLACE }, missingInStates(facts));
}

function missingForDecayHeat(pos: PlantOperatingStatesAnalysis, shutdownStates: PosListed<PlantOperatingState>[]): PosFindings {
  const withoutHeat = shutdownStates.filter(({ item }) => decayHeatMw(pos, item) === undefined);
  const method = decayHeatMethod(pos);
  if (method === "TYPED") return [missingIn(withoutHeat, "state", "Enter the decay heat of", inState(POS_FIELDS.stateDecayHeat))];
  if (withoutHeat.length === 0) return [];
  const methodInput =
    method === "WIGNER_WAY"
      ? { text: "Enter the days at power", place: { ...STATES_PLACE, fields: [POS_FIELDS.daysAtPower] } }
      : { text: `Enter ${CURVE_POINTS_NEEDED} or more points of the decay heat curve`, place: { stepId: "states", card: POS_CARDS.decayHeatCurve, fields: [POS_FIELDS.addCurvePoint] } };
  const inputs = [
    thermalPowerMw(pos) === undefined ? ENTER_THERMAL_POWER : undefined,
    decayHeatFraction(pos) === undefined ? methodInput : undefined,
    missingIn(shutdownStates.filter(({ item }) => shutdownHours(item) === undefined), "state", "Enter the hours after shutdown of", inState(POS_FIELDS.stateShutdownHours)),
  ];
  return inputs.every((input) => input === undefined) ? [{ text: "Calculate the decay heat", place: { ...STATES_PLACE, fields: [POS_FIELDS.calculateDecayHeat] } }] : inputs;
}

function decayHeatChecks({ pos, keptStates }: PosFacts): PosConformanceCheck[] {
  if (keptStates.length === 0) return [];
  const shutdownStates = keptStates.filter(({ item }) => !isAtPower(item));
  if (shutdownStates.length === 0) return checksOf("decay heat", ["POS-C4"], { text: "No shutdown state", place: STATES_PLACE }, []);
  const requirements = decayHeatMethod(pos) === "TYPED" ? ["POS-A9", "POS-C4", "POS-D1"] : ["POS-A9", "POS-C1", "POS-C4", "POS-D1"];
  return checksOf("decay heat", requirements, { text: `${counted(shutdownStates.length, "shutdown state")} with a decay heat`, place: STATES_PLACE }, missingForDecayHeat(pos, shutdownStates));
}

function excludedStateChecks({ states, reasons }: PosFacts): PosConformanceCheck[] {
  if (states.length === 0) return [];
  const excluded = states.filter(({ item }) => reasons.has(item.uuid));
  const toReason = inState(POS_FIELDS.stateReason);
  const met = excluded.length === 0 ? { text: allKeptText(states.length, "state"), place: STATES_PLACE } : { text: `${counted(excluded.length, "excluded state")} with a reason`, place: toReason(excluded[0]) };
  return checksOf("excluded states", ["POS-B2", "POS-B7", "POS-D2"], met, [missingIn(excluded.filter(({ item }) => (reasons.get(item.uuid) ?? "").trim().length === 0), "state", "Enter the reason for the exclusion of", toReason)]);
}

function isUncertaintyInAssumptions(pos: PlantOperatingStatesAnalysis): boolean {
  return uncertainInputs(pos).length === 0 && posAssumptions(pos).length > 0;
}

function assumptionChecks({ pos }: PosFacts): PosConformanceCheck[] {
  const assumptions = listed(posAssumptions(pos).map(({ description }) => ({ name: description })), "assumption");
  const open =
    assumptions.length === 0
      ? { text: "Add an assumption", place: { ...ASSUMPTIONS_PLACE, fields: [POS_FIELDS.addAssumption] } }
      : missingIn(assumptions.filter(isUnnamed), "assumption", "Enter the text of", ({ place }) => ({ ...ASSUMPTIONS_PLACE, fields: [POS_FIELDS.assumption(place)], pages: [{ view: "states.assumptions.page", page: pageOf(place) }] }));
  const requirements = isUncertaintyInAssumptions(pos) ? [...DEFINITION_UNCERTAINTY, ...MISSING_DETAIL] : MISSING_DETAIL;
  return checksOf("assumptions", requirements, { text: counted(assumptions.length, "assumption"), place: ASSUMPTIONS_PLACE }, [open]);
}

function missingInOutageTypes({ types, keptTypes }: PosFacts): PosFindings {
  if (types.length === 0) return [{ text: "Add the outage types", place: { ...OUTAGE_TYPES_PLACE, fields: [POS_FIELDS.addOutageType] } }];
  if (keptTypes.length === 0) return [{ text: "Keep at least one outage type", place: inOutageType(POS_FIELDS.keepOutageType)(types[0]) }];
  return [missingIn(types.filter(isUnnamed), "outage type", "Enter the name of", inOutageType(POS_FIELDS.outageTypeName))];
}

function outageTypeChecks(facts: PosFacts): PosConformanceCheck[] {
  const { types, keptTypes, isPowerOnly } = facts;
  if (isPowerOnly) return checksOf("outage types", ["POS-A1", "POS-B1"], { text: "Power operation only", place: OUTAGE_TYPES_PLACE }, []);
  return checksOf("outage types", keptTypes.length === 0 ? NEED_OUTAGE_TYPES : ["POS-A1", "POS-B1", "POS-D1"], { text: counted(types.length, "outage type"), place: OUTAGE_TYPES_PLACE }, missingInOutageTypes(facts));
}

function inHours(state: PosListed<PlantOperatingState> | undefined, type: PosListed<PosOutageType> | undefined): PosPlace {
  if (state === undefined || type === undefined) return HOURS_PLACE;
  return {
    ...HOURS_PLACE,
    fields: [POS_FIELDS.stateHours(state.name, type.name)],
    pages: [
      { view: "durations.states.page", page: pageOf(state.place) },
      { view: "durations.types.page", page: pageOf(type.place, OUTAGE_TYPES_PER_PAGE) },
    ],
  };
}

function missingHours({ pos, keptStates, keptTypes, reasons, restState }: PosFacts): PosFindings {
  const hoursIn = (state: PosListed<PlantOperatingState>, type: PosListed<PosOutageType>): PosOutageStateHours | undefined => type.item.stateHours.find(({ posId }) => posId === state.item.uuid);
  const isTyped = (state: PosListed<PlantOperatingState>, type: PosListed<PosOutageType>): boolean => hoursIn(state, type)?.valueFrom !== "DA";
  const outageStates = keptStates.filter((state) => state !== restState);
  const restHours = restState === undefined ? undefined : stateYears(pos).get(restState.item.uuid)?.hours;
  const typesWithoutHours = keptTypes.filter(({ item }) => hoursPerOutage(pos, item) <= 0);
  const statesWithoutHours = typesWithoutHours.length > 0 ? [] : outageStates.filter((state) => keptTypes.every((type) => (hoursIn(state, type)?.hours ?? 0) <= 0));
  const isYearFull = restState !== undefined && restHours !== undefined && (restHours < 0 || (restHours === 0 && !reasons.has(restState.item.uuid)));
  const noOutageHours =
    outageStates.length === 0 && typesWithoutHours.length > 0
      ? { text: "Add a state for the outages", place: { ...STATES_PLACE, fields: [POS_FIELDS.addState] } }
      : missingIn(typesWithoutHours, "outage type", "Enter the hours of", (type) => inHours(outageStates.find((state) => isTyped(state, type)), type));
  return [
    isYearFull ? { text: `Reduce the outage hours, because no hours are left for ${restState.name}`, place: OUTAGE_TYPES_PLACE } : undefined,
    missingIn(keptTypes.filter(({ item }) => (item.outagesPerYear ?? 0) <= 0), "outage type", "Enter the outages per year of", inOutageType(POS_FIELDS.outagesPerYear)),
    noOutageHours,
    missingIn(statesWithoutHours, "state", "Enter the hours of", (state) => inHours(state, keptTypes.find((type) => isTyped(state, type)))),
  ];
}

function hourChecks(facts: PosFacts): PosConformanceCheck[] {
  const { keptStates, keptTypes, isPowerOnly } = facts;
  if (keptStates.length === 0 || (keptTypes.length === 0 && !isPowerOnly)) return [];
  return checksOf("hours", ["POS-A5", "POS-C1", "POS-D1"], { text: `${counted(keptStates.length, "state")} with hours per year`, place: HOURS_PLACE }, missingHours(facts));
}

function excludedOutageTypeChecks({ types }: PosFacts): PosConformanceCheck[] {
  if (types.length === 0) return [];
  const excluded = types.filter(({ item }) => !item.retained);
  const toReason = inOutageType(POS_FIELDS.outageTypeReason);
  const met = excluded.length === 0 ? { text: allKeptText(types.length, "outage type"), place: OUTAGE_TYPES_PLACE } : { text: `${counted(excluded.length, "excluded outage type")} with a reason`, place: toReason(excluded[0]) };
  return checksOf("excluded outage types", ["POS-B1", "POS-B7", "POS-D2"], met, [missingIn(excluded.filter(({ item }) => item.justification.trim().length === 0), "outage type", "Enter the reason for the exclusion of", toReason)]);
}

function inputGap(pos: PlantOperatingStatesAnalysis, input: PosUncertainInput): PosInputGap | undefined {
  const { kind, distribution } = input;
  if (kind === undefined) return "INPUT";
  const target = inputTarget(pos, input);
  if (targetMean(target) === undefined) {
    if (isPlantKind(kind)) return "THERMAL_POWER";
    return target === undefined ? "TARGET" : "MEAN";
  }
  if (distribution === undefined) return "DISTRIBUTION";
  return inputRange(pos, input) === undefined ? "PARAMETER" : undefined;
}

function inputName(pos: PlantOperatingStatesAnalysis, input: PosUncertainInput, place: number): string {
  const { kind } = input;
  const target = inputTarget(pos, input);
  if (kind === undefined || (target !== undefined && targetMean(target) === undefined)) return `input ${place}`;
  return target === undefined || isPlantKind(kind) ? INPUT_NAMES[kind] : `${INPUT_NAMES[kind]} for ${target.name}`;
}

function inInput(field: (place: number) => string): (input: PosListed<PosUncertainInput>) => PosPlace {
  return ({ place }) => ({ ...INPUTS_PLACE, fields: [field(place)], pages: [{ view: "uncertainty.inputs.page", page: pageOf(place) }] });
}

function missingParameter(pos: PlantOperatingStatesAnalysis, input: PosListed<PosUncertainInput>): PosFinding | undefined {
  const { distribution } = input.item;
  if (distribution === undefined) return undefined;
  const parameter = PARAMETER_NAMES[distribution.family];
  const subject = `the ${parameter.toLowerCase()} of ${input.name}`;
  const problem = parameterProblem(distribution, targetMean(inputTarget(pos, input.item)));
  return {
    text: problem === undefined ? `Enter ${subject}` : `Correct ${subject}: ${problem}`,
    place: inInput((place) => POS_FIELDS.inputParameter(parameter, place))(input),
  };
}

function missingInInputs(pos: PlantOperatingStatesAnalysis, inputs: PosListed<PosUncertainInput>[]): PosFindings {
  if (inputs.length === 0) return [{ text: "Add an uncertain input", place: { ...INPUTS_PLACE, fields: [POS_FIELDS.addInput] } }];
  const withGap = (gap: PosInputGap): PosListed<PosUncertainInput>[] => inputs.filter(({ item }) => inputGap(pos, item) === gap);
  return [
    withGap("THERMAL_POWER").length > 0 ? ENTER_THERMAL_POWER : undefined,
    missingIn(withGap("INPUT"), "input", "Choose", inInput(POS_FIELDS.input)),
    missingIn(withGap("TARGET"), "input", "Choose a state or outage type for", inInput(POS_FIELDS.inputTarget)),
    missingIn(withGap("MEAN"), "input", "Choose a state or outage type with a mean for", inInput(POS_FIELDS.inputTarget)),
    missingIn(withGap("DISTRIBUTION"), "input", "Choose the distribution of", inInput(POS_FIELDS.inputDistribution)),
    ...withGap("PARAMETER").map((input) => missingParameter(pos, input)),
  ];
}

function uncertaintyChecks({ pos }: PosFacts): PosConformanceCheck[] {
  if (isUncertaintyInAssumptions(pos)) return [];
  const inputs = uncertainInputs(pos).map((item, index): PosListed<PosUncertainInput> => ({ item, place: index + 1, name: inputName(pos, item, index + 1) }));
  return checksOf("uncertainty", DEFINITION_UNCERTAINTY, { text: `${counted(inputs.length, "input")} with a range`, place: INPUTS_PLACE }, missingInInputs(pos, inputs));
}

function checksOfEvidences(pos: PlantOperatingStatesAnalysis, requirement: string, group: PosEvidenceInputGroup): PosConformanceCheck[] {
  const subject = group.step.toLowerCase();
  const evidences = evidencesOfStep(pos, group).length;
  const open = evidences === 0 ? { text: `Mark the evidence for the ${subject} in a document`, place: { ...DOCUMENTS_PLACE, fields: [POS_FIELDS.editDocument, POS_FIELDS.uploadDocument] } } : undefined;
  return checksOf(`evidences of ${subject}`, [requirement], { text: `${evidenceCountText(evidences)} for the ${subject}`, place: DOCUMENTS_PLACE }, [open]);
}

function evidenceChecks({ pos }: PosFacts): PosConformanceCheck[] {
  return [...checksOfEvidences(pos, "POS-A4", STATE_INPUTS), ...checksOfEvidences(pos, "POS-C5", DURATION_INPUTS)];
}

function hazardChecks({ pos, keptStates }: PosFacts): PosConformanceCheck[] {
  if (keptStates.length === 0) return [];
  const check = { id: "hazards", requirements: [HAZARD_REQUIREMENT] };
  if (!pos.includesNonInternalHazardGroups) return [{ ...check, isMet: true, text: "Internal events only", place: { stepId: "draft", card: POS_CARDS.conformanceCheck, fields: [POS_FIELDS.otherHazards] } }];
  const comments = pos.internalReviewComments.comments.filter(({ associatedSr }) => associatedSr === HAZARD_REQUIREMENT);
  if (comments.length === 0) return [{ ...check, isMet: false, text: "A reviewer must comment on the other hazards", place: { ...COMMENTS_PLACE, fields: [POS_FIELDS.newComment], commentOn: HAZARD_REQUIREMENT } }];
  const open = comments.filter(({ resolved }) => !resolved).length;
  const isMet = open === 0;
  const text = isMet ? `${counted(comments.length, "resolved comment")} on the other hazards` : `Resolve ${open === 1 ? "the comment" : `${open} comments`} on the other hazards`;
  return [{ ...check, isMet, text, place: { ...COMMENTS_PLACE, fields: [POS_FIELDS.comment(HAZARD_REQUIREMENT, isMet)] } }];
}

const CHECKS: readonly ((facts: PosFacts) => PosConformanceCheck[])[] = [
  sourceChecks,
  stateChecks,
  decayHeatChecks,
  excludedStateChecks,
  assumptionChecks,
  outageTypeChecks,
  hourChecks,
  excludedOutageTypeChecks,
  uncertaintyChecks,
  evidenceChecks,
  hazardChecks,
];

function withoutRepeats(checks: readonly PosConformanceCheck[]): PosConformanceCheck[] {
  const byText = new Map<string, PosConformanceCheck>();
  checks.forEach((check) => {
    const same = byText.get(check.text);
    byText.set(check.text, same === undefined ? check : { ...same, requirements: [...same.requirements, ...check.requirements] });
  });
  return [...byText.values()];
}

function stepIndex({ place }: PosConformanceCheck): number {
  return POS_STEPS.findIndex(({ id }) => id === place.stepId);
}

function posConformance(pos: PlantOperatingStatesAnalysis, daOutages: readonly PosDaOutage[] = []): PosConformance {
  const facts = factsOf(pos, daOutages);
  const allCodes = Object.keys(POS_SR_CATALOG);
  const codes = allCodes.filter((code) => POS_SR_CATALOG[code].stages.includes(pos.plantStage));
  const checks = withoutRepeats(CHECKS.flatMap((check) => check(facts)))
    .map((check) => ({ ...check, requirements: codes.filter((code) => check.requirements.includes(code)) }))
    .filter(({ requirements }) => requirements.length > 0)
    .sort((left, right) => stepIndex(left) - stepIndex(right));
  return {
    checks,
    requirements: codes.map((code) => {
      const own = checks.filter(({ requirements }) => requirements.includes(code));
      return { code, isMet: own.every(({ isMet }) => isMet), evidence: own.map(({ text }) => `${text}.`).join(" ") };
    }),
    notApplicable: {
      id: "plant stage",
      requirements: allCodes.filter((code) => !codes.includes(code)),
      text: pos.plantStage === "OPERATIONAL" ? "Only for a pre-operational plant" : "Only for an operational plant",
      place: { stepId: "draft", card: POS_CARDS.conformanceCheck, fields: [POS_FIELDS.plantStage] },
    },
  };
}

function requirementsMetText({ requirements }: PosConformance): string {
  return `${requirements.filter(({ isMet }) => isMet).length} of ${requirements.length}`;
}

export { posConformance, requirementsMetText, type PosConformance, type PosConformanceCheck, type PosConformanceRow };
