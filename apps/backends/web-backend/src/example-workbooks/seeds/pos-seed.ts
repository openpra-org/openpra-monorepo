import {
  type PlantOperatingStatesAnalysis,
  type PlantOperatingState,
  type PosOutageStateHours,
  type PosOutageType,
  type PosScreeningRecord,
  type PosTemperatureRange,
  type PosDocumentation,
  type PosDocumentEvidence,
  type RadioactiveSource,
  type RadionuclideTransportBarrier,
  OperatingMode,
  BarrierStatus,
  SourceLocation,
} from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { TechnicalElementTypes } from "interfaces-mef-types/technical-element";
import { ImportanceLevel, ScreeningStatus } from "interfaces-mef-types/core/shared-patterns";
import { type BaseModelUncertaintyDocumentation, type PlantRepresentationAccuracy, type PreOperationalAssumption } from "interfaces-mef-types/core/documentation";
import { type SRConformance } from "interfaces-mef-types/core/pra-common";

// hardcoded: the PlantOperatingStatesAnalysis instance below is the worked
// example for the Generic HTGR, a 350 MWt prismatic high-temperature gas-cooled
// reactor. It follows the OpenPRA POS MEF schema so it can be swapped for live
// data without reshaping. The type annotation guarantees conformance (the Zod
// mirror asserts schema/type equality).

function source(uuid: string, name: string, location: SourceLocation, description: string, barriers: string[]): RadioactiveSource {
  return {
    uuid,
    name,
    location,
    description,
    radionuclides: ["Cs-137", "Sr-90", "Ag-110m", "I-131"],
    releasePaths: ["Helium pressure boundary"],
    barriers,
    screeningStatus: ScreeningStatus.RETAINED,
  };
}

const DA_WORKBOOK = "example-da-htgr";

interface StateSpec {
  uuid: string;
  name: string;
  operatingMode: OperatingMode;
  temperature: PosTemperatureRange;
  openBarriers?: string[];
  decayHeatMw?: number;
  meanDurationHours: number;
  meanEntryFrequency: number;
  meanTimeAfterShutdownHours?: number;
  outageSource?: PlantOperatingState["outageSource"];
}

function makeState(spec: StateSpec): PlantOperatingState {
  const decayHeat = spec.decayHeatMw ?? 0;
  return {
    uuid: spec.uuid,
    name: spec.name,
    operatingMode: spec.operatingMode,
    radioactiveMaterialSources,
    rcsParameters: {
      reactorCoolantTemperature: spec.temperature,
      decayHeatLevel: { min: decayHeat, max: decayHeat, representative: decayHeat, units: "MW" },
    },
    decayHeatLevelDefined: spec.decayHeatMw !== undefined,
    radionuclideTransportBarriers: stateBarriers(spec.openBarriers ?? []),
    meanDurationHours: spec.meanDurationHours,
    meanTimeAfterShutdownHours: spec.meanTimeAfterShutdownHours,
    meanEntryFrequency: spec.meanEntryFrequency,
    ...(spec.outageSource === undefined ? {} : { outageSource: spec.outageSource }),
  };
}

function mkAssumption(
  id: string,
  affected: string,
  description: string,
  influenceOnDefinition: string,
  source: string,
  closurePlan: string,
  riskImpact: ImportanceLevel,
  owner: string,
): PreOperationalAssumption {
  return {
    uuid: id,
    assumptionId: id,
    status: "OPEN",
    limitations: [],
    description,
    influenceOnDefinition,
    closureBasis: source,
    plannedClosureActions: [closurePlan],
    affectedElementIds: [affected],
    riskImpact,
    owner,
  };
}

const BARRIER_NAMES = ["TRISO coating", "Primary boundary", "Containment"];
const CORE_FUEL = source("SRC-CORE", "In-core TRISO fuel", SourceLocation.IN_CORE, "In-core fuel inventory.", ["TRISO coating", "Primary boundary", "Containment"]);
const PLATEOUT = source("SRC-CIRCUIT", "Primary circuit plateout", SourceLocation.EX_CORE, "Activity deposited on primary circuit surfaces.", ["Primary boundary", "Containment"]);
const SPENT_BLOCKS = source("SRC-FHS", "Spent fuel blocks in transfer", SourceLocation.EX_CORE, "Spent prismatic fuel blocks in the transfer path.", ["TRISO coating", "Containment"]);
const PRIMARY_HELIUM = source("SRC-HELIUM", "Primary helium", SourceLocation.EX_CORE, "Primary helium activity.", ["Primary boundary", "Containment"]);
const radioactiveMaterialSources = [CORE_FUEL, PLATEOUT, SPENT_BLOCKS, PRIMARY_HELIUM];

function stateBarriers(open: string[]): RadionuclideTransportBarrier[] {
  return BARRIER_NAMES.map((name, index) => ({
    uuid: `BAR-${name.split(" ").join("-")}-${index}`,
    name,
    status: open.includes(name) ? BarrierStatus.OPEN : BarrierStatus.INTACT,
    monitoringParameters: ["Activity monitors"],
    breachCriteria: ["Measured activity exceeds limit"],
  }));
}

const plantOperatingStates: PlantOperatingState[] = [
  makeState({
    uuid: "POS-01",
    name: "Full power",
    operatingMode: OperatingMode.POWER,
    temperature: { min: 259, max: 687, units: "°C" },
    meanDurationHours: 7300,
    meanEntryFrequency: 0,
  }),
  makeState({
    uuid: "POS-02",
    name: "Load follow",
    operatingMode: OperatingMode.POWER,
    temperature: { min: 259, max: 660, units: "°C" },
    meanDurationHours: 60,
    meanEntryFrequency: 5,
  }),
  makeState({
    uuid: "POS-03",
    name: "Hot standby",
    operatingMode: OperatingMode.STARTUP,
    temperature: { min: 150, max: 350, units: "°C" },
    decayHeatMw: 3.2,
    meanDurationHours: 180,
    meanEntryFrequency: 5,
    meanTimeAfterShutdownHours: 2,
  }),
  makeState({
    uuid: "POS-04",
    name: "Forced cooldown on SCS",
    operatingMode: OperatingMode.SHUTDOWN,
    temperature: { min: 100, max: 300, units: "°C" },
    decayHeatMw: 1.6,
    meanDurationHours: 90,
    meanEntryFrequency: 5,
    meanTimeAfterShutdownHours: 18,
  }),
  makeState({
    uuid: "POS-05",
    name: "Cold shutdown, primary closed",
    operatingMode: OperatingMode.SHUTDOWN,
    temperature: { min: 40, max: 100, units: "°C" },
    decayHeatMw: 0.9,
    meanDurationHours: 60,
    meanEntryFrequency: 1,
    meanTimeAfterShutdownHours: 96,
  }),
  makeState({
    uuid: "POS-06",
    name: "Refuelling, vessel open",
    operatingMode: OperatingMode.REFUELING,
    temperature: { min: 40, max: 80, units: "°C" },
    openBarriers: ["Primary boundary"],
    decayHeatMw: 0.65,
    meanDurationHours: 120,
    meanEntryFrequency: 1,
    meanTimeAfterShutdownHours: 240,
    outageSource: { workbookId: DA_WORKBOOK },
  }),
  makeState({
    uuid: "POS-07",
    name: "Post-trip, passive cooling",
    operatingMode: OperatingMode.SHUTDOWN,
    temperature: { min: 300, max: 700, units: "°C" },
    decayHeatMw: 3.5,
    meanDurationHours: 264,
    meanEntryFrequency: 0.4,
    meanTimeAfterShutdownHours: 1,
  }),
  makeState({
    uuid: "POS-08",
    name: "Maintenance, SCS out of service",
    operatingMode: OperatingMode.MAINTENANCE,
    temperature: { min: 40, max: 120, units: "°C" },
    decayHeatMw: 0.55,
    meanDurationHours: 176,
    meanEntryFrequency: 0.5,
    meanTimeAfterShutdownHours: 504,
    outageSource: { workbookId: DA_WORKBOOK },
  }),
  makeState({
    uuid: "POS-09",
    name: "Maintenance, primary depressurised",
    operatingMode: OperatingMode.MAINTENANCE,
    temperature: { min: 40, max: 120, units: "°C" },
    openBarriers: ["Primary boundary"],
    decayHeatMw: 0.55,
    meanDurationHours: 32,
    meanEntryFrequency: 0.5,
    meanTimeAfterShutdownHours: 336,
  }),
];

const preOperationalAssumptions: PreOperationalAssumption[] = [
  mkAssumption("POS-03-PA-1", "POS-03", "180 h per year from the assumed cycle plan", "Mean duration", "Assumed cycle plan", "Measured data after 3 fuel cycles", ImportanceLevel.MEDIUM, "A. Patel"),
  mkAssumption("POS-05-PA-1", "POS-05", "Duration from the design outage plan", "Mean duration", "Design outage plan", "Measured data after 3 outages", ImportanceLevel.MEDIUM, "A. Patel"),
  mkAssumption("POS-06-PA-1", "POS-06", "Duration from the design outage plan", "Mean duration", "Design outage plan", "Measured data after 3 outages", ImportanceLevel.MEDIUM, "A. Patel"),
  mkAssumption("POS-07-PA-1", "POS-07", "RCCS heat removal from prototype tests", "Decay heat removal", "Prototype tests", "Commissioning test of the RCCS", ImportanceLevel.MEDIUM, "K. Ortega"),
  mkAssumption("POS-08-PA-1", "POS-08", "0.5 entries per year from generic HTGR data", "Entry frequency", "Generic HTGR data", "Plant data after 5 years", ImportanceLevel.MEDIUM, "M. Béland"),
  mkAssumption("POS-09-PA-1", "POS-09", "Vent rate within the design limit", "Release rate", "Design vent flow limit", "Vent rate measured at commissioning", ImportanceLevel.LOW, "A. Patel"),
];

// ─── Outage types ────────────────────────────────────────────────────────
interface OutageTypeSpec {
  uuid: string;
  name: string;
  outagesPerYear: number;
  hours: Record<string, number>;
  outageId?: string;
  hoursFromDa?: string[];
  reasonNotKept?: string;
}

function makeOutageType(spec: OutageTypeSpec): PosOutageType {
  return {
    uuid: spec.uuid,
    name: spec.name,
    outagesPerYear: spec.outagesPerYear,
    ...(spec.outageId === undefined ? {} : { outageSource: { workbookId: DA_WORKBOOK, outageId: spec.outageId } }),
    stateHours: Object.entries(spec.hours).map(([posId, hours]): PosOutageStateHours => ({ posId, hours, ...(spec.hoursFromDa?.includes(posId) === true ? { valueFrom: "DA" as const } : {}) })),
    retained: spec.reasonNotKept === undefined,
    justification: spec.reasonNotKept ?? "",
  };
}

const outageTypes: PosOutageType[] = [
  makeOutageType({
    uuid: "OT-01",
    name: "Refuelling outage with the vessel open",
    outagesPerYear: 1,
    outageId: "OG-1",
    hours: { "POS-02": 12, "POS-03": 36, "POS-04": 18, "POS-05": 60, "POS-06": 120 },
    hoursFromDa: ["POS-06"],
  }),
  makeOutageType({
    uuid: "OT-02",
    name: "Short shutdown",
    outagesPerYear: 4,
    hours: { "POS-02": 12, "POS-03": 36, "POS-04": 18 },
  }),
  makeOutageType({
    uuid: "OT-03",
    name: "Reactor trip",
    outagesPerYear: 0.4,
    hours: { "POS-07": 660 },
  }),
  makeOutageType({
    uuid: "OT-04",
    name: "Shutdown-cooling maintenance outage",
    outagesPerYear: 0.5,
    outageId: "OG-2",
    hours: { "POS-08": 352, "POS-09": 64 },
    hoursFromDa: ["POS-08"],
  }),
  makeOutageType({
    uuid: "OT-05",
    name: "Extended outage",
    outagesPerYear: 0.1,
    hours: { "POS-05": 4780 },
    reasonNotKept: "Not a routine outage",
  }),
];

// ─── Screening ───────────────────────────────────────────────────────────
const screeningRecords: PosScreeningRecord[] = [
  { posId: "POS-09", retained: false, justification: "Bounded by refuelling" },
];

// ─── Plant representation accuracy ───────────────────────────────────────
const plantRepresentationAccuracy: PlantRepresentationAccuracy = {
  scope: "PRE_OPERATIONAL",
  accuracy: ImportanceLevel.MEDIUM,
  basis: "Analysis built from the design-basis document and vendor data. Not yet validated against the as-built configuration.",
  detailConsistentWithPlant: true,
  sufficientForRiskSignificantContributors: true,
  sufficiencyJustification: "Risk-significant states (refuelling, Shutdown Cooling System out of service) are characterised at plant-specific detail.",
  highConfidenceAreas: ["Operating modes", "Barrier status"],
  lowerConfidenceAreas: ["State durations"],
  improvementPlans: ["Replace the assumed durations with plant data."],
  implementsSrs: [{ sr: "POS-D1", hlr: "D" }],
};

// ─── Model uncertainty (single documentation object per new schema) ──────
const modelUncertainty: BaseModelUncertaintyDocumentation = {
  uuid: "POS-MU-1",
  name: "POS model uncertainty documentation",
  uncertaintySources: [],
  relatedAssumptions: [],
  reasonableAlternatives: [],
};

// ─── Documentation ───────────────────────────────────────────────────────
const documentation: PosDocumentation = {
  processDescription: "Plant operating states were defined by decomposing power operation and each outage type into mutually exclusive, collectively exhaustive states.",
  evolutionSelectionAndDefinitions: "Five outage types cover refuelling, short shutdowns, reactor trips, maintenance and extended outages.",
  posIdentificationProcessAndCriteria: "States delineated where barrier status, available SSCs, or decay-heat level change materially.",
  posCharacteristics: "Each state characterised by its mode, coolant temperature, open barriers, and decay heat.",
  durationsTimesSinceShutdownFrequencies: "Hours and entries per year of each state calculated from the outage types.",
  decayHeatPerPos: "Decay heat calculated from the plant curve for each shutdown state.",
  praTaskInterfaces: "Interfaces with initiating-event and event-sequence analyses identified, with the outage durations and counts behind the state time fractions carried in the Data Analysis outage records (OG-1, OG-2).",
  modelUncertaintySources: "Model uncertainty is recorded in the assumptions and in the reason for each exclusion.",
  asBuiltLimitations: "Analysis precedes as-built validation; pre-operational assumptions track closure.",
  implementsSrs: [{ sr: "POS-D1", hlr: "D" }, { sr: "POS-D2", hlr: "D" }, { sr: "POS-D3", hlr: "D" }],
};

// ─── Conformance matrix ──────────────────────────────────────────────────
// Conformance is derived live from the analysis data (deriveConformance in
// posSelectors), so completing a step turns its requirements green. The stored
// matrix is left empty so the derivation is the single source of truth.
const conformanceMatrix: SRConformance[] = [];

const REVIEWERS = [
  { id: "rev-1", name: "Dr. Nadia Hartwell", role: "INTERNAL_REVIEWER" as const, organization: "Generic Nuclear LLC", title: "Lead Technical Reviewer" },
  { id: "rev-2", name: "Marc Béland", role: "INTERNAL_REVIEWER" as const, organization: "Generic Nuclear LLC", title: "Independent Reviewer · Systems" },
  { id: "rev-3", name: "Priya Subramanian", role: "INTERNAL_REVIEWER" as const, organization: "Generic Nuclear LLC", title: "Independent Reviewer · HRA" },
  { id: "approver-1", name: "Dr. Ji-won Chen", role: "INTERNAL_APPROVER" as const, organization: "Generic Nuclear LLC", title: "Director, Risk Engineering", qualification: "NQA-1 §2 Lead Reviewer (certified 2022, renewal 2025)" },
];

const REVIEW_COMMENTS = [
  {
    uuid: "irc-1",
    authorRole: "INTERNAL_REVIEWER" as const,
    authorId: "rev-1",
    createdAt: "2026-05-26T10:00:00Z",
    associatedSr: "POS-A3",
    text: "Forced cooldown on SCS has no coolant temperature.",
    resolved: true,
    resolution: "Temperature entered, 100 to 300 °C.",
    resolvedAt: "2026-05-28T08:00:00Z",
    resolvedBy: "rev-1",
    severity: "MAJOR" as const,
  },
  {
    uuid: "irc-4",
    authorRole: "INTERNAL_REVIEWER" as const,
    authorId: "rev-1",
    createdAt: "2026-05-27T14:00:00Z",
    associatedSr: "POS-C4",
    text: "The maintenance states have no decay heat.",
    resolved: true,
    resolution: "Calculated from the plant curve.",
    resolvedAt: "2026-05-28T08:30:00Z",
    resolvedBy: "rev-1",
    severity: "MAJOR" as const,
  },
  {
    uuid: "irc-5",
    authorRole: "INTERNAL_REVIEWER" as const,
    authorId: "rev-2",
    createdAt: "2026-05-27T15:00:00Z",
    associatedSr: "POS-C1",
    text: "Please confirm the number of short shutdowns per year.",
    resolved: false,
    severity: "MINOR" as const,
  },
  {
    uuid: "irc-6",
    authorRole: "INTERNAL_REVIEWER" as const,
    authorId: "rev-3",
    createdAt: "2026-05-28T06:00:00Z",
    text: "Please note the source document of each coolant temperature.",
    resolved: false,
    severity: "OBSERVATION" as const,
  },
  {
    uuid: "irc-9",
    authorRole: "INTERNAL_APPROVER" as const,
    authorId: "approver-1",
    createdAt: "2026-05-28T09:40:00Z",
    text: "The list of states is sound. Confirm the outage counts before sign-off.",
    resolved: false,
    severity: "OBSERVATION" as const,
  },
];

const documentEvidences: PosDocumentEvidence[] = [
  { uuid: "DB-01", number: 1, documentId: "DOC-01", page: 21, region: { x: 0.1174, y: 0.5808, width: 0.7647, height: 0.0214 }, inputs: ["THERMAL_POWER"] },
  { uuid: "DB-02", number: 2, documentId: "DOC-01", page: 21, region: { x: 0.1174, y: 0.7514, width: 0.7647, height: 0.0411 }, inputs: ["TEMPERATURE"] },
];

const POS_ANALYSIS: PlantOperatingStatesAnalysis = {
  uuid: "POS-GENERIC-1",
  name: "POS Workbook 1",
  type: TechnicalElementTypes.PLANT_OPERATING_STATES_ANALYSIS,
  version: "2",
  created: "2026-04-02",
  modified: "2026-05-28",
  owner: "Aakash Patel",
  workflowState: "DRAFT",
  workflowHistory: [
    { state: "DRAFT", enteredAt: "2026-04-02", actor: "Aakash Patel" },
  ],
  capabilityCategory: "CC-II",
  plantStage: "PRE_OPERATIONAL",
  metadata: {
    versionInfo: { version: "2", lastUpdated: "2026-05-28", schemaVersion: "0.0.1" },
    analysisDate: "2026-05-28",
    analysts: ["Aakash Patel"],
    reviewers: REVIEWERS,
    scope: "Internal events, all plant operating states, full operating cycle.",
    limitations: ["Pre-operational; pending as-built validation."],
    lastModifiedDate: "2026-05-28",
    lastModifiedBy: "Aakash Patel",
    plantIdentity: {
      name: "Generic HTGR",
      vendor: "Generic Nuclear LLC",
      reactorType: "High-temperature gas-cooled reactor (prismatic)",
      thermalPower: "350 MWth",
      primaryCoolant: "Helium",
      intermediateCoolant: "None (direct steam cycle)",
      powerConversionFluid: "Steam (Rankine cycle)",
      siteName: "Generic site",
    },
  },
  conformanceMatrix,
  internalReviewComments: {
    comments: REVIEW_COMMENTS,
    openCount: REVIEW_COMMENTS.filter((c) => !c.resolved).length,
    resolvedCount: REVIEW_COMMENTS.filter((c) => c.resolved).length,
  },
  activePeerReviewIds: [],
  activeAuditIds: [],
  includesNonInternalHazardGroups: false,
  radioactiveMaterialSources,
  plantOperatingStates,
  outageTypes,
  temperatureUnit: "°C",
  decayHeatMethod: "PLANT_CURVE",
  screeningRecords,
  decayHeatCharacterizations: [],
  plantRepresentationAccuracy,
  modelUncertainty,
  preOperationalAssumptions,
  documentation,
  documentEvidences,
  configurationControlRecordId: "cc-2026.04.18-001",
  decayHeatOperatingDays: 540,
  decayHeatCurve: {
    points: [
      { hours: 0.1, fractionOfPower: 0.0158 },
      { hours: 1, fractionOfPower: 0.01 },
      { hours: 2, fractionOfPower: 0.0091429 },
      { hours: 18, fractionOfPower: 0.0045714 },
      { hours: 96, fractionOfPower: 0.0025714 },
      { hours: 240, fractionOfPower: 0.0018571 },
      { hours: 336, fractionOfPower: 0.0015714 },
      { hours: 504, fractionOfPower: 0.0015714 },
    ],
  },
  newlyDevelopedMethodIds: [],
  exampleDocuments: [
    { id: "DOC-01", name: "MHTGR-350 Core Design Benchmark", kind: "doc", sizeLabel: "OECD/NEA", uploadedLabel: "MHTGR-350 benchmark", extracted: "Core thermal power, helium pressure, core inlet and outlet temperatures, mass flow, prismatic core design", linked: 5, url: "/api/example-documents/pos/mhtgr-benchmark", citation: "OECD/NEA MHTGR-350 MW Core Design Benchmark, INL results, OSTI 1129932 (https://www.osti.gov/biblio/1129932)" },
    { id: "DOC-02", name: "Multi-physics steady-state analysis of the MHTGR-350", kind: "doc", sizeLabel: "J. Nucl. Sci. Technol.", uploadedLabel: "2017", extracted: "Confirms 350 MWt, 6.4 MPa, 259 and 687 °C, 157.1 kg/s helium flow", linked: 4, url: "/api/example-documents/pos/mhtgr-analysis", citation: "Multi-physics steady-state analysis of the MHTGR-350, J. Nucl. Sci. Technol. 2017 (https://doi.org/10.1080/00223131.2017.1299649)" },
    { id: "DOC-03", name: "Modular HTGR Safety Characterization", kind: "doc", sizeLabel: "ORNL", uploadedLabel: "Pub49707", extracted: "Passive decay heat removal, the RCCS and SCS, loss of forced cooling", linked: 4, url: "/api/example-documents/pos/htgr-safety", citation: "Overview of Modular HTGR Safety Characterization, ORNL Pub49707 (https://info.ornl.gov/sites/publications/files/Pub49707.pdf)" },
    { id: "DOC-04", name: "NGNP PRA White Paper", kind: "doc", sizeLabel: "INL", uploadedLabel: "INL/EXT-11-21270", extracted: "HTGR PRA approach, plant operating states, licensing basis events", linked: 5, url: "/api/example-documents/pos/ngnp-pra", citation: "NGNP Probabilistic Risk Assessment White Paper, INL/EXT-11-21270 (http://large.stanford.edu/courses/2015/ph241/al-alami1/docs/11-21270.pdf)" },
  ],
};

export { POS_ANALYSIS };
