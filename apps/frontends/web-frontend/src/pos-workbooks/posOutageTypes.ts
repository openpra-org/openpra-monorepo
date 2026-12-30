import {
  type PlantOperatingState,
  type PlantOperatingStatesAnalysis,
  type PosOutageStateHours,
  type PosOutageType,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { type PosDaOutage } from "./posDaLinks";
import { isAtPower } from "./posDecayHeat";

type OutageTypeEdit = Partial<Pick<PosOutageType, "name" | "outagesPerYear" | "retained" | "justification">>;

interface StateYear {
  hours: number;
  entries: number;
}

const HOURS_PER_YEAR = 8760;
const SAVED_DIGITS = 12;
const NO_REST_STATE = "";

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function savedNumber(value: number): number {
  return Number(value.toPrecision(SAVED_DIGITS));
}

function yearValueText(value: number): string {
  return value.toLocaleString("en-US", Math.abs(value) < 1 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 2 });
}

function entriesPerYear(state: PlantOperatingState): number {
  return typeof state.meanEntryFrequency === "number" ? state.meanEntryFrequency : state.meanEntryFrequency.value;
}

function hasSavedHours(pos: PlantOperatingStatesAnalysis): boolean {
  return pos.plantOperatingStates.some((state) => state.meanDurationHours > 0 || entriesPerYear(state) > 0);
}

function restOfYearState(pos: PlantOperatingStatesAnalysis): PlantOperatingState | undefined {
  const { plantOperatingStates: states, restOfYearStateId } = pos;
  return restOfYearStateId === undefined ? states.find(isAtPower) : states.find((state) => state.uuid === restOfYearStateId);
}

function countedHours(pos: PlantOperatingStatesAnalysis, type: PosOutageType): PosOutageStateHours[] {
  const rest = restOfYearState(pos)?.uuid;
  const stateIds = new Set(pos.plantOperatingStates.map((state) => state.uuid));
  return type.stateHours.filter(({ posId }) => posId !== rest && stateIds.has(posId));
}

function hoursPerOutage(pos: PlantOperatingStatesAnalysis, type: PosOutageType): number {
  return savedNumber(sum(countedHours(pos, type).map(({ hours }) => hours)));
}

function outageHoursPerYear(pos: PlantOperatingStatesAnalysis, type: PosOutageType): number {
  return savedNumber((type.outagesPerYear ?? 0) * hoursPerOutage(pos, type));
}

function stateYears(pos: PlantOperatingStatesAnalysis): ReadonlyMap<string, StateYear> {
  const types = pos.outageTypes ?? [];
  const rest = restOfYearState(pos)?.uuid;
  const kept = types.filter((type) => type.retained);
  return new Map(
    pos.plantOperatingStates.map(({ uuid }): [string, StateYear] => {
      if (uuid === rest) return [uuid, { hours: savedNumber(HOURS_PER_YEAR - sum(types.map((type) => outageHoursPerYear(pos, type)))), entries: 0 }];
      const visits = kept.flatMap(({ outagesPerYear = 0, stateHours }) => stateHours.filter(({ posId }) => posId === uuid).map(({ hours }) => ({ hours: outagesPerYear * hours, entries: outagesPerYear })));
      return [uuid, { hours: savedNumber(sum(visits.map(({ hours }) => hours))), entries: savedNumber(sum(visits.map(({ entries }) => entries))) }];
    }),
  );
}

function linkedDaOutage(type: PosOutageType, daOutages: readonly PosDaOutage[]): PosDaOutage | undefined {
  const source = type.outageSource;
  if (source === undefined) return undefined;
  return daOutages.find((outage) => outage.recordIds.includes(source.outageId) && (outage.workbookId === source.workbookId || outage.name === type.name));
}

function withDaOutage(pos: PlantOperatingStatesAnalysis, type: PosOutageType, outage: PosDaOutage): PosOutageType {
  const typed = new Map(type.stateHours.filter(({ valueFrom }) => valueFrom !== "DA").map(({ posId, hours }) => [posId, hours]));
  const savedId = type.outageSource?.outageId ?? "";
  return {
    ...type,
    name: outage.name,
    outagesPerYear: outage.outagesPerYear,
    outageSource: { workbookId: outage.workbookId, outageId: outage.recordIds.includes(savedId) ? savedId : outage.recordIds[0] },
    stateHours: pos.plantOperatingStates.flatMap(({ uuid }): PosOutageStateHours[] => {
      const fromDa = outage.hoursByState.get(uuid);
      if (fromDa !== undefined) return [{ posId: uuid, hours: fromDa, valueFrom: "DA" }];
      const own = typed.get(uuid);
      return own === undefined ? [] : [{ posId: uuid, hours: own }];
    }),
  };
}

function blankOutageType(uuid: string): PosOutageType {
  return { uuid, name: "", stateHours: [], retained: true, justification: "" };
}

function typedOutageTypes(pos: PlantOperatingStatesAnalysis, states: PlantOperatingState[]): PosOutageType[] {
  const groups = new Map<string, PlantOperatingState[]>();
  states.forEach((state) => {
    const key = JSON.stringify([state.evolutionId, entriesPerYear(state)]);
    groups.set(key, [...(groups.get(key) ?? []), state]);
  });
  return [...groups.values()].map((members) => {
    const [first] = members;
    const outagesPerYear = entriesPerYear(first) > 0 ? entriesPerYear(first) : 1;
    const evolution = pos.plantEvolutions?.find((option) => option.uuid === first.evolutionId);
    return {
      ...blankOutageType(`${first.uuid}-outage`),
      name: members.length > 1 && evolution !== undefined ? evolution.name : first.name,
      outagesPerYear,
      stateHours: members.filter((state) => state.meanDurationHours > 0).map((state) => ({ posId: state.uuid, hours: savedNumber(state.meanDurationHours / outagesPerYear) })),
    };
  });
}

function withOutageTypes(pos: PlantOperatingStatesAnalysis, daOutages: readonly PosDaOutage[]): PlantOperatingStatesAnalysis {
  if (pos.outageTypes !== undefined) return pos;
  const states = pos.plantOperatingStates;
  const fullYear = savedNumber(sum(states.map((state) => state.meanDurationHours))) === HOURS_PER_YEAR;
  const rest = fullYear || !hasSavedHours(pos) ? restOfYearState(pos)?.uuid : undefined;
  const linkedIds = new Set(states.filter((state) => state.outageSource !== undefined).map((state) => state.uuid));
  const linked = daOutages.filter((outage) => [...outage.hoursByState.keys()].some((stateId) => linkedIds.has(stateId)));
  const follows = linked.every((outage) => [...outage.hoursByState.keys()].every((stateId) => linkedIds.has(stateId)));
  const fromDa = follows ? linked : [];
  const inDa = new Set(fromDa.flatMap((outage) => [...outage.hoursByState.keys()]));
  const typed = states.filter((state) => state.uuid !== rest && !inDa.has(state.uuid) && (state.meanDurationHours > 0 || entriesPerYear(state) > 0));
  return {
    ...pos,
    outageTypes: [...fromDa.map((outage) => withDaOutage(pos, blankOutageType(`${outage.recordIds[0]}-outage`), outage)), ...typedOutageTypes(pos, typed)],
    restOfYearStateId: rest === undefined && hasSavedHours(pos) ? NO_REST_STATE : undefined,
  };
}

function daWorkbookOfState(pos: PlantOperatingStatesAnalysis, stateId: string): string | undefined {
  const sources = (pos.outageTypes ?? [])
    .filter((type) => type.retained)
    .flatMap((type) => countedHours(pos, type).filter(({ posId }) => posId === stateId).map(({ valueFrom }) => (valueFrom === "DA" ? type.outageSource?.workbookId : undefined)));
  return sources.every((workbookId) => workbookId !== undefined) ? sources[0] : undefined;
}

function withStateHours(pos: PlantOperatingStatesAnalysis, daOutages: readonly PosDaOutage[]): PlantOperatingStatesAnalysis {
  if (pos.outageTypes === undefined && hasSavedHours(pos)) return pos;
  const outageTypes = (pos.outageTypes ?? []).map((type) => {
    const outage = linkedDaOutage(type, daOutages);
    return outage === undefined ? type : withDaOutage(pos, type, outage);
  });
  const next = { ...pos, outageTypes };
  const years = stateYears(next);
  return {
    ...next,
    plantOperatingStates: pos.plantOperatingStates.map((state) => {
      const year = years.get(state.uuid);
      const workbookId = daWorkbookOfState(next, state.uuid);
      return {
        ...state,
        meanDurationHours: Math.max(0, year?.hours ?? 0),
        meanEntryFrequency: year?.entries ?? 0,
        outageSource: workbookId === undefined ? undefined : { workbookId },
      };
    }),
  };
}

function withOutageType(pos: PlantOperatingStatesAnalysis, uuid: string, change: (type: PosOutageType) => PosOutageType): PlantOperatingStatesAnalysis {
  return { ...pos, outageTypes: pos.outageTypes?.map((type) => (type.uuid === uuid ? change(type) : type)) };
}

function withOutageTypeAdded(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return { ...pos, outageTypes: [...(pos.outageTypes ?? []), blankOutageType(uuid)] };
}

function withOutageTypeEdited(pos: PlantOperatingStatesAnalysis, uuid: string, edit: OutageTypeEdit): PlantOperatingStatesAnalysis {
  return withOutageType(pos, uuid, (type) => ({ ...type, ...edit }));
}

function withOutageTypeRemoved(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return {
    ...pos,
    outageTypes: pos.outageTypes?.filter((type) => type.uuid !== uuid),
    uncertainInputs: pos.uncertainInputs?.filter((input) => input.outageTypeId !== uuid),
  };
}

function withOutageTypeFromDa(pos: PlantOperatingStatesAnalysis, uuid: string, outage: PosDaOutage): PlantOperatingStatesAnalysis {
  return withOutageType(pos, uuid, (type) => withDaOutage(pos, { ...type, outageSource: undefined }, outage));
}

function typedOutageType(type: PosOutageType): PosOutageType {
  return { ...type, outageSource: undefined, stateHours: type.stateHours.map(({ posId, hours }) => ({ posId, hours })) };
}

function withOutageTypeTyped(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return withOutageType(pos, uuid, typedOutageType);
}

function withOutageTypesTyped(pos: PlantOperatingStatesAnalysis): PlantOperatingStatesAnalysis {
  return { ...pos, outageTypes: pos.outageTypes?.map(typedOutageType) };
}

function withHoursInState(pos: PlantOperatingStatesAnalysis, uuid: string, posId: string, hours: number | undefined): PlantOperatingStatesAnalysis {
  return withOutageType(pos, uuid, (type) => {
    const others = type.stateHours.filter((entry) => entry.posId !== posId);
    return { ...type, stateHours: hours === undefined ? others : [...others, { posId, hours }] };
  });
}

function withoutStateInputs(pos: PlantOperatingStatesAnalysis, posId: string): PlantOperatingStatesAnalysis {
  return {
    ...pos,
    outageTypes: pos.outageTypes?.map((type) => ({ ...type, stateHours: type.stateHours.filter((entry) => entry.posId !== posId) })),
    uncertainInputs: pos.uncertainInputs?.filter((input) => input.posId !== posId),
    restOfYearStateId: pos.restOfYearStateId === posId ? undefined : pos.restOfYearStateId,
  };
}

function isOutageTypeComplete(pos: PlantOperatingStatesAnalysis, type: PosOutageType): boolean {
  if (type.name.trim().length === 0) return false;
  return type.retained ? outageHoursPerYear(pos, type) > 0 : type.justification.trim().length > 0;
}

export {
  HOURS_PER_YEAR,
  NO_REST_STATE,
  countedHours,
  hoursPerOutage,
  isOutageTypeComplete,
  linkedDaOutage,
  outageHoursPerYear,
  restOfYearState,
  stateYears,
  withHoursInState,
  withOutageTypeAdded,
  withOutageTypeEdited,
  withOutageTypeFromDa,
  withOutageTypeRemoved,
  withOutageTypeTyped,
  withOutageTypes,
  withOutageTypesTyped,
  withStateHours,
  withoutStateInputs,
  yearValueText,
};
