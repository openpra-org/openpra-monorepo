import {
  type PlantOperatingStatesAnalysis,
  type PosBorderInput,
  type PosBorderRegion,
  type PosDocumentBorder,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";

interface PosBorderInputGroup {
  step: string;
  inputs: readonly PosBorderInput[];
}

const SCOPE_INPUTS: PosBorderInputGroup = {
  step: "Scope",
  inputs: ["REACTOR_TYPE", "THERMAL_POWER", "RADIOACTIVE_SOURCES", "BARRIERS"],
};

const STATE_INPUTS: PosBorderInputGroup = {
  step: "States",
  inputs: ["STATES", "OPERATING_MODE", "TEMPERATURE", "OPEN_BARRIERS", "HOURS_AFTER_SHUTDOWN", "DECAY_HEAT", "ASSUMPTIONS", "EXCLUDED_STATES"],
};

const DURATION_INPUTS: PosBorderInputGroup = {
  step: "Durations",
  inputs: ["OUTAGE_TYPES", "OUTAGES_PER_YEAR", "STATE_HOURS", "EXCLUDED_OUTAGE_TYPES"],
};

const UNCERTAINTY_INPUTS: PosBorderInputGroup = { step: "Uncertainty", inputs: ["DISTRIBUTION"] };

const BORDER_INPUT_GROUPS: readonly PosBorderInputGroup[] = [SCOPE_INPUTS, STATE_INPUTS, DURATION_INPUTS, UNCERTAINTY_INPUTS];

const BORDER_INPUTS: readonly PosBorderInput[] = BORDER_INPUT_GROUPS.flatMap(({ inputs }) => inputs);

const BORDER_INPUT_NAMES: Record<PosBorderInput, string> = {
  REACTOR_TYPE: "Reactor type",
  THERMAL_POWER: "Thermal power",
  RADIOACTIVE_SOURCES: "Sources of radioactive material",
  BARRIERS: "Barriers",
  STATES: "States",
  OPERATING_MODE: "Mode",
  TEMPERATURE: "Temperature",
  OPEN_BARRIERS: "Open barriers",
  HOURS_AFTER_SHUTDOWN: "Hours after shutdown",
  DECAY_HEAT: "Decay heat",
  ASSUMPTIONS: "Assumptions",
  EXCLUDED_STATES: "Excluded states",
  OUTAGE_TYPES: "Outage types",
  OUTAGES_PER_YEAR: "Outages per year",
  STATE_HOURS: "Hours of each state",
  EXCLUDED_OUTAGE_TYPES: "Excluded outage types",
  DISTRIBUTION: "Distribution",
};

function borderInputsText(inputs: readonly PosBorderInput[]): string {
  return BORDER_INPUTS.filter((input) => inputs.includes(input)).map((input) => BORDER_INPUT_NAMES[input]).join(", ");
}

function borderCountText(count: number): string {
  return count === 1 ? "1 border" : `${count} borders`;
}

function bordersOfDocument(pos: PlantOperatingStatesAnalysis, documentId: string): PosDocumentBorder[] {
  return (pos.documentBorders ?? []).filter((border) => border.documentId === documentId).sort((left, right) => left.number - right.number);
}

function bordersOfStep(pos: PlantOperatingStatesAnalysis, { inputs }: PosBorderInputGroup): PosDocumentBorder[] {
  return (pos.documentBorders ?? []).filter((border) => border.inputs.some((input) => inputs.includes(input)));
}

function withBorderAdded(
  pos: PlantOperatingStatesAnalysis,
  { uuid, documentId, page, region }: Pick<PosDocumentBorder, "uuid" | "documentId" | "page" | "region">,
): PlantOperatingStatesAnalysis {
  const borders = pos.documentBorders ?? [];
  const number = Math.max(0, ...borders.map((border) => border.number)) + 1;
  return { ...pos, documentBorders: [...borders, { uuid, number, documentId, page, region, inputs: [] }] };
}

function withBorderEdited(
  pos: PlantOperatingStatesAnalysis,
  uuid: string,
  edit: (border: PosDocumentBorder) => PosDocumentBorder,
): PlantOperatingStatesAnalysis {
  return { ...pos, documentBorders: (pos.documentBorders ?? []).map((border) => (border.uuid === uuid ? edit(border) : border)) };
}

function withBorderRegion(pos: PlantOperatingStatesAnalysis, uuid: string, region: PosBorderRegion): PlantOperatingStatesAnalysis {
  return withBorderEdited(pos, uuid, (border) => ({ ...border, region }));
}

function withBorderInput(pos: PlantOperatingStatesAnalysis, uuid: string, input: PosBorderInput, supported: boolean): PlantOperatingStatesAnalysis {
  return withBorderEdited(pos, uuid, (border) => ({
    ...border,
    inputs: BORDER_INPUTS.filter((option) => (option === input ? supported : border.inputs.includes(option))),
  }));
}

function withoutBorder(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return { ...pos, documentBorders: (pos.documentBorders ?? []).filter((border) => border.uuid !== uuid) };
}

function withoutDocumentBorders(pos: PlantOperatingStatesAnalysis, documentId: string): PlantOperatingStatesAnalysis {
  return { ...pos, documentBorders: (pos.documentBorders ?? []).filter((border) => border.documentId !== documentId) };
}

export {
  BORDER_INPUT_GROUPS,
  BORDER_INPUT_NAMES,
  DURATION_INPUTS,
  STATE_INPUTS,
  borderCountText,
  borderInputsText,
  bordersOfDocument,
  bordersOfStep,
  withBorderAdded,
  withBorderInput,
  withBorderRegion,
  withoutBorder,
  withoutDocumentBorders,
  type PosBorderInputGroup,
};
