import { type Law, type UncertainUnit } from "interfaces-mef-types/core/uncertainty";
import {
  type PlantOperatingStatesAnalysis,
  type PosDistributionFamily,
  type PosInputDistribution,
  type PosUncertainInput,
  type PosUncertainInputKind,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { decayHeatMethod, decayHeatMw, shutdownHours } from "./posDecayHeat";
import { countedHours, hoursPerOutage } from "./posOutageTypes";
import { type PosRangeRequest } from "./posRange";
import { thermalPowerMw } from "./posThermalPower";
import { readValueRange, valueRangeText } from "./posValueRange";

type PosInputAddress = Pick<PosUncertainInput, "outageTypeId" | "posId">;

interface PosInputTarget extends PosInputAddress {
  name: string;
  mean: number | undefined;
}

const INPUT_KINDS: readonly PosUncertainInputKind[] = [
  "THERMAL_POWER",
  "DECAY_HEAT_FACTOR",
  "HOURS_AFTER_SHUTDOWN",
  "DECAY_HEAT",
  "OUTAGES_PER_YEAR",
  "HOURS_PER_OUTAGE",
  "STATE_HOURS",
];

const INPUT_NAMES: Record<PosUncertainInputKind, string> = {
  THERMAL_POWER: "Thermal power (MW)",
  DECAY_HEAT_FACTOR: "Decay heat factor",
  HOURS_AFTER_SHUTDOWN: "Hours after shutdown",
  DECAY_HEAT: "Decay heat (MW)",
  OUTAGES_PER_YEAR: "Outages per year",
  HOURS_PER_OUTAGE: "Hours per outage",
  STATE_HOURS: "Hours of a state",
};

const INPUT_UNITS: Record<PosUncertainInputKind, UncertainUnit> = {
  THERMAL_POWER: "QUANTITY",
  DECAY_HEAT_FACTOR: "FACTOR",
  HOURS_AFTER_SHUTDOWN: "HOURS",
  DECAY_HEAT: "QUANTITY",
  OUTAGES_PER_YEAR: "PER_YEAR",
  HOURS_PER_OUTAGE: "HOURS",
  STATE_HOURS: "HOURS",
};

const PLANT_KINDS: readonly PosUncertainInputKind[] = ["THERMAL_POWER", "DECAY_HEAT_FACTOR"];

const CALCULATED_HEAT_KINDS: readonly PosUncertainInputKind[] = [...PLANT_KINDS, "HOURS_AFTER_SHUTDOWN"];

const ALL_STATES = "All states";

const DISTRIBUTION_FAMILIES: readonly PosDistributionFamily[] = ["NORMAL", "LOGNORMAL", "GAMMA", "MAXIMUM_ENTROPY"];

const PARAMETER_LABELS: Record<PosDistributionFamily, string> = {
  NORMAL: "SD",
  LOGNORMAL: "EF",
  GAMMA: "Shape",
  MAXIMUM_ENTROPY: "Limits",
};

const PARAMETER_NAMES: Record<PosDistributionFamily, string> = {
  NORMAL: "Standard deviation",
  LOGNORMAL: "Error factor",
  GAMMA: "Shape",
  MAXIMUM_ENTROPY: "Limits",
};

const PARAMETER_RULES: Record<PosDistributionFamily, string> = {
  NORMAL: "The SD and the 5th percentile must be above 0",
  LOGNORMAL: "The EF must be above 1",
  GAMMA: "The shape must be above 0",
  MAXIMUM_ENTROPY: "The mean must be between the limits, and no limit can be below 0",
};

const ERROR_FACTOR_LEVEL = 0.95;

const STANDARD_NORMAL_95TH = 1.6448536269514722;

function isPlantKind(kind: PosUncertainInputKind): boolean {
  return PLANT_KINDS.includes(kind);
}

function appliesTo(pos: PlantOperatingStatesAnalysis, kind: PosUncertainInputKind): boolean {
  if (kind === "DECAY_HEAT") return decayHeatMethod(pos) === "TYPED";
  return decayHeatMethod(pos) !== "TYPED" || !CALCULATED_HEAT_KINDS.includes(kind);
}

function uncertainInputs(pos: PlantOperatingStatesAnalysis): PosUncertainInput[] {
  return (pos.uncertainInputs ?? []).filter(({ kind }) => kind === undefined || appliesTo(pos, kind));
}

function isSameTarget(left: PosInputAddress, right: PosInputAddress): boolean {
  return left.outageTypeId === right.outageTypeId && left.posId === right.posId;
}

function inputTargets(pos: PlantOperatingStatesAnalysis, kind: PosUncertainInputKind): PosInputTarget[] {
  const states = pos.plantOperatingStates.map((state, index) => ({ state, stateName: state.name.length > 0 ? state.name : `State ${index + 1}` }));
  const types = (pos.outageTypes ?? []).map((type, index) => ({ type, typeName: type.name.length > 0 ? type.name : `Outage type ${index + 1}` }));
  switch (kind) {
    case "THERMAL_POWER":
      return [{ name: ALL_STATES, mean: thermalPowerMw(pos) }];
    case "DECAY_HEAT_FACTOR":
      return [{ name: ALL_STATES, mean: 1 }];
    case "HOURS_AFTER_SHUTDOWN":
      return states.map(({ state, stateName }) => ({ posId: state.uuid, name: stateName, mean: shutdownHours(state) }));
    case "DECAY_HEAT":
      return states.map(({ state, stateName }) => ({ posId: state.uuid, name: stateName, mean: decayHeatMw(pos, state) }));
    case "OUTAGES_PER_YEAR":
      return types.map(({ type, typeName }) => ({ outageTypeId: type.uuid, name: typeName, mean: type.outagesPerYear }));
    case "HOURS_PER_OUTAGE":
      return types.map(({ type, typeName }) => ({ outageTypeId: type.uuid, name: typeName, mean: hoursPerOutage(pos, type) }));
    case "STATE_HOURS": {
      const hours = types.map(({ type, typeName }) => ({ type, typeName, hoursOf: new Map(countedHours(pos, type).map((entry) => [entry.posId, entry.hours])) }));
      return states.flatMap(({ state, stateName }) => hours.map(({ type, typeName, hoursOf }) => ({ outageTypeId: type.uuid, posId: state.uuid, name: `${stateName} (${typeName})`, mean: hoursOf.get(state.uuid) })));
    }
  }
}

function inputTarget(pos: PlantOperatingStatesAnalysis, input: PosUncertainInput): PosInputTarget | undefined {
  return input.kind === undefined ? undefined : inputTargets(pos, input.kind).find((target) => isSameTarget(target, input));
}

function targetMean(target: PosInputTarget | undefined): number | undefined {
  return target?.mean !== undefined && target.mean > 0 ? target.mean : undefined;
}

function freeTargets(pos: PlantOperatingStatesAnalysis, { uuid }: PosUncertainInput, kind: PosUncertainInputKind): PosInputTarget[] {
  const others = uncertainInputs(pos).filter((other) => other.uuid !== uuid && other.kind === kind);
  return inputTargets(pos, kind).filter((target) => targetMean(target) !== undefined && !others.some((other) => isSameTarget(other, target)));
}

function targetChoices(pos: PlantOperatingStatesAnalysis, input: PosUncertainInput): PosInputTarget[] {
  const { kind } = input;
  if (kind === undefined) return [];
  const free = freeTargets(pos, input, kind);
  return inputTargets(pos, kind).filter((target) => isSameTarget(target, input) || free.some((option) => isSameTarget(option, target)));
}

function kindChoices(pos: PlantOperatingStatesAnalysis, input: PosUncertainInput): PosUncertainInputKind[] {
  const usedKinds = new Set(uncertainInputs(pos).map(({ kind }) => kind));
  return INPUT_KINDS.filter((kind) => appliesTo(pos, kind) && (kind === input.kind || !usedKinds.has(kind) || freeTargets(pos, input, kind).length > 0));
}

function fitsMean({ family, standardDeviation = 0, errorFactor = 0, shape = 0, lower = 0, upper = 0 }: PosInputDistribution, mean: number): boolean {
  switch (family) {
    case "NORMAL":
      return standardDeviation > 0 && mean > STANDARD_NORMAL_95TH * standardDeviation;
    case "LOGNORMAL":
      return errorFactor > 1;
    case "GAMMA":
      return shape > 0;
    case "MAXIMUM_ENTROPY":
      return lower >= 0 && lower < mean && mean < upper;
  }
}

function inputLaw(mean: number | undefined, distribution: PosInputDistribution | undefined): Law | undefined {
  if (mean === undefined || distribution === undefined || !fitsMean(distribution, mean)) return undefined;
  const { family, standardDeviation = 0, errorFactor = 0, shape = 0, lower = 0, upper = 0 } = distribution;
  switch (family) {
    case "NORMAL":
      return { family: "TRUNCATED", law: { family, mean, standardDeviation }, lower: 0, upper: null };
    case "LOGNORMAL":
      return { family, mean, errorFactor, level: ERROR_FACTOR_LEVEL };
    case "GAMMA":
      return { family, shape, rate: shape / mean };
    case "MAXIMUM_ENTROPY":
      return { family, lower, mean, upper };
  }
}

function inputRange(pos: PlantOperatingStatesAnalysis, input: PosUncertainInput): PosRangeRequest | undefined {
  if (input.kind === undefined) return undefined;
  const law = inputLaw(targetMean(inputTarget(pos, input)), input.distribution);
  return law === undefined ? undefined : { kind: "LAW", value: { unit: INPUT_UNITS[input.kind], law } };
}

function rangedInputs(pos: PlantOperatingStatesAnalysis): PosUncertainInput[] {
  return uncertainInputs(pos).filter((input) => inputRange(pos, input) !== undefined);
}

function parameterText({ family, standardDeviation, errorFactor, shape, lower, upper }: PosInputDistribution): string {
  switch (family) {
    case "NORMAL":
      return String(standardDeviation ?? "");
    case "LOGNORMAL":
      return String(errorFactor ?? "");
    case "GAMMA":
      return String(shape ?? "");
    case "MAXIMUM_ENTROPY":
      return valueRangeText(lower === undefined || upper === undefined ? undefined : { min: lower, max: upper });
  }
}

function typedDistribution(distribution: PosInputDistribution, text: string): PosInputDistribution {
  const { family } = distribution;
  if (text.trim().length === 0) return { family };
  const typed = readValueRange(text);
  if (typed === undefined) return distribution;
  if (family === "MAXIMUM_ENTROPY") return { family, lower: typed.min, upper: typed.max };
  if (typed.min !== typed.max) return distribution;
  switch (family) {
    case "NORMAL":
      return { family, standardDeviation: typed.min };
    case "LOGNORMAL":
      return { family, errorFactor: typed.min };
    case "GAMMA":
      return { family, shape: typed.min };
  }
}

function parameterProblem(distribution: PosInputDistribution, mean: number | undefined): string | undefined {
  const isOpen = mean === undefined || parameterText(distribution).length === 0;
  return isOpen || fitsMean(distribution, mean) ? undefined : PARAMETER_RULES[distribution.family];
}

function withUncertainInput(pos: PlantOperatingStatesAnalysis, uuid: string, change: (input: PosUncertainInput) => PosUncertainInput): PlantOperatingStatesAnalysis {
  return { ...pos, uncertainInputs: pos.uncertainInputs?.map((input) => (input.uuid === uuid ? change(input) : input)) };
}

function withUncertainInputAdded(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return { ...pos, uncertainInputs: [...(pos.uncertainInputs ?? []), { uuid }] };
}

function withUncertainInputRemoved(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return { ...pos, uncertainInputs: pos.uncertainInputs?.filter((input) => input.uuid !== uuid) };
}

function withInputKind(pos: PlantOperatingStatesAnalysis, uuid: string, kind: PosUncertainInputKind): PlantOperatingStatesAnalysis {
  return withUncertainInput(pos, uuid, () => ({ uuid, kind }));
}

function withInputTarget(pos: PlantOperatingStatesAnalysis, uuid: string, { outageTypeId, posId }: PosInputAddress): PlantOperatingStatesAnalysis {
  return withUncertainInput(pos, uuid, (input) => ({ ...input, outageTypeId, posId }));
}

function withInputDistribution(pos: PlantOperatingStatesAnalysis, uuid: string, distribution: PosInputDistribution): PlantOperatingStatesAnalysis {
  return withUncertainInput(pos, uuid, (input) => ({ ...input, distribution }));
}

export {
  DISTRIBUTION_FAMILIES,
  INPUT_NAMES,
  PARAMETER_LABELS,
  PARAMETER_NAMES,
  inputLaw,
  inputRange,
  inputTarget,
  isPlantKind,
  isSameTarget,
  kindChoices,
  parameterProblem,
  parameterText,
  rangedInputs,
  targetChoices,
  targetMean,
  typedDistribution,
  uncertainInputs,
  withInputDistribution,
  withInputKind,
  withInputTarget,
  withUncertainInputAdded,
  withUncertainInputRemoved,
  type PosInputAddress,
};
