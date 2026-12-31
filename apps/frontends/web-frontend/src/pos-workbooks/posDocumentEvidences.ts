import {
  type PlantOperatingStatesAnalysis,
  type PosEvidenceInput,
  type PosEvidenceRegion,
  type PosDocumentEvidence,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";

interface PosEvidenceInputGroup {
  step: string;
  inputs: readonly PosEvidenceInput[];
}

const SCOPE_INPUTS: PosEvidenceInputGroup = {
  step: "Scope",
  inputs: ["REACTOR_TYPE", "THERMAL_POWER", "RADIOACTIVE_SOURCES", "BARRIERS"],
};

const STATE_INPUTS: PosEvidenceInputGroup = {
  step: "States",
  inputs: ["STATES", "OPERATING_MODE", "TEMPERATURE", "OPEN_BARRIERS", "HOURS_AFTER_SHUTDOWN", "DECAY_HEAT", "ASSUMPTIONS", "EXCLUDED_STATES"],
};

const DURATION_INPUTS: PosEvidenceInputGroup = {
  step: "Durations",
  inputs: ["OUTAGE_TYPES", "OUTAGES_PER_YEAR", "STATE_HOURS", "EXCLUDED_OUTAGE_TYPES"],
};

const UNCERTAINTY_INPUTS: PosEvidenceInputGroup = { step: "Uncertainty", inputs: ["DISTRIBUTION"] };

const EVIDENCE_INPUT_GROUPS: readonly PosEvidenceInputGroup[] = [SCOPE_INPUTS, STATE_INPUTS, DURATION_INPUTS, UNCERTAINTY_INPUTS];

const EVIDENCE_INPUTS: readonly PosEvidenceInput[] = EVIDENCE_INPUT_GROUPS.flatMap(({ inputs }) => inputs);

const EVIDENCE_INPUT_NAMES: Record<PosEvidenceInput, string> = {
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

function evidenceInputsText(inputs: readonly PosEvidenceInput[]): string {
  return EVIDENCE_INPUTS.filter((input) => inputs.includes(input)).map((input) => EVIDENCE_INPUT_NAMES[input]).join(", ");
}

function evidenceCountText(count: number): string {
  return count === 1 ? "1 evidence" : `${count} evidences`;
}

function evidencesOfDocument(pos: PlantOperatingStatesAnalysis, documentId: string): PosDocumentEvidence[] {
  return (pos.documentEvidences ?? []).filter((evidence) => evidence.documentId === documentId).sort((left, right) => left.number - right.number);
}

function evidencesOfStep(pos: PlantOperatingStatesAnalysis, { inputs }: PosEvidenceInputGroup): PosDocumentEvidence[] {
  return (pos.documentEvidences ?? []).filter((evidence) => evidence.inputs.some((input) => inputs.includes(input)));
}

function withEvidenceAdded(
  pos: PlantOperatingStatesAnalysis,
  { uuid, documentId, page, region }: Pick<PosDocumentEvidence, "uuid" | "documentId" | "page" | "region">,
): PlantOperatingStatesAnalysis {
  const evidences = pos.documentEvidences ?? [];
  const number = Math.max(0, ...evidences.map((evidence) => evidence.number)) + 1;
  return { ...pos, documentEvidences: [...evidences, { uuid, number, documentId, page, region, inputs: [] }] };
}

function withEvidenceEdited(
  pos: PlantOperatingStatesAnalysis,
  uuid: string,
  edit: (evidence: PosDocumentEvidence) => PosDocumentEvidence,
): PlantOperatingStatesAnalysis {
  return { ...pos, documentEvidences: (pos.documentEvidences ?? []).map((evidence) => (evidence.uuid === uuid ? edit(evidence) : evidence)) };
}

function withEvidenceRegion(pos: PlantOperatingStatesAnalysis, uuid: string, region: PosEvidenceRegion): PlantOperatingStatesAnalysis {
  return withEvidenceEdited(pos, uuid, (evidence) => ({ ...evidence, region }));
}

function withEvidenceInput(pos: PlantOperatingStatesAnalysis, uuid: string, input: PosEvidenceInput, supported: boolean): PlantOperatingStatesAnalysis {
  return withEvidenceEdited(pos, uuid, (evidence) => ({
    ...evidence,
    inputs: EVIDENCE_INPUTS.filter((option) => (option === input ? supported : evidence.inputs.includes(option))),
  }));
}

function withoutEvidence(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return { ...pos, documentEvidences: (pos.documentEvidences ?? []).filter((evidence) => evidence.uuid !== uuid) };
}

function withoutDocumentEvidences(pos: PlantOperatingStatesAnalysis, documentId: string): PlantOperatingStatesAnalysis {
  return { ...pos, documentEvidences: (pos.documentEvidences ?? []).filter((evidence) => evidence.documentId !== documentId) };
}

export {
  EVIDENCE_INPUT_GROUPS,
  EVIDENCE_INPUT_NAMES,
  DURATION_INPUTS,
  STATE_INPUTS,
  evidenceCountText,
  evidenceInputsText,
  evidencesOfDocument,
  evidencesOfStep,
  withEvidenceAdded,
  withEvidenceInput,
  withEvidenceRegion,
  withoutEvidence,
  withoutDocumentEvidences,
  type PosEvidenceInputGroup,
};
