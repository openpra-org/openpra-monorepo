import { TechnicalElement, TechnicalElementTypes } from "../technical-element";
import { Named, Unique } from "../core/meta";
import { Frequency, FrequencyWithDistribution } from "../core/events";
import { ScreeningStatus } from "../core/shared-patterns";
import { BaseModelUncertaintyDocumentation, PreOperationalAssumption, PlantRepresentationAccuracy } from "../core/documentation";
import { HlrId, PlantStage, SRReference } from "../core/pra-common";

export type PosTemperatureUnit = "°C" | "°F";

export type PosDecayHeatMethod = "TYPED" | "WIGNER_WAY" | "PLANT_CURVE";

export interface PosOutageSource {
  workbookId: string;
}

export interface PosOutageRecordSource {
  workbookId: string;
  outageId: string;
}

export enum OperatingMode {
  POWER = "POWER",
  STARTUP = "STARTUP",
  SHUTDOWN = "SHUTDOWN",
  REFUELING = "REFUELING",
  MAINTENANCE = "MAINTENANCE",
}

export enum BarrierStatus {
  INTACT = "INTACT",
  BREACHED = "BREACHED",
  DEGRADED = "DEGRADED",
  BYPASSED = "BYPASSED",
  DEINERTED = "DEINERTED",
  DRAINED = "DRAINED",
  OPEN = "OPEN",
}

export enum SourceLocation {
  IN_CORE = "IN_CORE",
  EX_CORE = "EX_CORE",
}

export interface ParameterRange {
  min: number;
  max: number;
  representative: number;
  units?: string;
}

export interface PosTemperatureRange {
  min: number;
  max: number;
  units?: string;
}

export interface RadioactiveSource extends Unique, Named {
  location: SourceLocation;
  description: string;
  radionuclides: string[];
  releasePaths: string[];
  barriers: string[];
  screeningStatus: ScreeningStatus;
  exclusionJustification?: string;
}

export interface RadionuclideTransportBarrier extends Unique, Named {
  status?: BarrierStatus;
  monitoringParameters: string[];
  breachCriteria: string[];
}

export interface ReactorCoolantSystemParameters {
  reactorCoolantTemperature?: PosTemperatureRange;
  decayHeatLevel: ParameterRange;
}

export interface TimeVaryingCondition extends Unique, Named {
  timeHours: number;
  parameter: string;
  value: number;
  units?: string;
  uncertainty?: number;
  impactOnSafetyFunctions: string;
  requiresMonitoring: boolean;
}

export interface HazardGroupReview {
  hazardGroup: string;
  hazardBarrierEffectivenessChanges: string[];
  propagationPathwayModifications: string[];
  sscFragilityModifications: string[];
  conditionsRemainSufficient: boolean;
  basis: string;
}

export interface PlantOperatingState extends Unique, Named {
  evolutionId?: string;
  operatingMode: OperatingMode;

  radioactiveMaterialSources: RadioactiveSource[];
  rcsParameters: ReactorCoolantSystemParameters;
  decayHeatLevelDefined: boolean;
  radionuclideTransportBarriers: RadionuclideTransportBarrier[];

  meanDurationHours: number;
  meanTimeAfterShutdownHours?: number;
  meanEntryFrequency: Frequency | FrequencyWithDistribution;
  outageSource?: PosOutageSource;

  preOperationalAssumptions?: PreOperationalAssumption[];
}

export interface PlantEvolution extends Unique {
  name: string;
  preOperationalAssumptions?: PreOperationalAssumption[];
}

export interface PosOutageStateHours {
  posId: string;
  hours: number;
  valueFrom?: "TYPED" | "DA";
}

export interface PosOutageType extends Unique {
  name: string;
  outagesPerYear?: number;
  outageSource?: PosOutageRecordSource;
  stateHours: PosOutageStateHours[];
  retained: boolean;
  justification: string;
}

export type PosUncertainInputKind =
  | "THERMAL_POWER"
  | "DECAY_HEAT_FACTOR"
  | "HOURS_AFTER_SHUTDOWN"
  | "DECAY_HEAT"
  | "OUTAGES_PER_YEAR"
  | "HOURS_PER_OUTAGE"
  | "STATE_HOURS";

export type PosDistributionFamily = "NORMAL" | "LOGNORMAL" | "GAMMA" | "MAXIMUM_ENTROPY";

export interface PosInputDistribution {
  family: PosDistributionFamily;
  standardDeviation?: number;
  errorFactor?: number;
  shape?: number;
  lower?: number;
  upper?: number;
}

export interface PosUncertainInput extends Unique {
  kind?: PosUncertainInputKind;
  outageTypeId?: string;
  posId?: string;
  distribution?: PosInputDistribution;
}

export type PosEvidenceInput =
  | "REACTOR_TYPE"
  | "THERMAL_POWER"
  | "RADIOACTIVE_SOURCES"
  | "BARRIERS"
  | "STATES"
  | "OPERATING_MODE"
  | "TEMPERATURE"
  | "OPEN_BARRIERS"
  | "HOURS_AFTER_SHUTDOWN"
  | "DECAY_HEAT"
  | "ASSUMPTIONS"
  | "EXCLUDED_STATES"
  | "OUTAGE_TYPES"
  | "OUTAGES_PER_YEAR"
  | "STATE_HOURS"
  | "EXCLUDED_OUTAGE_TYPES"
  | "DISTRIBUTION";

export interface PosEvidenceRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PosDocumentEvidence extends Unique {
  number: number;
  documentId: string;
  page: number;
  region: PosEvidenceRegion;
  inputs: PosEvidenceInput[];
}

export type PosEvidenceType =
  | "DESIGN_BASIS"
  | "PROCESS_DRAWING"
  | "ELECTRICAL_I_AND_C"
  | "OPERATING_PROCEDURE"
  | "WORK_CONTROL"
  | "ENGINEERING_CALCULATION"
  | "HAZARD_BARRIER"
  | "HUMAN_FACTORS"
  | "OPERATING_EXPERIENCE"
  | "CONFIGURATION_CONTROL"
  | "INTERVIEW_WALKDOWN";

export type PosEvidenceStatus = "PRELIMINARY" | "APPROVED" | "AS_BUILT" | "AS_OPERATED" | "SUPERSEDED";

export interface PosEvidenceRecord extends Unique {
  identifier: string;
  title: string;
  revision: string;
  effectiveDate: string;
  evidenceType: PosEvidenceType;
  lifecycleStatus: PosEvidenceStatus;
  citation: string;
  extractedFact: string;
  affectedEvolutionIds: string[];
  affectedPosIds: string[];
  limitation?: string;
  reviewer?: string;
}

export type EvolutionSearchMethod =
  | "MODE_LIFECYCLE"
  | "PROCEDURE_ACTIVITY"
  | "SYSTEM_SAFETY_FUNCTION"
  | "SOURCE_BARRIER"
  | "EXPERIENCE_PERSONNEL";

export interface EvolutionSearchRecord extends Unique {
  method: EvolutionSearchMethod;
  evidenceIds: string[];
  identifiedEvolutionIds: string[];
  complete: boolean;
  basis: string;
}

export type PosBoundaryDimension =
  | "RADIOACTIVE_SOURCE"
  | "CRITICALITY_POWER"
  | "TIME_AFTER_SHUTDOWN"
  | "COOLANT_CONDITION"
  | "PROCESS_BOUNDARY"
  | "DECAY_HEAT_REMOVAL"
  | "INSTRUMENTATION"
  | "AUTOMATION"
  | "SSC_ALIGNMENT"
  | "SUPPORT_SYSTEMS"
  | "RADIONUCLIDE_BARRIER"
  | "HAZARD_BARRIER"
  | "HUMAN_ACTIVITY"
  | "HUMAN_CONTEXT";

export type PosBoundaryDisposition = "UNRESOLVED" | "RETAIN" | "COMBINE";

export interface PosCandidateBoundary extends Unique {
  evolutionId: string;
  sequence: number;
  label: string;
  activity: string;
  entryCondition: string;
  changedDimensions: PosBoundaryDimension[];
  evidenceIds: string[];
  stateBeforeId?: string;
  stateAfterId?: string;
  disposition: PosBoundaryDisposition;
  basis: string;
}

export type PosImpactResult = "CHANGED" | "UNCHANGED" | "UNRESOLVED";
export type PosBoundaryInterfaceCode =
  | "IE"
  | "ES"
  | "SC"
  | "SY"
  | "HR"
  | "DA"
  | "FL"
  | "F"
  | "S"
  | "HS"
  | "W"
  | "XF"
  | "O"
  | "ESQ"
  | "MS"
  | "RC"
  | "RI";

export interface PosBoundaryInterfaceReview extends Unique {
  technicalElementCode: PosBoundaryInterfaceCode;
  result: PosImpactResult;
  affectedArtifact: string;
  responsibleAnalyst: string;
  reviewStatus: "NOT_REVIEWED" | "PENDING" | "CONFIRMED";
  technicalBasis: string;
}

export interface PosBoundaryImpactAssessment {
  boundaryId: string;
  interfaceReviews: PosBoundaryInterfaceReview[];
  exposureTreatment: "UNRESOLVED" | "TIME_BASED" | "DEMAND_BASED" | "BOTH" | "NOT_APPLICABLE";
  exposureResult: PosImpactResult;
  exposureBasis: string;
  riskSignificanceCheck: "UNRESOLVED" | "PRESERVED" | "COULD_MASK";
  riskSignificanceBasis: string;
  conclusion: PosBoundaryDisposition;
  basis: string;
  reviewer?: string;
}

export interface PosBaselineReview {
  revision: string;
  status: "DRAFT" | "READY" | "BASELINED";
  reviewer: string;
  reviewDate: string;
  evolutionTraceable: boolean;
  boundaryTraceable: boolean;
  groupingTraceable: boolean;
  quantificationTraceable: boolean;
  interfacesTraceable: boolean;
  openAssumptions: number;
  changeSummary: string;
}

export interface PlantOperatingStateGroup extends Unique, Named {
  memberPosIds: string[];
  preOperationalAssumptions?: PreOperationalAssumption[];
}

export interface PosScreeningRecord {
  posId: string;
  retained: boolean;
  justification: string;
}

export interface DecayHeatCharacterization {
  posId: string;
  decayHeatLevel: ParameterRange;
  timeAfterShutdownHours: number;
  basis: string;
  isLpsd: boolean;
  implementsSrs: SRReference[];
}

export interface PosDocumentation {
  processDescription: string;
  evolutionSelectionAndDefinitions: string;
  posIdentificationProcessAndCriteria: string;
  posCharacteristics: string;
  durationsTimesSinceShutdownFrequencies: string;
  decayHeatPerPos: string;
  praTaskInterfaces: string;
  modelUncertaintySources: string;
  asBuiltLimitations: string;
  implementsSrs: SRReference[];
}

export interface PosLinkedWorkbooks {
  DA?: string;
}

export interface PlantOperatingStatesAnalysis
  extends TechnicalElement<TechnicalElementTypes.PLANT_OPERATING_STATES_ANALYSIS> {
  includesNonInternalHazardGroups: boolean;
  linkedWorkbooks?: PosLinkedWorkbooks;
  radioactiveMaterialSources?: RadioactiveSource[];

  plantEvolutions?: PlantEvolution[];
  plantOperatingStates: PlantOperatingState[];
  outageTypes?: PosOutageType[];
  restOfYearStateId?: string;
  uncertainInputs?: PosUncertainInput[];
  temperatureUnit?: PosTemperatureUnit;
  decayHeatMethod?: PosDecayHeatMethod;

  evidenceRegister?: PosEvidenceRecord[];
  evolutionSearchRecords?: EvolutionSearchRecord[];
  candidateBoundaries?: PosCandidateBoundary[];
  boundaryImpactAssessments?: PosBoundaryImpactAssessment[];
  baselineReview?: PosBaselineReview;

  plantOperatingStateGroups?: PlantOperatingStateGroup[];

  screeningRecords: PosScreeningRecord[];

  decayHeatCharacterizations: DecayHeatCharacterization[];

  hazardGroupReviews?: HazardGroupReview[];

  plantRepresentationAccuracy: PlantRepresentationAccuracy;

  modelUncertainty: BaseModelUncertaintyDocumentation;
  preOperationalAssumptions?: PreOperationalAssumption[];

  timeVaryingConditions?: TimeVaryingCondition[];

  documentation: PosDocumentation;
  documentEvidences?: PosDocumentEvidence[];

  configurationControlRecordId?: string;
  newlyDevelopedMethodIds?: string[];

  // additional-to-example
  decayHeatOperatingDays?: number;
  // additional-to-example
  decayHeatCurve?: {
    points: { hours: number; fractionOfPower: number }[];
  };
  // additional-to-example
  exampleDocuments?: ExampleDocumentRef[];
}

// additional-to-example
export interface ExampleDocumentRef {
  id: string;
  name: string;
  kind: "doc" | "sheet" | "image";
  sizeLabel: string;
  uploadedLabel: string;
  extracted: string;
  linked: number;
  url?: string;
  citation?: string;
}

export const POS_SR_CATALOG: Record<string, { hlr: HlrId; stages: PlantStage[] }> = {
  "POS-A1": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-A3": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-A4": { hlr: "A", stages: ["OPERATIONAL"] },
  "POS-A5": { hlr: "A", stages: ["PRE_OPERATIONAL"] },
  "POS-A9": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-A10": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-A12": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-A13": { hlr: "A", stages: ["PRE_OPERATIONAL"] },
  "POS-B1": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-B2": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-B7": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-C1": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-C4": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-C5": { hlr: "C", stages: ["OPERATIONAL"] },
  "POS-D1": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-D2": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"] },
  "POS-D3": { hlr: "D", stages: ["PRE_OPERATIONAL"] },
};
