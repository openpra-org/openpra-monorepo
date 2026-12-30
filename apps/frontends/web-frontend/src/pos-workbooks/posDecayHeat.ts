import {
  OperatingMode,
  type PlantOperatingState,
  type PlantOperatingStatesAnalysis,
  type PosDecayHeatMethod,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { thermalPowerMw } from "./posThermalPower";

interface DecayHeatPoint {
  hours: number;
  fractionOfPower: number;
}

interface DecayHeatMark {
  name: string;
  hours: number;
  fractionOfPower: number;
}

const DECAY_HEAT_METHODS: PosDecayHeatMethod[] = ["TYPED", "WIGNER_WAY", "PLANT_CURVE"];

const DECAY_HEAT_METHOD_NAMES: Record<PosDecayHeatMethod, string> = {
  TYPED: "Typed",
  WIGNER_WAY: "Wigner-Way",
  PLANT_CURVE: "Plant curve",
};

const DECAY_HEAT_UNIT = "MW";
const CALCULATED_DIGITS = 3;
const SECONDS_PER_HOUR = 3600;
const HOURS_PER_DAY = 24;

function isAtPower(state: PlantOperatingState): boolean {
  return state.operatingMode === OperatingMode.POWER;
}

function decayHeatMethod(pos: PlantOperatingStatesAnalysis): PosDecayHeatMethod {
  return pos.decayHeatMethod ?? "TYPED";
}

function decayHeatMw(pos: PlantOperatingStatesAnalysis, state: PlantOperatingState): number | undefined {
  if (isAtPower(state)) return undefined;
  const level = pos.decayHeatCharacterizations.find((entry) => entry.posId === state.uuid)?.decayHeatLevel ?? state.rcsParameters.decayHeatLevel;
  const value = level.representative > 0 ? level.representative : level.max;
  return value > 0 || state.decayHeatLevelDefined ? value : undefined;
}

function hasDecayHeat(pos: PlantOperatingStatesAnalysis): boolean {
  return pos.plantOperatingStates.some((state) => decayHeatMw(pos, state) !== undefined);
}

function withDecayHeatLevel(state: PlantOperatingState, mw: number | undefined): PlantOperatingState {
  const value = mw ?? 0;
  return {
    ...state,
    rcsParameters: { ...state.rcsParameters, decayHeatLevel: { min: value, max: value, representative: value, units: DECAY_HEAT_UNIT } },
    decayHeatLevelDefined: mw !== undefined,
  };
}

function withDecayHeatLevels(pos: PlantOperatingStatesAnalysis, level: (state: PlantOperatingState) => number | undefined): PlantOperatingStatesAnalysis {
  return {
    ...pos,
    plantOperatingStates: pos.plantOperatingStates.map((state) => withDecayHeatLevel(state, isAtPower(state) ? undefined : level(state))),
    decayHeatCharacterizations: [],
  };
}

function withDecayHeat(pos: PlantOperatingStatesAnalysis, uuid: string, mw: number | undefined): PlantOperatingStatesAnalysis {
  return withDecayHeatLevels(pos, (state) => (state.uuid === uuid ? mw : decayHeatMw(pos, state)));
}

function withDecayHeatInputChanged(pos: PlantOperatingStatesAnalysis): PlantOperatingStatesAnalysis {
  return decayHeatMethod(pos) === "TYPED" ? pos : withDecayHeatLevels(pos, () => undefined);
}

function withDecayHeatMethod(pos: PlantOperatingStatesAnalysis, method: PosDecayHeatMethod): PlantOperatingStatesAnalysis {
  return withDecayHeatInputChanged({ ...pos, decayHeatMethod: method });
}

function withDaysAtPower(pos: PlantOperatingStatesAnalysis, days: number | undefined): PlantOperatingStatesAnalysis {
  return withDecayHeatInputChanged({ ...pos, decayHeatOperatingDays: days });
}

function withHoursAfterShutdown(pos: PlantOperatingStatesAnalysis, uuid: string, hours: number | undefined): PlantOperatingStatesAnalysis {
  const next = { ...pos, plantOperatingStates: pos.plantOperatingStates.map((state) => (state.uuid === uuid ? { ...state, meanTimeAfterShutdownHours: hours } : state)) };
  return decayHeatMethod(pos) === "TYPED" ? next : withDecayHeat(next, uuid, undefined);
}

function decayHeatCurve(pos: PlantOperatingStatesAnalysis): DecayHeatPoint[] {
  return pos.decayHeatCurve?.points ?? [];
}

function usableCurve(points: DecayHeatPoint[]): DecayHeatPoint[] {
  return points.filter((point) => point.hours > 0 && point.fractionOfPower > 0).sort((left, right) => left.hours - right.hours);
}

function sameCurve(left: DecayHeatPoint[], right: DecayHeatPoint[]): boolean {
  return left.length === right.length && left.every((point, index) => point.hours === right[index].hours && point.fractionOfPower === right[index].fractionOfPower);
}

function withDecayHeatCurve(pos: PlantOperatingStatesAnalysis, change: (points: DecayHeatPoint[]) => DecayHeatPoint[]): PlantOperatingStatesAnalysis {
  const before = decayHeatCurve(pos);
  const points = change(before);
  const next = { ...pos, decayHeatCurve: { points } };
  return sameCurve(usableCurve(before), usableCurve(points)) ? next : withDecayHeatInputChanged(next);
}

function wignerWayFraction(hours: number, daysAtPower: number): number {
  const cooling = hours * SECONDS_PER_HOUR;
  const operating = daysAtPower * HOURS_PER_DAY * SECONDS_PER_HOUR;
  return 0.0622 * (Math.pow(cooling, -0.2) - Math.pow(operating + cooling, -0.2));
}

function curveFraction(points: DecayHeatPoint[], hours: number): number {
  const first = points[0];
  const last = points[points.length - 1];
  if (hours <= first.hours) return first.fractionOfPower;
  if (hours >= last.hours) return last.fractionOfPower;
  const next = points.findIndex((point) => point.hours >= hours);
  const left = points[next - 1];
  const right = points[next];
  const share = Math.log(hours / left.hours) / Math.log(right.hours / left.hours);
  return left.fractionOfPower * Math.pow(right.fractionOfPower / left.fractionOfPower, share);
}

function decayHeatFraction(pos: PlantOperatingStatesAnalysis): ((hours: number) => number) | undefined {
  const method = decayHeatMethod(pos);
  const days = pos.decayHeatOperatingDays;
  if (method === "WIGNER_WAY" && days !== undefined && days > 0) return (hours) => wignerWayFraction(hours, days);
  const curve = usableCurve(decayHeatCurve(pos));
  if (method === "PLANT_CURVE" && curve.length > 1) return (hours) => curveFraction(curve, hours);
  return undefined;
}

function shutdownHours(state: PlantOperatingState): number | undefined {
  const hours = state.meanTimeAfterShutdownHours;
  return isAtPower(state) || hours === undefined || hours <= 0 ? undefined : hours;
}

function canCalculateDecayHeat(pos: PlantOperatingStatesAnalysis): boolean {
  return thermalPowerMw(pos) !== undefined && decayHeatFraction(pos) !== undefined && pos.plantOperatingStates.some((state) => shutdownHours(state) !== undefined);
}

function withDecayHeatCalculated(pos: PlantOperatingStatesAnalysis): PlantOperatingStatesAnalysis {
  const power = thermalPowerMw(pos);
  const fraction = decayHeatFraction(pos);
  if (power === undefined || fraction === undefined) return pos;
  return withDecayHeatLevels(pos, (state) => {
    const hours = shutdownHours(state);
    return hours === undefined ? undefined : Number((fraction(hours) * power).toPrecision(CALCULATED_DIGITS));
  });
}

function decayHeatMarks(pos: PlantOperatingStatesAnalysis): DecayHeatMark[] {
  const power = thermalPowerMw(pos);
  if (power === undefined) return [];
  return pos.plantOperatingStates.flatMap((state) => {
    const hours = shutdownHours(state);
    const mw = decayHeatMw(pos, state);
    return hours === undefined || mw === undefined || mw <= 0 ? [] : [{ name: state.name, hours, fractionOfPower: mw / power }];
  });
}

export {
  DECAY_HEAT_METHODS,
  DECAY_HEAT_METHOD_NAMES,
  canCalculateDecayHeat,
  decayHeatCurve,
  decayHeatFraction,
  decayHeatMarks,
  decayHeatMethod,
  decayHeatMw,
  hasDecayHeat,
  isAtPower,
  shutdownHours,
  usableCurve,
  withDaysAtPower,
  withDecayHeat,
  withDecayHeatCalculated,
  withDecayHeatCurve,
  withDecayHeatInputChanged,
  withDecayHeatMethod,
  withHoursAfterShutdown,
  type DecayHeatMark,
  type DecayHeatPoint,
};
