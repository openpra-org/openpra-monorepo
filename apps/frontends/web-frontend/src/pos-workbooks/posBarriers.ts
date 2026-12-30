import {
  BarrierStatus,
  type PlantOperatingState,
  type RadioactiveSource,
  type RadionuclideTransportBarrier,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";

interface BarrierRename {
  from: string;
  to: string;
}

const BARRIER_SEPARATOR = ",";

const OPEN_STATUSES: ReadonlySet<BarrierStatus> = new Set([
  BarrierStatus.OPEN,
  BarrierStatus.BREACHED,
  BarrierStatus.BYPASSED,
  BarrierStatus.DRAINED,
  BarrierStatus.DEINERTED,
]);

function uniqueNames(names: string[]): string[] {
  return [...new Set(names.map((name) => name.trim()).filter((name) => name.length > 0))];
}

function barrierNames(text: string): string[] {
  return uniqueNames(text.split("\n").flatMap((line) => line.split(BARRIER_SEPARATOR)));
}

function barrierText(barriers: string[]): string {
  return barriers.join(`${BARRIER_SEPARATOR} `);
}

function sourceBarriers(sources: RadioactiveSource[]): string[] {
  return uniqueNames(sources.flatMap((source) => source.barriers));
}

function openBarriers(state: PlantOperatingState): string[] {
  return uniqueNames(state.radionuclideTransportBarriers.filter(({ status }) => status !== undefined && OPEN_STATUSES.has(status)).map(({ name }) => name));
}

function withStateBarriers(state: PlantOperatingState, names: string[], open: string[]): PlantOperatingState {
  const held = new Map(state.radionuclideTransportBarriers.map((barrier) => [barrier.name, barrier]));
  const barrier = (name: string): RadionuclideTransportBarrier => ({
    uuid: held.get(name)?.uuid ?? crypto.randomUUID(),
    name,
    status: open.includes(name) ? BarrierStatus.OPEN : BarrierStatus.INTACT,
    monitoringParameters: held.get(name)?.monitoringParameters ?? [],
    breachCriteria: held.get(name)?.breachCriteria ?? [],
  });
  return { ...state, radionuclideTransportBarriers: uniqueNames([...names, ...open]).map(barrier) };
}

function barrierRename(before: string[], after: string[]): BarrierRename | undefined {
  const gone = before.filter((name) => !after.includes(name));
  const added = after.filter((name) => !before.includes(name));
  return gone.length === 1 && added.length === 1 ? { from: gone[0], to: added[0] } : undefined;
}

function withBarrierRenamed(state: PlantOperatingState, { from, to }: BarrierRename, oldNameStays: boolean): PlantOperatingState {
  const barriers = state.radionuclideTransportBarriers;
  const renamed = barriers.find((barrier) => barrier.name === from);
  if (renamed === undefined || barriers.some((barrier) => barrier.name === to)) return state;
  return {
    ...state,
    radionuclideTransportBarriers: oldNameStays
      ? [...barriers, { ...renamed, uuid: crypto.randomUUID(), name: to }]
      : barriers.map((barrier) => (barrier === renamed ? { ...barrier, name: to } : barrier)),
  };
}

function withScopeBarriers(saved: PlantOperatingState, before: string[], after: string[], rename: BarrierRename | undefined): PlantOperatingState {
  const state = rename === undefined ? saved : withBarrierRenamed(saved, rename, after.includes(rename.from));
  return withStateBarriers(state, after, openBarriers(state).filter((name) => after.includes(name) || !before.includes(name)));
}

export { barrierNames, barrierRename, barrierText, openBarriers, sourceBarriers, uniqueNames, withScopeBarriers, withStateBarriers, type BarrierRename };
