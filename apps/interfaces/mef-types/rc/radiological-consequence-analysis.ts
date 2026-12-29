import type { RcCaseRecords } from "./case-records";
import { TechnicalElement, TechnicalElementTypes } from "../technical-element";
import type { RcSourceTerm } from "./source-term";
import type { RcSiteReceptors } from "./site-receptors";
import type { RcWeatherInputs } from "./weather";
import type { RcTransportInputs } from "./transport";
import type { RcConsequenceMetric } from "./metrics";
import { ParameterDistribution } from "../core/events";
import { ImportanceLevel } from "../core/shared-patterns";
import { BaseModelUncertaintyDocumentation } from "../core/documentation";
import { HlrId, PlantStage, SRReference } from "../core/pra-common";
import type { EventSequenceFamilyWorkbookReference } from "../modeling/references";

export type ReleaseCategoryReference = string;
export type SourceTermDefinitionReference = string;
export type EventSequenceFamilyReference = string;

export type RcSubElement = "RCRE" | "RCPA" | "RCME" | "RCAD" | "RCQ";

export interface ModelUncertaintyIdentification {
  sources: string[];
  assumptions: string[];
  alternatives: string[];
}

export interface ReleaseCharacteristics {
  numberOfPlumes?: number;
  radionuclideGroupFractions?: {
    group: string;
    fraction: number;
  }[];
  importantRadionuclides?: string[];
  importantRadionuclidesJustification?: string;
  releasePhaseTimings?: {
    startTime: number;
    duration: number;
    timeUnit?: string;
  }[];
  warningTime?: number;
  warningTimeDescription?: string;
  hazardsImpactingProtectiveActions?: string;
  releaseEnergy?: number;
  releaseEnergyDescription?: string;
  releaseHeight?: number;
  releaseHeightDescription?: string;
  releasedParticleSize?: number;
  releasedParticleSizeDescription?: string;
  releaseUncertainties?: string;
}

export interface RcLinkedSourceTerm {
  sourceTermId: string;
  inventoryIds: string[];
  revision?: number;
  fingerprint?: number;
}

export interface ReleaseCategoryInputs {
  releaseCategory: ReleaseCategoryReference;
  sourceTerm?: RcSourceTerm;
  linkedSourceTerm?: RcLinkedSourceTerm;
  sourceTermDefinitionRef?: SourceTermDefinitionReference;
  eventSequenceFamilyReferences?: EventSequenceFamilyWorkbookReference[];
  releaseCharacteristics: ReleaseCharacteristics;
}

export interface RcSourceTermImport {
  category: ReleaseCategoryInputs;
  transportInputs?: RcTransportInputs;
}

export interface RcLinkedWorkbooks {
  ES?: string;
  MS?: string;
}

export type RcFamilyConsequenceOrigin = "CATEGORY_RESULT" | "OVERRIDE";

export interface RcScope {
  metrics?: RcConsequenceMetric[];
  protectiveActionsModellingDegree: string;
  meteorologyModellingDegree: string;
  atmosphericDispersionModellingDegree: string;
  implementsSrs: SRReference[];
}

export type RcEvaluationSubElement = Exclude<RcSubElement, "RCRE">;

export interface ReleaseCategoryToConsequenceAnalysis {
  releaseCategoryInputs: ReleaseCategoryInputs[];
  releaseCategoryAndSourceTermReviewed: boolean;
  reviewBasis?: string;
  implementsSrs: SRReference[];
}

export interface ProtectiveActionAnalysis {
  siteAndReceptors?: RcSiteReceptors;
  modelUncertainty: ModelUncertaintyIdentification;
  implementsSrs: SRReference[];
}

export interface MeteorologicalDataAnalysis {
  weatherInputs?: RcWeatherInputs;
  modelUncertainty: ModelUncertaintyIdentification;
  implementsSrs: SRReference[];
}

export interface AtmosphericDispersionAnalysis {
  transportInputs?: RcTransportInputs;
  modelUncertainty: ModelUncertaintyIdentification;
  implementsSrs: SRReference[];
}

export interface ConsequenceQuantificationAnalysis {
  caseRecords?: RcCaseRecords;
  consequenceCodesUsed: {
    code: string;
    benchmarkBasis?: string;
  }[];
  modelAndCodeLimitations: {
    code?: string;
    feature: string;
    limitation: string;
    justification?: string;
  }[];
  eventSequenceConsequences: {
    uuid?: string;
    eventSequenceFamily: EventSequenceFamilyReference;
    eventSequenceFamilyReference?: EventSequenceFamilyWorkbookReference;
    releaseCategoryReference?: ReleaseCategoryReference;
    sourceTermReference?: SourceTermDefinitionReference;
    consequenceResults: {
      metric: string;
      meanValue: number;
      unit?: string;
      uncertaintyDistribution?: ParameterDistribution;
      uncertaintyDescription?: string;
    }[];
    riskSignificance?: ImportanceLevel;
    origin?: RcFamilyConsequenceOrigin;
    overrideReason?: string;
  }[];
  implementsSrs: SRReference[];
}

export interface ExampleDocumentRef {
  id: string;
  name: string;
  kind: "doc" | "sheet" | "image";
  sizeLabel: string;
  uploadedLabel: string;
  extracted: string;
  linked: number;
  url?: string;
}

export interface RcDocumentation {
  processDescription: string;
  inputsDescription: string;
  appliedMethods: string;
  resultsSummary: string;
  rcreProcess: string;
  rcpaProcess: string;
  rcpaModelUncertaintySources: string;
  rcpaBoundingSiteDocumentation?: string;
  rcmeProcess: string;
  rcmeModelUncertaintySources: string;
  rcmeBoundingSiteDocumentation?: string;
  rcadProcess: string;
  rcadModelUncertaintySources: string;
  rcadBoundingSiteDocumentation?: string;
  rcqProcess: string;
  rcqModelUncertaintySources: string;
  rcqLimitations: string;
  praTaskInterfaces: string;
  implementsSrs: SRReference[];
}

export interface RadiologicalConsequenceAnalysis
  extends TechnicalElement<TechnicalElementTypes.CONSEQUENCE_ANALYSIS> {
  praScope: string;
  linkedWorkbooks?: RcLinkedWorkbooks;

  scope: RcScope;

  releaseCategoryToConsequence: ReleaseCategoryToConsequenceAnalysis;
  protectiveActionParameters: ProtectiveActionAnalysis;
  meteorologicalData: MeteorologicalDataAnalysis;
  atmosphericTransportAndDispersion: AtmosphericDispersionAnalysis;
  consequenceQuantification: ConsequenceQuantificationAnalysis;

  modelUncertainty: BaseModelUncertaintyDocumentation;

  documentation: RcDocumentation;

  configurationControlRecordId?: string;
  exampleDocuments?: ExampleDocumentRef[];
  newlyDevelopedMethodIds?: string[];
}

export const RC_SR_CATALOG: Record<string, { hlr: HlrId; stages: PlantStage[]; subElement: RcSubElement }> = {
  "RCRE-A1": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCRE" },
  "RCRE-A2": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCRE" },
  "RCRE-A3": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCRE" },
  "RCRE-B1": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCRE" },
  "RCRE-B2": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCRE" },
  "RCRE-C1": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCRE" },
  "RCPA-A1": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A2": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A3": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A4": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A5": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A6": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A7": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A8": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A9": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A10": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A11": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A12": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A13": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-A14": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-B1": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-B2": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-B3": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-B4": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-B5": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-B6": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-B7": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-B8": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-C1": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-C2": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCPA-C3": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCPA" },
  "RCME-A1": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A2": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A3": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A4": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A5": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A6": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A7": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A8": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A9": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A10": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-A11": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-B1": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-B2": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCME-B3": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCME" },
  "RCAD-A1": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-A2": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-A3": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-A4": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-A5": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-A6": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-A7": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-A8": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-B1": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-B2": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-C1": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-C2": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-C3": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-C4": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-C5": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-C6": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-D1": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-D2": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-D3": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-D4": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-E1": { hlr: "E", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-E2": { hlr: "E", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-E3": { hlr: "E", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-E4": { hlr: "E", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-E5": { hlr: "E", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-E6": { hlr: "E", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-E7": { hlr: "E", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-F1": { hlr: "F", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-F2": { hlr: "F", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCAD-F3": { hlr: "F", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCAD" },
  "RCQ-A1": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-A2": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-A3": { hlr: "A", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-B1": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-B2": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-B3": { hlr: "B", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-C1": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-C2": { hlr: "C", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-D1": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-D2": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
  "RCQ-D3": { hlr: "D", stages: ["OPERATIONAL", "PRE_OPERATIONAL"], subElement: "RCQ" },
};
