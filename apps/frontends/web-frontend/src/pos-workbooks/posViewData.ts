// hardcoded — presentation-only data for the POS demo. These are workflow / UI
// concerns (step progress, uploaded source files) that have no home in the POS
// MEF schema.

import { type CapabilityCategory as MefCapabilityCategory, type PlantStage } from "interfaces-mef-types/core/pra-common";

type StepStatus = "complete" | "in-progress" | "idle";

interface PosStep {
  id: string;
  num: string;
  label: string;
  sub: string;
  status: StepStatus;
  warn?: boolean;
  terminal?: boolean;
}

const POS_PROJECT = {
  projectName: "Generic HTGR Pre-operational PRA",
  projectVersion: 1,
  workbookName: "POS Workbook 1",
  workbookOwner: "Aakash Patel",
  workbookOwnerInitials: "AP",
  workbookCreated: "Apr 2, 2026",
  workbookVersion: 2,
};

const POS_STEPS: PosStep[] = [
  { id: "setup", num: "01", label: "Scope", sub: "Plant, profile & refs", status: "complete" },
  { id: "states", num: "02", label: "States", sub: "Operating states", status: "in-progress" },
  { id: "durations", num: "03", label: "Durations", sub: "Outage types and hours", status: "in-progress" },
  { id: "uncertainty", num: "04", label: "Uncertainty", sub: "Ranges of the inputs", status: "idle" },
  { id: "draft", num: "05", label: "Draft", sub: "Produce report", status: "idle", terminal: true },
  { id: "review", num: "06", label: "Review", sub: "Reviewer comments", status: "idle", terminal: true },
  { id: "approval", num: "07", label: "Approval", sub: "Sign-off", status: "idle", terminal: true },
];

const INPUT_STEP_COUNT = POS_STEPS.findIndex((step) => step.id === "draft");

type PosPersona = "preparer" | "reviewer" | "approver";

interface PersonaSpec {
  id: PosPersona;
  label: string;
  tone: "primary" | "external" | "approver";
  blurb: string;
}

const PERSONAS: Record<PosPersona, PersonaSpec> = {
  preparer: { id: "preparer", label: "Preparer", tone: "primary", blurb: "Author of the draft · responds to reviewers and submits for approval" },
  reviewer: { id: "reviewer", label: "Reviewer", tone: "external", blurb: "View + comment only · marks comments resolved" },
  approver: { id: "approver", label: "Approver", tone: "approver", blurb: "Final internal sign-off · view + comment only on prior steps" },
};

const PERSONA_STEPS: Record<PosPersona, string[]> = {
  preparer: ["setup", "states", "durations", "uncertainty", "draft", "review", "approval"],
  reviewer: ["setup", "states", "durations", "uncertainty", "draft", "review", "approval"],
  approver: ["setup", "states", "durations", "uncertainty", "draft", "review", "approval"],
};

interface CapabilityCategory {
  id: string;
  name: string;
  tag: string;
}

const CAPABILITY_CATEGORIES: CapabilityCategory[] = [
  { id: "cc-i", name: "CC-I", tag: "Bounding" },
  { id: "cc-ii", name: "CC-II", tag: "Plant-specific" },
];

type PlantStageId = "pre_operational" | "operational";

const PLANT_STAGES: { id: PlantStageId; name: string }[] = [
  { id: "pre_operational", name: "Pre-operational" },
  { id: "operational", name: "Operational" },
];

function ccIdToMef(ccId: string): MefCapabilityCategory {
  return ccId === "cc-i" ? "CC-I" : "CC-II";
}

function stageToMef(stage: PlantStageId): PlantStage {
  return stage === "operational" ? "OPERATIONAL" : "PRE_OPERATIONAL";
}

const HLR_SECTION: Record<string, string> = {
  A: "Operating-state definition (HLR-POS-A)",
  B: "Screening (HLR-POS-B)",
  C: "Frequencies & duration (HLR-POS-C)",
  D: "Documentation (HLR-POS-D)",
};

const GENERAL_SECTION = "General";

const POS_SR_DESCRIPTIONS: Record<string, string> = {
  "POS-A1": "Representative set of plant evolutions identified (at-power, controlled & forced outages, refuelling)",
  "POS-A3": "Exclusive operating states defined to cover each evolution by unique parameter combinations",
  "POS-A4": "Operating plants: state delineation consistent with the as-built / as-operated plant",
  "POS-A5": "Pre-operational: state delineation consistent with available design information",
  "POS-A9": "State conditions let the remaining PRA elements proceed and capture risk-significant contributors",
  "POS-A10": "State conditions reviewed to stay sufficient for any in-scope hazard groups beyond internal events",
  "POS-A12": "Model-uncertainty sources, assumptions & alternatives in state definition identified",
  "POS-A13": "Pre-operational: assumptions from missing as-built / as-operated detail in state definitions logged",
  "POS-B1": "Plant evolutions grouped into representative evolutions, bounded by worst-case impact",
  "POS-B2": "States retained unless screened out with a justified reason",
  "POS-B7": "Model-uncertainty sources, assumptions & alternatives in screening identified",
  "POS-C1": "Mean duration and mean time after shutdown calculated for each state",
  "POS-C4": "LPSD decay-heat level calculated per state for success criteria and operator timing",
  "POS-C5": "Operating plants: future plans / schedules reviewed so assumed decay-heat & durations stay valid",
  "POS-D1": "POS process documented (inputs, methods, results) with full SR traceability",
  "POS-D2": "Model-uncertainty sources, assumptions & alternatives documented (POS-A12, B7)",
  "POS-D3": "Pre-operational: assumptions & limitations from missing as-built detail documented",
};

interface PosDocument {
  id: string;
  name: string;
  kind: "doc" | "sheet" | "image";
  size: string;
  uploaded: string;
  extracted: string;
  linked: number;
  url?: string;
}

const POS_DOCUMENTS: PosDocument[] = [
  { id: "DOC-01", name: "OECD/NEA MHTGR-350 MW Core Design Benchmark", kind: "doc", size: "OECD/NEA", uploaded: "MHTGR-350 benchmark", extracted: "Core thermal power, helium pressure, core inlet and outlet temperatures, mass flow, prismatic core design", linked: 5, url: "/api/example-documents/pos/mhtgr-benchmark" },
  { id: "DOC-02", name: "Multi-physics steady-state analysis of the MHTGR-350", kind: "doc", size: "J. Nucl. Sci. Technol.", uploaded: "2017", extracted: "Confirms 350 MWt, 6.4 MPa, 259 and 687 °C, 157.1 kg/s helium flow", linked: 4, url: "/api/example-documents/pos/mhtgr-analysis" },
  { id: "DOC-03", name: "Overview of Modular HTGR Safety Characterization", kind: "doc", size: "ORNL", uploaded: "Pub49707", extracted: "Passive decay heat removal, the RCCS and SCS, loss of forced cooling", linked: 4, url: "/api/example-documents/pos/htgr-safety" },
  { id: "DOC-04", name: "NGNP Probabilistic Risk Assessment White Paper (INL/EXT-11-21270)", kind: "doc", size: "INL", uploaded: "INL/EXT-11-21270", extracted: "HTGR PRA approach, plant operating states, licensing basis events", linked: 5, url: "/api/example-documents/pos/ngnp-pra" },
];

// hardcoded — workflow-state display catalog (the chrome header pill reads this
// to format the schema's WorkflowState enum into a human label + tone).
type WorkflowTone = "draft" | "progress" | "ok" | "external" | "approver";

interface WorkflowStateDisplay {
  state: string;
  label: string;
  reviewLabel?: string;
  tone: WorkflowTone;
  blurb: string;
}

const WORKFLOW_STATES_DISPLAY: WorkflowStateDisplay[] = [
  { state: "DRAFT", label: "Draft", tone: "draft", blurb: "Authors editing" },
  { state: "INTERNAL_TECHNICAL_REVIEW", label: "Internal technical review", reviewLabel: "In review", tone: "progress", blurb: "Internal reviewers leaving comments" },
  { state: "INTERNAL_APPROVAL", label: "Internal approval", reviewLabel: "Submitted to approver", tone: "progress", blurb: "Awaiting approver sign-off" },
  { state: "REVISION_REQUIRED", label: "Revision required", tone: "draft", blurb: "Returned to the preparer for changes" },
  { state: "AWAITING_EXTERNAL_REVIEW", label: "Approved · ready for external review", tone: "ok", blurb: "Internal sign-off complete" },
  { state: "FINAL", label: "Final", reviewLabel: "Approved", tone: "ok", blurb: "All workflows closed" },
  { state: "DEPRECATED", label: "Deprecated", tone: "draft", blurb: "Superseded by a newer workbook" },
];

function workflowStateDisplay(state: string): WorkflowStateDisplay {
  return WORKFLOW_STATES_DISPLAY.find((w) => w.state === state) ?? WORKFLOW_STATES_DISPLAY[0];
}

export {
  type PosStep,
  type StepStatus,
  type CapabilityCategory,
  type PosDocument,
  type PosPersona,
  type PersonaSpec,
  type WorkflowTone,
  type WorkflowStateDisplay,
  type PlantStageId,
  POS_PROJECT,
  POS_STEPS,
  INPUT_STEP_COUNT,
  PERSONAS,
  PERSONA_STEPS,
  CAPABILITY_CATEGORIES,
  PLANT_STAGES,
  HLR_SECTION,
  GENERAL_SECTION,
  POS_SR_DESCRIPTIONS,
  POS_DOCUMENTS,
  WORKFLOW_STATES_DISPLAY,
  ccIdToMef,
  stageToMef,
  workflowStateDisplay,
};
