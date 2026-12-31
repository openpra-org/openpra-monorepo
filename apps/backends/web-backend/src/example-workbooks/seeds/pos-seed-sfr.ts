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
import { type BaseModelUncertaintyDocumentation, type PlantRepresentationAccuracy } from "interfaces-mef-types/core/documentation";
import { type SRConformance } from "interfaces-mef-types/core/pra-common";

function source(uuid: string, name: string, location: SourceLocation, description: string, barriers: string[]): RadioactiveSource {
  return {
    uuid,
    name,
    location,
    description,
    radionuclides: ["Na-24", "Cs-137", "Sr-90", "I-131", "Kr-85"],
    releasePaths: ["Primary sodium boundary", "Cover gas system"],
    barriers,
    screeningStatus: ScreeningStatus.RETAINED,
  };
}

const DA_WORKBOOK = "example-da-sfr";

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

const BARRIER_NAMES = ["Stainless steel cladding", "Primary sodium boundary", "Reactor cover gas boundary", "Containment"];
const CORE_FUEL = source("SRC-CORE", "In-core metallic driver fuel", SourceLocation.IN_CORE, "In-core metallic fuel inventory.", BARRIER_NAMES);
const PRIMARY_SODIUM = source("SRC-NA", "Activated primary sodium", SourceLocation.EX_CORE, "Na-24 activity in the primary sodium.", ["Primary sodium boundary", "Reactor cover gas boundary", "Containment"]);
const STORED_FUEL = source("SRC-IVS", "Spent subassemblies in in-tank storage", SourceLocation.EX_CORE, "Discharged subassemblies in the in-tank storage basket.", BARRIER_NAMES);
const radioactiveMaterialSources = [CORE_FUEL, PRIMARY_SODIUM, STORED_FUEL];

function stateBarriers(open: string[]): RadionuclideTransportBarrier[] {
  return BARRIER_NAMES.map((name, index) => ({
    uuid: `BAR-${name.split(" ").join("-")}-${index}`,
    name,
    status: open.includes(name) ? BarrierStatus.OPEN : BarrierStatus.INTACT,
    monitoringParameters: ["Activity monitors", "Cover gas monitors"],
    breachCriteria: ["Measured activity exceeds limit"],
  }));
}

const plantOperatingStates: PlantOperatingState[] = [
  makeState({
    uuid: "POS-01",
    name: "Full power",
    operatingMode: OperatingMode.POWER,
    temperature: { min: 371, max: 473, units: "°C" },
    meanDurationHours: 5978,
    meanEntryFrequency: 0,
  }),
  makeState({
    uuid: "POS-02",
    name: "Reduced and experimental power",
    operatingMode: OperatingMode.POWER,
    temperature: { min: 360, max: 473, units: "°C" },
    meanDurationHours: 700,
    meanEntryFrequency: 8,
  }),
  makeState({
    uuid: "POS-03",
    name: "Hot standby",
    operatingMode: OperatingMode.STARTUP,
    temperature: { min: 340, max: 400, units: "°C" },
    decayHeatMw: 0.52,
    meanDurationHours: 150,
    meanEntryFrequency: 8,
    meanTimeAfterShutdownHours: 2,
  }),
  makeState({
    uuid: "POS-04",
    name: "Auxiliary-pump decay heat removal",
    operatingMode: OperatingMode.SHUTDOWN,
    temperature: { min: 320, max: 380, units: "°C" },
    decayHeatMw: 0.26,
    meanDurationHours: 220,
    meanEntryFrequency: 8,
    meanTimeAfterShutdownHours: 24,
  }),
  makeState({
    uuid: "POS-05",
    name: "Refuelling under sodium",
    operatingMode: OperatingMode.REFUELING,
    temperature: { min: 355, max: 390, units: "°C" },
    openBarriers: ["Reactor cover gas boundary"],
    decayHeatMw: 0.11,
    meanDurationHours: 680,
    meanEntryFrequency: 8,
    meanTimeAfterShutdownHours: 240,
    outageSource: { workbookId: DA_WORKBOOK },
  }),
  makeState({
    uuid: "POS-06",
    name: "Long-term shutdown",
    operatingMode: OperatingMode.SHUTDOWN,
    temperature: { min: 230, max: 320, units: "°C" },
    decayHeatMw: 0.09,
    meanDurationHours: 380,
    meanEntryFrequency: 1,
    meanTimeAfterShutdownHours: 720,
  }),
  makeState({
    uuid: "POS-07",
    name: "Post-trip natural circulation",
    operatingMode: OperatingMode.SHUTDOWN,
    temperature: { min: 371, max: 510, units: "°C" },
    decayHeatMw: 0.61,
    meanDurationHours: 24,
    meanEntryFrequency: 0.5,
    meanTimeAfterShutdownHours: 1,
  }),
  makeState({
    uuid: "POS-08",
    name: "Maintenance, shutdown cooler out of service",
    operatingMode: OperatingMode.MAINTENANCE,
    temperature: { min: 300, max: 380, units: "°C" },
    decayHeatMw: 0.09,
    meanDurationHours: 150,
    meanEntryFrequency: 1,
    meanTimeAfterShutdownHours: 504,
    outageSource: { workbookId: DA_WORKBOOK },
  }),
  makeState({
    uuid: "POS-09",
    name: "Maintenance, intermediate loop isolated",
    operatingMode: OperatingMode.MAINTENANCE,
    temperature: { min: 300, max: 380, units: "°C" },
    decayHeatMw: 0.09,
    meanDurationHours: 32,
    meanEntryFrequency: 1,
    meanTimeAfterShutdownHours: 336,
  }),
];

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
    name: "Refuelling under sodium",
    outagesPerYear: 8,
    outageId: "OG-1",
    hours: { "POS-02": 87.5, "POS-03": 18.75, "POS-04": 27.5, "POS-05": 85 },
    hoursFromDa: ["POS-05"],
  }),
  makeOutageType({
    uuid: "OT-02",
    name: "Long shutdown",
    outagesPerYear: 1,
    hours: { "POS-06": 380 },
  }),
  makeOutageType({
    uuid: "OT-03",
    name: "Reactor trip",
    outagesPerYear: 0.5,
    hours: { "POS-07": 48 },
  }),
  makeOutageType({
    uuid: "OT-04",
    name: "Shutdown-cooler maintenance outage",
    outagesPerYear: 1,
    outageId: "OG-2",
    hours: { "POS-08": 150, "POS-09": 32 },
    hoursFromDa: ["POS-08"],
  }),
  makeOutageType({
    uuid: "OT-05",
    name: "Extended outage",
    outagesPerYear: 0.1,
    hours: { "POS-06": 4460 },
    reasonNotKept: "Not a routine outage",
  }),
];

const screeningRecords: PosScreeningRecord[] = [
  { posId: "POS-09", retained: false, justification: "Bounded by the cooler outage" },
];

const plantRepresentationAccuracy: PlantRepresentationAccuracy = {
  scope: "OPERATING",
  accuracy: ImportanceLevel.HIGH,
  basis: "Built from the as-operated plant configuration, the benchmark specifications, and operating records. Consistent with the as-built plant.",
  detailConsistentWithPlant: true,
  sufficientForRiskSignificantContributors: true,
  sufficiencyJustification: "Risk-significant states (post-trip natural circulation, shutdown cooler out of service) are characterised from operating data.",
  highConfidenceAreas: ["Operating modes", "Barrier status", "State durations from operating records"],
  lowerConfidenceAreas: ["Maintenance durations"],
  improvementPlans: ["Check the maintenance durations against the operating records."],
  implementsSrs: [{ sr: "POS-D1", hlr: "D" }],
};

const modelUncertainty: BaseModelUncertaintyDocumentation = {
  uuid: "POS-MU-1",
  name: "POS model uncertainty documentation",
  uncertaintySources: [],
  relatedAssumptions: [],
  reasonableAlternatives: [],
};

const documentation: PosDocumentation = {
  processDescription: "Plant operating states were defined by decomposing power operation and each outage type into mutually exclusive, collectively exhaustive states.",
  evolutionSelectionAndDefinitions: "Five outage types cover refuelling, long shutdowns, reactor trips, maintenance and extended outages.",
  posIdentificationProcessAndCriteria: "States delineated where barrier status, available SSCs, or decay-heat-removal configuration change materially.",
  posCharacteristics: "Each state characterised by its mode, coolant temperature, open barriers, and decay heat.",
  durationsTimesSinceShutdownFrequencies: "Hours and entries per year of each state calculated from the outage types.",
  decayHeatPerPos: "Decay heat calculated from the plant curve for each shutdown state.",
  praTaskInterfaces: "Interfaces with initiating-event and event-sequence analyses identified, with the outage durations and counts behind the state time fractions carried in the Data Analysis outage records (OG-1, OG-2).",
  modelUncertaintySources: "Model uncertainty is recorded in the reason for each exclusion.",
  asBuiltLimitations: "Analysis reflects the as-operated plant configuration and operating records.",
  implementsSrs: [{ sr: "POS-D1", hlr: "D" }, { sr: "POS-D2", hlr: "D" }, { sr: "POS-D3", hlr: "D" }],
};

const conformanceMatrix: SRConformance[] = [];

const REVIEWERS = [
  { id: "sfr-rev-1", name: "Dr. Liam Novak", role: "INTERNAL_REVIEWER" as const, organization: "Generic Fast Reactor Co.", title: "Lead Technical Reviewer" },
  { id: "sfr-rev-2", name: "Sofia Marchetti", role: "INTERNAL_REVIEWER" as const, organization: "Generic Fast Reactor Co.", title: "Independent Reviewer · Systems" },
  { id: "sfr-rev-3", name: "Raj Anand", role: "INTERNAL_REVIEWER" as const, organization: "Generic Fast Reactor Co.", title: "Independent Reviewer · Thermal-Hydraulics" },
  { id: "sfr-approver-1", name: "Dr. Helen Cho", role: "INTERNAL_APPROVER" as const, organization: "Generic Fast Reactor Co.", title: "Director, Risk Engineering", qualification: "NQA-1 §2 Lead Reviewer (certified 2023, renewal 2026)" },
];

const REVIEW_COMMENTS = [
  {
    uuid: "src-1",
    authorRole: "INTERNAL_REVIEWER" as const,
    authorId: "sfr-rev-1",
    createdAt: "2026-06-15T10:00:00Z",
    associatedSr: "POS-A3",
    text: "Auxiliary-pump decay heat removal has no coolant temperature.",
    resolved: true,
    resolution: "Temperature entered, 320 to 380 °C.",
    resolvedAt: "2026-06-16T08:00:00Z",
    resolvedBy: "sfr-rev-1",
    severity: "MAJOR" as const,
  },
  {
    uuid: "src-4",
    authorRole: "INTERNAL_REVIEWER" as const,
    authorId: "sfr-rev-1",
    createdAt: "2026-06-16T14:00:00Z",
    associatedSr: "POS-C4",
    text: "The maintenance states have no decay heat.",
    resolved: true,
    resolution: "Calculated from the plant curve.",
    resolvedAt: "2026-06-17T08:00:00Z",
    resolvedBy: "sfr-rev-1",
    severity: "MAJOR" as const,
  },
  {
    uuid: "src-5",
    authorRole: "INTERNAL_REVIEWER" as const,
    authorId: "sfr-rev-2",
    createdAt: "2026-06-16T15:00:00Z",
    associatedSr: "POS-C1",
    text: "Please confirm the number of long shutdowns per year.",
    resolved: false,
    severity: "MINOR" as const,
  },
  {
    uuid: "src-6",
    authorRole: "INTERNAL_REVIEWER" as const,
    authorId: "sfr-rev-3",
    createdAt: "2026-06-17T06:00:00Z",
    text: "Please note the source document of each coolant temperature.",
    resolved: false,
    severity: "OBSERVATION" as const,
  },
  {
    uuid: "src-9",
    authorRole: "INTERNAL_APPROVER" as const,
    authorId: "sfr-approver-1",
    createdAt: "2026-06-17T09:40:00Z",
    text: "The list of states is sound. Confirm the outage counts before sign-off.",
    resolved: false,
    severity: "OBSERVATION" as const,
  },
];

const documentEvidences: PosDocumentEvidence[] = [
  { uuid: "DB-01", number: 1, documentId: "DOC-01", page: 19, region: { x: 0.1373, y: 0.1566, width: 0.5172, height: 0.0202 }, inputs: ["THERMAL_POWER"] },
  { uuid: "DB-02", number: 2, documentId: "DOC-01", page: 19, region: { x: 0.1373, y: 0.3121, width: 0.2042, height: 0.0202 }, inputs: ["TEMPERATURE"] },
];

const POS_ANALYSIS_SFR: PlantOperatingStatesAnalysis = {
  uuid: "POS-GENERIC-2",
  name: "POS Workbook 2",
  type: TechnicalElementTypes.PLANT_OPERATING_STATES_ANALYSIS,
  version: "1",
  created: "2026-06-01",
  modified: "2026-06-18",
  owner: "Dana Okafor",
  workflowState: "DRAFT",
  workflowHistory: [
    { state: "DRAFT", enteredAt: "2026-06-01", actor: "Dana Okafor" },
  ],
  capabilityCategory: "CC-II",
  plantStage: "OPERATIONAL",
  metadata: {
    versionInfo: { version: "1", lastUpdated: "2026-06-18", schemaVersion: "0.0.1" },
    analysisDate: "2026-06-18",
    analysts: ["Dana Okafor"],
    reviewers: REVIEWERS,
    scope: "Internal events, all plant operating states, full operating cycle.",
    limitations: ["Built from the as-operated plant configuration and operating records."],
    lastModifiedDate: "2026-06-18",
    lastModifiedBy: "Dana Okafor",
    plantIdentity: {
      name: "Generic SFR",
      vendor: "Generic Fast Reactor Co.",
      reactorType: "Sodium-cooled fast reactor (pool type)",
      thermalPower: "62.5 MWth",
      primaryCoolant: "Sodium",
      intermediateCoolant: "Sodium (intermediate loop)",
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
  documentation,
  documentEvidences,
  configurationControlRecordId: "cc-2026.04.18-001",
  decayHeatOperatingDays: 180,
  decayHeatCurve: {
    points: [
      { hours: 0.1, fractionOfPower: 0.0155 },
      { hours: 1, fractionOfPower: 0.00976 },
      { hours: 2, fractionOfPower: 0.00832 },
      { hours: 24, fractionOfPower: 0.00416 },
      { hours: 240, fractionOfPower: 0.00176 },
      { hours: 336, fractionOfPower: 0.00144 },
      { hours: 504, fractionOfPower: 0.00144 },
      { hours: 720, fractionOfPower: 0.00144 },
    ],
  },
  newlyDevelopedMethodIds: [],
  exampleDocuments: [
    { id: "DOC-01", name: "EBR-II SHRT Benchmark Specifications", kind: "doc", sizeLabel: "Argonne", uploadedLabel: "ANL-ARC-226", extracted: "Core thermal power 62.5 MWt, primary sodium flow, core inlet and outlet temperatures, pool geometry, steady full-power conditions", linked: 5, url: "/api/example-documents/pos/sfr-benchmark", citation: "Benchmark Specifications and Data Requirements for EBR-II Shutdown Heat Removal Tests SHRT-17 and SHRT-45R, Argonne ANL-ARC-226, 2012 (https://www.osti.gov/biblio/1432465)" },
    { id: "DOC-02", name: "Benchmark Analysis of EBR-II Shutdown Heat Removal Tests", kind: "doc", sizeLabel: "IAEA", uploadedLabel: "IAEA-TECDOC-1819", extracted: "Confirms the operating point and the loss-of-flow and loss-of-heat-sink transient behaviour", linked: 4, url: "/api/example-documents/pos/sfr-shrt-analysis", citation: "Benchmark Analysis of EBR-II Shutdown Heat Removal Tests, IAEA-TECDOC-1819, 2017 (https://www.iaea.org/publications/12247)" },
    { id: "DOC-03", name: "EBR-II Hazard Summary Report", kind: "doc", sizeLabel: "Argonne", uploadedLabel: "ANL-5719", extracted: "Accident set, plant configurations, decay heat removal by natural circulation in the pool", linked: 4, url: "/api/example-documents/pos/sfr-hazard", citation: "Hazard Summary Report, Experimental Breeder Reactor II (EBR-II), Argonne ANL-5719 (https://digital.library.unt.edu/ark:/67531/metadc11523/)" },
    { id: "DOC-04", name: "EBR-II Level 1 Probabilistic Risk Assessment", kind: "doc", sizeLabel: "Argonne", uploadedLabel: "ANL-NSE-2", extracted: "SFR PRA method, initiating events, plant states, risk results for this reactor", linked: 5, url: "/api/example-documents/pos/sfr-pra", citation: "Experimental Breeder Reactor II (EBR-II) Level 1 Probabilistic Risk Assessment, Argonne ANL-NSE-2, 2018 (https://www.osti.gov/biblio/1483951)" },
    { id: "DOC-05", name: "EBR-II Inherent Shutdown and Heat Removal Tests", kind: "doc", sizeLabel: "Argonne", uploadedLabel: "CONF-850410-6", extracted: "Passive shutdown by negative reactivity feedback, natural-circulation decay-heat removal", linked: 3, url: "/api/example-documents/pos/sfr-inherent", citation: "EBR-II Inherent Shutdown and Heat Removal Tests, Argonne CONF-850410-6" },
  ],
};

export { POS_ANALYSIS_SFR };
