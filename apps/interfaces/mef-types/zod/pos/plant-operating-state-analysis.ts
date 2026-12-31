import { z } from "zod";
import {
  BarrierStatus,
  OperatingMode,
  SourceLocation,
} from "../../pos/plant-operating-state-analysis";
import type { PlantOperatingStatesAnalysis } from "../../pos/plant-operating-state-analysis";
import { TechnicalElementTypes } from "../../technical-element";
import { technicalElementSchema } from "../technical-element";
import { FrequencySchema, FrequencyWithDistributionSchema } from "../core/events";
import { ScreeningStatusSchema } from "../core/shared-patterns";
import {
  BaseModelUncertaintyDocumentationSchema,
  PlantRepresentationAccuracySchema,
  PreOperationalAssumptionSchema,
} from "../core/documentation";
import { SRReferenceSchema } from "../core/pra-common";

export const PosTemperatureUnitSchema = z.enum(["°C", "°F"]);
export const PosDecayHeatMethodSchema = z.enum(["TYPED", "WIGNER_WAY", "PLANT_CURVE"]);

export const OperatingModeSchema = z.enum(OperatingMode);
export const BarrierStatusSchema = z.enum(BarrierStatus);
export const SourceLocationSchema = z.enum(SourceLocation);

const FrequencyValueSchema = z.union([FrequencySchema, FrequencyWithDistributionSchema]);

export const ParameterRangeSchema = z.object({
  min: z.number(),
  max: z.number(),
  representative: z.number(),
  units: z.string().optional(),
});

export const PosTemperatureRangeSchema = z.object({
  min: z.number(),
  max: z.number(),
  units: z.string().optional(),
});

export const RadioactiveSourceSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  description: z.string(),
  location: SourceLocationSchema,
  radionuclides: z.array(z.string()),
  releasePaths: z.array(z.string()),
  barriers: z.array(z.string()),
  screeningStatus: ScreeningStatusSchema,
  exclusionJustification: z.string().optional(),
});

export const RadionuclideTransportBarrierSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  description: z.string().optional(),
  status: BarrierStatusSchema.optional(),
  monitoringParameters: z.array(z.string()),
  breachCriteria: z.array(z.string()),
});

export const ReactorCoolantSystemParametersSchema = z.object({
  reactorCoolantTemperature: PosTemperatureRangeSchema.optional(),
  decayHeatLevel: ParameterRangeSchema,
});

export const TimeVaryingConditionSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  description: z.string().optional(),
  timeHours: z.number(),
  parameter: z.string(),
  value: z.number(),
  units: z.string().optional(),
  uncertainty: z.number().optional(),
  impactOnSafetyFunctions: z.string(),
  requiresMonitoring: z.boolean(),
});

export const HazardGroupReviewSchema = z.object({
  hazardGroup: z.string(),
  hazardBarrierEffectivenessChanges: z.array(z.string()),
  propagationPathwayModifications: z.array(z.string()),
  sscFragilityModifications: z.array(z.string()),
  conditionsRemainSufficient: z.boolean(),
  basis: z.string(),
});

export const PlantOperatingStateSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  description: z.string().optional(),
  evolutionId: z.string().optional(),
  operatingMode: OperatingModeSchema,
  radioactiveMaterialSources: z.array(RadioactiveSourceSchema),
  rcsParameters: ReactorCoolantSystemParametersSchema,
  decayHeatLevelDefined: z.boolean(),
  radionuclideTransportBarriers: z.array(RadionuclideTransportBarrierSchema),
  meanDurationHours: z.number(),
  meanTimeAfterShutdownHours: z.number().optional(),
  meanEntryFrequency: FrequencyValueSchema,
  outageSource: z.object({ workbookId: z.string() }).optional(),
  preOperationalAssumptions: z.array(PreOperationalAssumptionSchema).optional(),
});

export const PlantEvolutionSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  preOperationalAssumptions: z.array(PreOperationalAssumptionSchema).optional(),
});

export const PosOutageStateHoursSchema = z.object({
  posId: z.string(),
  hours: z.number(),
  valueFrom: z.enum(["TYPED", "DA"]).optional(),
});

export const PosOutageTypeSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  outagesPerYear: z.number().optional(),
  outageSource: z.object({ workbookId: z.string(), outageId: z.string() }).optional(),
  stateHours: z.array(PosOutageStateHoursSchema),
  retained: z.boolean(),
  justification: z.string(),
});

export const PosUncertainInputKindSchema = z.enum([
  "THERMAL_POWER",
  "DECAY_HEAT_FACTOR",
  "HOURS_AFTER_SHUTDOWN",
  "DECAY_HEAT",
  "OUTAGES_PER_YEAR",
  "HOURS_PER_OUTAGE",
  "STATE_HOURS",
]);

export const PosInputDistributionSchema = z.object({
  family: z.enum(["NORMAL", "LOGNORMAL", "GAMMA", "MAXIMUM_ENTROPY"]),
  standardDeviation: z.number().optional(),
  errorFactor: z.number().optional(),
  shape: z.number().optional(),
  lower: z.number().optional(),
  upper: z.number().optional(),
});

export const PosUncertainInputSchema = z.object({
  uuid: z.string(),
  kind: PosUncertainInputKindSchema.optional(),
  outageTypeId: z.string().optional(),
  posId: z.string().optional(),
  distribution: PosInputDistributionSchema.optional(),
});

export const PosEvidenceInputSchema = z.enum([
  "REACTOR_TYPE",
  "THERMAL_POWER",
  "RADIOACTIVE_SOURCES",
  "BARRIERS",
  "STATES",
  "OPERATING_MODE",
  "TEMPERATURE",
  "OPEN_BARRIERS",
  "HOURS_AFTER_SHUTDOWN",
  "DECAY_HEAT",
  "ASSUMPTIONS",
  "EXCLUDED_STATES",
  "OUTAGE_TYPES",
  "OUTAGES_PER_YEAR",
  "STATE_HOURS",
  "EXCLUDED_OUTAGE_TYPES",
  "DISTRIBUTION",
]);

export const PosEvidenceRegionSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().gt(0).max(1),
  height: z.number().gt(0).max(1),
});

export const PosDocumentEvidenceSchema = z.object({
  uuid: z.string(),
  number: z.number().int().min(1),
  documentId: z.string(),
  page: z.number().int().min(1),
  region: PosEvidenceRegionSchema,
  inputs: z.array(PosEvidenceInputSchema),
});

export const PosEvidenceTypeSchema = z.enum([
  "DESIGN_BASIS",
  "PROCESS_DRAWING",
  "ELECTRICAL_I_AND_C",
  "OPERATING_PROCEDURE",
  "WORK_CONTROL",
  "ENGINEERING_CALCULATION",
  "HAZARD_BARRIER",
  "HUMAN_FACTORS",
  "OPERATING_EXPERIENCE",
  "CONFIGURATION_CONTROL",
  "INTERVIEW_WALKDOWN",
]);

export const PosEvidenceStatusSchema = z.enum(["PRELIMINARY", "APPROVED", "AS_BUILT", "AS_OPERATED", "SUPERSEDED"]);

export const PosEvidenceRecordSchema = z.object({
  uuid: z.string(),
  identifier: z.string(),
  title: z.string(),
  revision: z.string(),
  effectiveDate: z.string(),
  evidenceType: PosEvidenceTypeSchema,
  lifecycleStatus: PosEvidenceStatusSchema,
  citation: z.string(),
  extractedFact: z.string(),
  affectedEvolutionIds: z.array(z.string()),
  affectedPosIds: z.array(z.string()),
  limitation: z.string().optional(),
  reviewer: z.string().optional(),
});

export const EvolutionSearchMethodSchema = z.enum([
  "MODE_LIFECYCLE",
  "PROCEDURE_ACTIVITY",
  "SYSTEM_SAFETY_FUNCTION",
  "SOURCE_BARRIER",
  "EXPERIENCE_PERSONNEL",
]);

export const EvolutionSearchRecordSchema = z.object({
  uuid: z.string(),
  method: EvolutionSearchMethodSchema,
  evidenceIds: z.array(z.string()),
  identifiedEvolutionIds: z.array(z.string()),
  complete: z.boolean(),
  basis: z.string(),
});

export const PosBoundaryDimensionSchema = z.enum([
  "RADIOACTIVE_SOURCE",
  "CRITICALITY_POWER",
  "TIME_AFTER_SHUTDOWN",
  "COOLANT_CONDITION",
  "PROCESS_BOUNDARY",
  "DECAY_HEAT_REMOVAL",
  "INSTRUMENTATION",
  "AUTOMATION",
  "SSC_ALIGNMENT",
  "SUPPORT_SYSTEMS",
  "RADIONUCLIDE_BARRIER",
  "HAZARD_BARRIER",
  "HUMAN_ACTIVITY",
  "HUMAN_CONTEXT",
]);

export const PosBoundaryDispositionSchema = z.enum(["UNRESOLVED", "RETAIN", "COMBINE"]);

export const PosCandidateBoundarySchema = z.object({
  uuid: z.string(),
  evolutionId: z.string(),
  sequence: z.number(),
  label: z.string(),
  activity: z.string(),
  entryCondition: z.string(),
  changedDimensions: z.array(PosBoundaryDimensionSchema),
  evidenceIds: z.array(z.string()),
  stateBeforeId: z.string().optional(),
  stateAfterId: z.string().optional(),
  disposition: PosBoundaryDispositionSchema,
  basis: z.string(),
});

export const PosImpactResultSchema = z.enum(["CHANGED", "UNCHANGED", "UNRESOLVED"]);
export const PosBoundaryInterfaceCodeSchema = z.enum([
  "IE",
  "ES",
  "SC",
  "SY",
  "HR",
  "DA",
  "FL",
  "F",
  "S",
  "HS",
  "W",
  "XF",
  "O",
  "ESQ",
  "MS",
  "RC",
  "RI",
]);

export const PosBoundaryInterfaceReviewSchema = z.object({
  uuid: z.string(),
  technicalElementCode: PosBoundaryInterfaceCodeSchema,
  result: PosImpactResultSchema,
  affectedArtifact: z.string(),
  responsibleAnalyst: z.string(),
  reviewStatus: z.enum(["NOT_REVIEWED", "PENDING", "CONFIRMED"]),
  technicalBasis: z.string(),
});

export const PosBoundaryImpactAssessmentSchema = z.object({
  boundaryId: z.string(),
  interfaceReviews: z.array(PosBoundaryInterfaceReviewSchema),
  exposureTreatment: z.enum(["UNRESOLVED", "TIME_BASED", "DEMAND_BASED", "BOTH", "NOT_APPLICABLE"]),
  exposureResult: PosImpactResultSchema,
  exposureBasis: z.string(),
  riskSignificanceCheck: z.enum(["UNRESOLVED", "PRESERVED", "COULD_MASK"]),
  riskSignificanceBasis: z.string(),
  conclusion: PosBoundaryDispositionSchema,
  basis: z.string(),
  reviewer: z.string().optional(),
});

export const PosBaselineReviewSchema = z.object({
  revision: z.string(),
  status: z.enum(["DRAFT", "READY", "BASELINED"]),
  reviewer: z.string(),
  reviewDate: z.string(),
  evolutionTraceable: z.boolean(),
  boundaryTraceable: z.boolean(),
  groupingTraceable: z.boolean(),
  quantificationTraceable: z.boolean(),
  interfacesTraceable: z.boolean(),
  openAssumptions: z.number(),
  changeSummary: z.string(),
});

export const PlantOperatingStateGroupSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  description: z.string().optional(),
  memberPosIds: z.array(z.string()),
  preOperationalAssumptions: z.array(PreOperationalAssumptionSchema).optional(),
});

export const PosScreeningRecordSchema = z.object({
  posId: z.string(),
  retained: z.boolean(),
  justification: z.string(),
});

export const DecayHeatCharacterizationSchema = z.object({
  posId: z.string(),
  decayHeatLevel: ParameterRangeSchema,
  timeAfterShutdownHours: z.number(),
  basis: z.string(),
  isLpsd: z.boolean(),
  implementsSrs: z.array(SRReferenceSchema),
});

export const PosDocumentationSchema = z.object({
  processDescription: z.string(),
  evolutionSelectionAndDefinitions: z.string(),
  posIdentificationProcessAndCriteria: z.string(),
  posCharacteristics: z.string(),
  durationsTimesSinceShutdownFrequencies: z.string(),
  decayHeatPerPos: z.string(),
  praTaskInterfaces: z.string(),
  modelUncertaintySources: z.string(),
  asBuiltLimitations: z.string(),
  implementsSrs: z.array(SRReferenceSchema),
});

export const PosLinkedWorkbooksSchema = z.object({
  DA: z.string().optional(),
});

export const PlantOperatingStatesAnalysisSchema = z.object({
  ...technicalElementSchema(TechnicalElementTypes.PLANT_OPERATING_STATES_ANALYSIS).shape,
  includesNonInternalHazardGroups: z.boolean(),
  linkedWorkbooks: PosLinkedWorkbooksSchema.optional(),
  radioactiveMaterialSources: z.array(RadioactiveSourceSchema).optional(),
  plantEvolutions: z.array(PlantEvolutionSchema).optional(),
  plantOperatingStates: z.array(PlantOperatingStateSchema),
  outageTypes: z.array(PosOutageTypeSchema).optional(),
  restOfYearStateId: z.string().optional(),
  uncertainInputs: z.array(PosUncertainInputSchema).optional(),
  temperatureUnit: PosTemperatureUnitSchema.optional(),
  decayHeatMethod: PosDecayHeatMethodSchema.optional(),
  evidenceRegister: z.array(PosEvidenceRecordSchema).optional(),
  evolutionSearchRecords: z.array(EvolutionSearchRecordSchema).optional(),
  candidateBoundaries: z.array(PosCandidateBoundarySchema).optional(),
  boundaryImpactAssessments: z.array(PosBoundaryImpactAssessmentSchema).optional(),
  baselineReview: PosBaselineReviewSchema.optional(),
  plantOperatingStateGroups: z.array(PlantOperatingStateGroupSchema).optional(),
  screeningRecords: z.array(PosScreeningRecordSchema),
  decayHeatCharacterizations: z.array(DecayHeatCharacterizationSchema),
  hazardGroupReviews: z.array(HazardGroupReviewSchema).optional(),
  plantRepresentationAccuracy: PlantRepresentationAccuracySchema,
  modelUncertainty: BaseModelUncertaintyDocumentationSchema,
  preOperationalAssumptions: z.array(PreOperationalAssumptionSchema).optional(),
  timeVaryingConditions: z.array(TimeVaryingConditionSchema).optional(),
  documentation: PosDocumentationSchema,
  documentEvidences: z.array(PosDocumentEvidenceSchema).optional(),
  configurationControlRecordId: z.string().optional(),
  newlyDevelopedMethodIds: z.array(z.string()).optional(),
  // additional-to-example
  decayHeatOperatingDays: z.number().optional(),
  decayHeatCurve: z
    .object({ points: z.array(z.object({ hours: z.number(), fractionOfPower: z.number() })) })
    .optional(),
  // additional-to-example
  exampleDocuments: z.array(z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(["doc", "sheet", "image"]),
    sizeLabel: z.string(),
    uploadedLabel: z.string(),
    extracted: z.string(),
    linked: z.number(),
    url: z.string().optional(),
    citation: z.string().optional(),
  })).optional(),
});

type Expect<T extends true> = T;
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type _AssertPosMirrorsType = Expect<Equal<z.infer<typeof PlantOperatingStatesAnalysisSchema>, PlantOperatingStatesAnalysis>>;
