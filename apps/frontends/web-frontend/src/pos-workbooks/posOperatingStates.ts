import {
  OperatingMode,
  type PlantOperatingState,
  type PlantOperatingStatesAnalysis,
  type PosTemperatureUnit,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { assumptionStateId, posAssumptions, withPosAssumptions } from "./posAssumptions";
import { openBarriers, sourceBarriers, withStateBarriers } from "./posBarriers";
import { decayHeatMw, isAtPower, withDecayHeat } from "./posDecayHeat";
import { withoutStateInputs } from "./posOutageTypes";
import { radioactiveSources, withScopeSources } from "./posRadioactiveSources";
import { readValueRange, type PosValueRange } from "./posValueRange";

type OperatingStateEdit = Partial<Pick<PlantOperatingState, "name">>;

const OPERATING_MODES = Object.values(OperatingMode);

const OPERATING_MODE_NAMES: Record<OperatingMode, string> = {
  [OperatingMode.POWER]: "Power",
  [OperatingMode.STARTUP]: "Startup",
  [OperatingMode.SHUTDOWN]: "Shutdown",
  [OperatingMode.REFUELING]: "Refueling",
  [OperatingMode.MAINTENANCE]: "Maintenance",
};

const TEMPERATURE_UNITS: PosTemperatureUnit[] = ["°F", "°C"];

function savedTemperatureUnit(state: PlantOperatingState): PosTemperatureUnit | undefined {
  const letter = (state.rcsParameters.reactorCoolantTemperature?.units ?? "").trim().slice(-1).toUpperCase();
  return TEMPERATURE_UNITS.find((unit) => unit.endsWith(letter) && letter.length > 0);
}

function temperatureUnit(pos: PlantOperatingStatesAnalysis): PosTemperatureUnit {
  return pos.temperatureUnit ?? pos.plantOperatingStates.map(savedTemperatureUnit).find((unit) => unit !== undefined) ?? "°C";
}

function inUnit(value: number, from: PosTemperatureUnit, to: PosTemperatureUnit): number {
  if (from === to) return value;
  const converted = to === "°F" ? (value * 9) / 5 + 32 : ((value - 32) * 5) / 9;
  return Number(converted.toFixed(1));
}

function stateTemperature(state: PlantOperatingState, unit: PosTemperatureUnit): PosValueRange | undefined {
  const range = state.rcsParameters.reactorCoolantTemperature;
  const saved = savedTemperatureUnit(state);
  if (range === undefined || (saved === undefined && range.min === 0 && range.max === 0)) return undefined;
  return { min: inUnit(range.min, saved ?? unit, unit), max: inUnit(range.max, saved ?? unit, unit) };
}

function withState(pos: PlantOperatingStatesAnalysis, uuid: string, change: (state: PlantOperatingState) => PlantOperatingState): PlantOperatingStatesAnalysis {
  const scoped = withScopeSources(pos);
  return { ...scoped, plantOperatingStates: scoped.plantOperatingStates.map((state) => (state.uuid === uuid ? change(state) : state)) };
}

function withStateEdited(pos: PlantOperatingStatesAnalysis, uuid: string, edit: OperatingStateEdit): PlantOperatingStatesAnalysis {
  return withState(pos, uuid, (state) => ({ ...state, ...edit }));
}

function withOperatingMode(pos: PlantOperatingStatesAnalysis, uuid: string, operatingMode: OperatingMode): PlantOperatingStatesAnalysis {
  if (operatingMode !== OperatingMode.POWER) return withState(pos, uuid, (state) => ({ ...state, operatingMode }));
  return withDecayHeat(withState(pos, uuid, (state) => ({ ...state, operatingMode, meanTimeAfterShutdownHours: undefined })), uuid, undefined);
}

function withTemperature(pos: PlantOperatingStatesAnalysis, uuid: string, text: string, unit: PosTemperatureUnit): PlantOperatingStatesAnalysis {
  const values = readValueRange(text);
  return withState(pos, uuid, (state) => ({
    ...state,
    rcsParameters: { ...state.rcsParameters, reactorCoolantTemperature: values === undefined ? undefined : { ...values, units: unit } },
  }));
}

function withBarrierOpen(pos: PlantOperatingStatesAnalysis, uuid: string, barrier: string, open: boolean): PlantOperatingStatesAnalysis {
  const names = sourceBarriers(radioactiveSources(pos));
  return withState(pos, uuid, (state) => {
    const others = openBarriers(state).filter((name) => name !== barrier);
    return withStateBarriers(state, names, open ? [...others, barrier] : others);
  });
}

function reasonsNotKept(pos: PlantOperatingStatesAnalysis): ReadonlyMap<string, string> {
  return new Map(pos.screeningRecords.filter((record) => !record.retained).map((record) => [record.posId, record.justification]));
}

function withReasonsNotKept(pos: PlantOperatingStatesAnalysis, reasons: ReadonlyMap<string, string>): PlantOperatingStatesAnalysis {
  return {
    ...pos,
    screeningRecords: pos.plantOperatingStates.flatMap((state) => {
      const justification = reasons.get(state.uuid);
      return justification === undefined ? [] : [{ posId: state.uuid, retained: false, justification }];
    }),
  };
}

function withStateKept(pos: PlantOperatingStatesAnalysis, uuid: string, kept: boolean): PlantOperatingStatesAnalysis {
  const reasons = new Map(reasonsNotKept(pos));
  if (kept) reasons.delete(uuid);
  else reasons.set(uuid, reasons.get(uuid) ?? "");
  return withReasonsNotKept(pos, reasons);
}

function withReasonNotKept(pos: PlantOperatingStatesAnalysis, uuid: string, reason: string): PlantOperatingStatesAnalysis {
  return withReasonsNotKept(pos, new Map([...reasonsNotKept(pos), [uuid, reason]]));
}

function blankOperatingState(uuid: string): PlantOperatingState {
  return {
    uuid,
    name: "",
    operatingMode: OperatingMode.POWER,
    radioactiveMaterialSources: [],
    rcsParameters: { decayHeatLevel: { min: 0, max: 0, representative: 0 } },
    decayHeatLevelDefined: false,
    radionuclideTransportBarriers: [],
    meanDurationHours: 0,
    meanEntryFrequency: 0,
  };
}

function withStateAdded(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return withScopeSources({ ...pos, plantOperatingStates: [...pos.plantOperatingStates, blankOperatingState(uuid)] });
}

function withStateRemoved(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  const assumptions = posAssumptions(pos);
  const kept = assumptions.filter((assumption) => assumptionStateId(assumption) !== uuid);
  const next = {
    ...withoutStateInputs(pos, uuid),
    plantOperatingStates: pos.plantOperatingStates.filter((state) => state.uuid !== uuid),
    decayHeatCharacterizations: pos.decayHeatCharacterizations.filter((entry) => entry.posId !== uuid),
    screeningRecords: pos.screeningRecords.filter((record) => record.posId !== uuid),
  };
  return kept.length === assumptions.length ? next : withPosAssumptions(next, () => kept);
}

function isStateComplete(pos: PlantOperatingStatesAnalysis, state: PlantOperatingState): boolean {
  const reason = reasonsNotKept(pos).get(state.uuid);
  if (state.name.trim().length === 0) return false;
  if (reason !== undefined) return reason.trim().length > 0;
  return stateTemperature(state, temperatureUnit(pos)) !== undefined && (isAtPower(state) || decayHeatMw(pos, state) !== undefined);
}

export {
  OPERATING_MODES,
  OPERATING_MODE_NAMES,
  TEMPERATURE_UNITS,
  isStateComplete,
  reasonsNotKept,
  stateTemperature,
  temperatureUnit,
  withBarrierOpen,
  withOperatingMode,
  withReasonNotKept,
  withStateAdded,
  withStateEdited,
  withStateKept,
  withStateRemoved,
  withTemperature,
};
