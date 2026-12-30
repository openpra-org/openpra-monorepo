import { ScreeningStatus } from "interfaces-mef-types/core/shared-patterns";
import {
  SourceLocation,
  type PlantOperatingStatesAnalysis,
  type RadioactiveSource,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { barrierRename, sourceBarriers, uniqueNames, withScopeBarriers, type BarrierRename } from "./posBarriers";

type SavedStateSource = RadioactiveSource & { status?: string };
type RadioactiveSourceEdit = Partial<Pick<RadioactiveSource, "name" | "location" | "barriers">>;

const SOURCE_LOCATION_NAMES: Record<SourceLocation, string> = {
  [SourceLocation.IN_CORE]: "In-core",
  [SourceLocation.EX_CORE]: "Ex-core",
};

const SOURCE_LOCATIONS = Object.values(SourceLocation);

function blankRadioactiveSource(uuid: string): RadioactiveSource {
  return {
    uuid,
    name: "",
    location: SourceLocation.IN_CORE,
    description: "",
    radionuclides: [],
    releasePaths: [],
    barriers: [],
    screeningStatus: ScreeningStatus.RETAINED,
  };
}

function plainSourceName({ name, status = "" }: SavedStateSource): string {
  const plain = name.trim();
  const condition = ` (${status})`;
  if (status.length === 0 || !plain.toLowerCase().endsWith(condition.toLowerCase())) return plain;
  return plain.slice(0, plain.length - condition.length).trim();
}

function listedSource(source: RadioactiveSource): RadioactiveSource {
  return {
    uuid: source.uuid,
    name: plainSourceName(source),
    location: source.location,
    description: source.description,
    radionuclides: source.radionuclides,
    releasePaths: source.releasePaths,
    barriers: uniqueNames(source.barriers),
    screeningStatus: source.screeningStatus,
    ...(source.exclusionJustification === undefined ? {} : { exclusionJustification: source.exclusionJustification }),
  };
}

function withSources(pos: PlantOperatingStatesAnalysis, sources: RadioactiveSource[], rename?: BarrierRename): PlantOperatingStatesAnalysis {
  const before = sourceBarriers(pos.radioactiveMaterialSources ?? []);
  const after = sourceBarriers(sources);
  return {
    ...pos,
    radioactiveMaterialSources: sources,
    plantOperatingStates: pos.plantOperatingStates.map((state) => ({ ...withScopeBarriers(state, before, after, rename), radioactiveMaterialSources: sources })),
  };
}

function withSourceList(pos: PlantOperatingStatesAnalysis): PlantOperatingStatesAnalysis {
  const sources = [...(pos.radioactiveMaterialSources ?? [])];
  const listedIds = new Set(sources.map((source) => source.uuid));
  const heldSources = pos.plantOperatingStates.flatMap((state) => state.radioactiveMaterialSources);
  if (pos.radioactiveMaterialSources !== undefined && heldSources.every((held) => listedIds.has(held.uuid))) return pos;
  for (const held of heldSources) {
    if (listedIds.has(held.uuid)) continue;
    const name = plainSourceName(held);
    const index = name.length === 0 ? -1 : sources.findIndex((source) => source.name === name);
    if (index < 0) sources.push(listedSource(held));
    else sources[index] = { ...sources[index], barriers: uniqueNames([...sources[index].barriers, ...held.barriers]) };
    listedIds.add(held.uuid);
  }
  return withSources(pos, sources);
}

function radioactiveSources(pos: PlantOperatingStatesAnalysis): RadioactiveSource[] {
  return withSourceList(pos).radioactiveMaterialSources ?? [];
}

function withScopeSources(pos: PlantOperatingStatesAnalysis): PlantOperatingStatesAnalysis {
  const listed = withSourceList(pos);
  return withSources(listed, listed.radioactiveMaterialSources ?? []);
}

function withSourceAdded(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  const listed = withSourceList(pos);
  return withSources(listed, [...(listed.radioactiveMaterialSources ?? []), blankRadioactiveSource(uuid)]);
}

function withSourceEdited(pos: PlantOperatingStatesAnalysis, uuid: string, edit: RadioactiveSourceEdit): PlantOperatingStatesAnalysis {
  const listed = withSourceList(pos);
  const sources = listed.radioactiveMaterialSources ?? [];
  const barriers = sources.find((source) => source.uuid === uuid)?.barriers ?? [];
  return withSources(
    listed,
    sources.map((source) => (source.uuid === uuid ? { ...source, ...edit } : source)),
    barrierRename(barriers, edit.barriers ?? barriers),
  );
}

function withSourceRemoved(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  const listed = withSourceList(pos);
  return withSources(listed, (listed.radioactiveMaterialSources ?? []).filter((source) => source.uuid !== uuid));
}

export {
  SOURCE_LOCATIONS,
  SOURCE_LOCATION_NAMES,
  radioactiveSources,
  withScopeSources,
  withSourceAdded,
  withSourceEdited,
  withSourceRemoved,
  type RadioactiveSourceEdit,
};
