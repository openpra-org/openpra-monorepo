import {
  type Law,
  type QuantilePoint,
  type UncertainExpression,
  type UncertainOperation,
  type UncertainParameter,
  type UncertainUnit,
  type UncertainValue,
} from "interfaces-mef-types/core/uncertainty";
import { type WorkbookParameterReference } from "interfaces-mef-types/modeling/references";
import { type PlantOperatingState, type PlantOperatingStatesAnalysis, type PosUncertainInputKind } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { decayHeatFraction, decayHeatMethod, decayHeatMw, shutdownHours } from "./posDecayHeat";
import { reasonsNotKept } from "./posOperatingStates";
import { HOURS_PER_YEAR, countedHours, hoursPerOutage, outageHoursPerYear, restOfYearState, stateYears } from "./posOutageTypes";
import { type PosRangeRequest } from "./posRange";
import { thermalPowerMw } from "./posThermalPower";
import { inputLaw, isSameTarget, uncertainInputs, type PosInputAddress } from "./posUncertainInputs";

type PosRangeQuantity = "hours" | "entries" | "decayHeat";

interface PosStateRanges extends Record<PosRangeQuantity, ReadonlyMap<string, PosRangeRequest>> {
  excludedHours: PosRangeRequest | undefined;
}

interface OutageInput {
  entityId: string;
  mean: number;
  law: Law | undefined;
}

interface OutageVisit {
  stateId: string;
  isKept: boolean;
  outages: OutageInput;
  hours: OutageInput;
  share: number;
}

function pointLaw(value: number): Law {
  return { family: "POINT", value };
}

function lawOfInput(pos: PlantOperatingStatesAnalysis, kind: PosUncertainInputKind, address: PosInputAddress, mean: number): Law | undefined {
  const input = uncertainInputs(pos).find((option) => option.kind === kind && isSameTarget(option, address));
  return inputLaw(mean, input?.distribution);
}

function outageVisits(pos: PlantOperatingStatesAnalysis): OutageVisit[] {
  const reasons = reasonsNotKept(pos);
  return (pos.outageTypes ?? []).flatMap((type) => {
    const { uuid: outageTypeId, outagesPerYear = 0, retained } = type;
    if (outagesPerYear <= 0) return [];
    const total = hoursPerOutage(pos, type);
    const outages: OutageInput = { entityId: `${outageTypeId}:n`, mean: outagesPerYear, law: lawOfInput(pos, "OUTAGES_PER_YEAR", { outageTypeId }, outagesPerYear) };
    const perOutage: OutageInput = { entityId: `${outageTypeId}:h`, mean: total, law: lawOfInput(pos, "HOURS_PER_OUTAGE", { outageTypeId }, total) };
    return countedHours(pos, type)
      .filter(({ hours }) => hours > 0)
      .map(({ posId, hours }): OutageVisit => {
        const visit = { stateId: posId, isKept: retained && !reasons.has(posId), outages };
        const law = lawOfInput(pos, "STATE_HOURS", { outageTypeId, posId }, hours);
        return law === undefined ? { ...visit, hours: perOutage, share: hours / total } : { ...visit, hours: { entityId: `${outageTypeId}:${posId}`, mean: hours, law }, share: 1 };
      });
  });
}

function isUncertain({ outages, hours }: OutageVisit): boolean {
  return outages.law !== undefined || hours.law !== undefined;
}

function valueNode(unit: UncertainUnit, value: number): UncertainExpression {
  return { node: "VALUE", value: { unit, law: pointLaw(value) } };
}

function operationNode(operation: UncertainOperation, operands: UncertainExpression[]): UncertainExpression {
  return { node: "OPERATION", operation, operands };
}

function sumNode(terms: UncertainExpression[]): UncertainExpression {
  return terms.length === 1 ? terms[0] : operationNode("ADD", terms);
}

function inputReference(pos: PlantOperatingStatesAnalysis, { entityId }: OutageInput): WorkbookParameterReference {
  return { referenceType: "WORKBOOK_PARAMETER", workbookId: pos.uuid, entityId };
}

function inputNode(pos: PlantOperatingStatesAnalysis, input: OutageInput, unit: UncertainUnit): UncertainExpression {
  return input.law === undefined ? valueNode(unit, input.mean) : { node: "PARAMETER", reference: inputReference(pos, input) };
}

function hoursNode(pos: PlantOperatingStatesAnalysis, { outages, hours, share }: OutageVisit): UncertainExpression {
  return operationNode("MULTIPLY", [inputNode(pos, outages, "FACTOR"), inputNode(pos, hours, "HOURS"), valueNode("FACTOR", share)]);
}

function inputParameters(pos: PlantOperatingStatesAnalysis, inputs: OutageInput[], unit: UncertainUnit): UncertainParameter[] {
  const parameters = new Map<string, UncertainParameter>();
  inputs.forEach((input) => {
    if (input.law !== undefined) parameters.set(input.entityId, { reference: inputReference(pos, input), expression: { node: "VALUE", value: { unit, law: input.law } } });
  });
  return [...parameters.values()];
}

function hoursSum(pos: PlantOperatingStatesAnalysis, visits: OutageVisit[], total: (hours: UncertainExpression) => UncertainExpression): PosRangeRequest | undefined {
  if (!visits.some(isUncertain)) return undefined;
  return {
    kind: "SUM",
    expression: total(sumNode(visits.map((visit) => hoursNode(pos, visit)))),
    unit: "HOURS",
    parameters: [...inputParameters(pos, visits.map(({ outages }) => outages), "FACTOR"), ...inputParameters(pos, visits.map(({ hours }) => hours), "HOURS")],
  };
}

function outageHoursRange(pos: PlantOperatingStatesAnalysis, visits: OutageVisit[]): PosRangeRequest | undefined {
  return hoursSum(pos, visits, (hours) => hours);
}

function restOfYearRange(pos: PlantOperatingStatesAnalysis, visits: OutageVisit[]): PosRangeRequest | undefined {
  return hoursSum(pos, visits, (hours) => operationNode("SUBTRACT", [valueNode("HOURS", HOURS_PER_YEAR), hours]));
}

function stateHoursRange(pos: PlantOperatingStatesAnalysis, visits: OutageVisit[]): PosRangeRequest | undefined {
  if (visits.length !== 1) return outageHoursRange(pos, visits);
  const [visit] = visits;
  if (!isUncertain(visit)) return undefined;
  const { outages, hours, share } = visit;
  return { kind: "LAW", value: { unit: "HOURS", law: { family: "PRODUCT", factors: [outages.law ?? pointLaw(outages.mean), hours.law ?? pointLaw(hours.mean), pointLaw(share)] } } };
}

function entriesRange(pos: PlantOperatingStatesAnalysis, visits: OutageVisit[]): PosRangeRequest | undefined {
  const outages = visits.map((visit) => visit.outages);
  const law = outages.find((input) => input.law !== undefined)?.law;
  if (law === undefined) return undefined;
  if (outages.length === 1) return { kind: "LAW", value: { unit: "PER_YEAR", law } };
  return { kind: "SUM", expression: sumNode(outages.map((input) => inputNode(pos, input, "FACTOR"))), unit: "FACTOR", parameters: inputParameters(pos, outages, "FACTOR") };
}

function heatShareLaw(time: readonly QuantilePoint[], share: (hours: number) => number): Law {
  const last = time.length - 1;
  const points = time.map(({ probability, value }, index): QuantilePoint => ({ probability: index === 0 ? 1 : index === last ? 0 : 1 - probability, value: share(value) }));
  return { family: "TABULATED", points: points.reverse(), scale: "LINEAR" };
}

function decayHeatRange(pos: PlantOperatingStatesAnalysis, state: PlantOperatingState): PosRangeRequest | undefined {
  const posId = state.uuid;
  const mw = decayHeatMw(pos, state);
  if (mw === undefined) return undefined;
  if (decayHeatMethod(pos) === "TYPED") {
    const law = lawOfInput(pos, "DECAY_HEAT", { posId }, mw);
    return law === undefined ? undefined : { kind: "LAW", value: { unit: "QUANTITY", law } };
  }
  const share = decayHeatFraction(pos);
  const powerMw = thermalPowerMw(pos);
  const hours = shutdownHours(state);
  if (share === undefined || powerMw === undefined || hours === undefined) return undefined;
  const power = lawOfInput(pos, "THERMAL_POWER", {}, powerMw);
  const factor = lawOfInput(pos, "DECAY_HEAT_FACTOR", {}, 1);
  const time = lawOfInput(pos, "HOURS_AFTER_SHUTDOWN", { posId }, hours);
  const heat = (shareLaw: Law): UncertainValue => ({ unit: "QUANTITY", law: { family: "PRODUCT", factors: [power ?? pointLaw(powerMw), factor ?? pointLaw(1), shareLaw] } });
  if (time !== undefined) return { kind: "DECAY_HEAT", time: { unit: "HOURS", law: time }, heatAfter: (quantiles) => heat(heatShareLaw(quantiles, share)) };
  return power === undefined && factor === undefined ? undefined : { kind: "LAW", value: heat(pointLaw(share(hours))) };
}

function requestsOf(states: PlantOperatingState[], request: (state: PlantOperatingState) => PosRangeRequest | undefined): ReadonlyMap<string, PosRangeRequest> {
  return new Map(
    states.flatMap((state): [string, PosRangeRequest][] => {
      const range = request(state);
      return range === undefined ? [] : [[state.uuid, range]];
    }),
  );
}

function stateRanges(pos: PlantOperatingStatesAnalysis): PosStateRanges {
  const reasons = reasonsNotKept(pos);
  const rest = restOfYearState(pos)?.uuid;
  const states = pos.plantOperatingStates.filter(({ uuid }) => !reasons.has(uuid));
  const visits = outageVisits(pos);
  const keptVisits = visits.filter(({ isKept }) => isKept);
  const visitsTo = ({ uuid }: PlantOperatingState): OutageVisit[] => keptVisits.filter(({ stateId }) => stateId === uuid);
  const isRestExcluded = rest !== undefined && reasons.has(rest);
  return {
    hours: requestsOf(states, (state) => (state.uuid === rest ? restOfYearRange(pos, visits) : stateHoursRange(pos, visitsTo(state)))),
    entries: requestsOf(states, (state) => entriesRange(pos, visitsTo(state))),
    decayHeat: requestsOf(states, (state) => decayHeatRange(pos, state)),
    excludedHours: isRestExcluded ? restOfYearRange(pos, keptVisits) : outageHoursRange(pos, visits.filter(({ isKept }) => !isKept)),
  };
}

function hoursInYear(pos: PlantOperatingStatesAnalysis): number {
  if (restOfYearState(pos) !== undefined) return HOURS_PER_YEAR;
  return (pos.outageTypes ?? []).reduce((total, type) => total + outageHoursPerYear(pos, type), 0);
}

function excludedHours(pos: PlantOperatingStatesAnalysis): number {
  const years = stateYears(pos);
  const inTypes = (pos.outageTypes ?? []).filter(({ retained }) => !retained).map((type) => outageHoursPerYear(pos, type));
  const inStates = [...reasonsNotKept(pos).keys()].map((stateId) => years.get(stateId)?.hours ?? 0);
  return [...inTypes, ...inStates].reduce((total, hours) => total + hours, 0);
}

export { excludedHours, hoursInYear, stateRanges, type PosRangeQuantity };
