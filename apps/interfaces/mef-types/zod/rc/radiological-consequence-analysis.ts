import { RcCaseRecordsSchema } from "./case-records";
import { z } from "zod";
import { RcSourceTermSchema } from "./source-term";
import { RcSiteReceptorsSchema } from "./site-receptors";
import { RcWeatherInputsSchema } from "./weather";
import { RcTransportInputsSchema } from "./transport";
import { RcConsequenceMetricsSchema } from "./metrics";
import type { RadiologicalConsequenceAnalysis } from "../../rc/radiological-consequence-analysis";
import { TechnicalElementTypes } from "../../technical-element";
import { technicalElementSchema } from "../technical-element";
import { ParameterDistributionSchema } from "../core/events";
import { ImportanceLevelSchema } from "../core/shared-patterns";
import { BaseModelUncertaintyDocumentationSchema } from "../core/documentation";
import { SRReferenceSchema } from "../core/pra-common";
import { EventSequenceFamilyWorkbookReferenceSchema } from "../modeling/references";

export const RcSubElementSchema = z.enum(["RCRE", "RCPA", "RCME", "RCAD", "RCQ"]);

export const ModelUncertaintyIdentificationSchema = z.object({
  sources: z.array(z.string()),
  assumptions: z.array(z.string()),
  alternatives: z.array(z.string()),
});

export const ReleaseCharacteristicsSchema = z.object({
  numberOfPlumes: z.number().optional(),
  radionuclideGroupFractions: z
    .array(
      z.object({
        group: z.string(),
        fraction: z.number(),
      }),
    )
    .optional(),
  importantRadionuclides: z.array(z.string()).optional(),
  importantRadionuclidesJustification: z.string().optional(),
  releasePhaseTimings: z
    .array(
      z.object({
        startTime: z.number(),
        duration: z.number(),
        timeUnit: z.string().optional(),
      }),
    )
    .optional(),
  warningTime: z.number().optional(),
  warningTimeDescription: z.string().optional(),
  hazardsImpactingProtectiveActions: z.string().optional(),
  releaseEnergy: z.number().optional(),
  releaseEnergyDescription: z.string().optional(),
  releaseHeight: z.number().optional(),
  releaseHeightDescription: z.string().optional(),
  releasedParticleSize: z.number().optional(),
  releasedParticleSizeDescription: z.string().optional(),
  releaseUncertainties: z.string().optional(),
});

export const RcLinkedSourceTermSchema = z.object({
  sourceTermId: z.string(),
  inventoryIds: z.array(z.string()),
  revision: z.number().optional(),
  fingerprint: z.number().optional(),
});

export const ReleaseCategoryInputsSchema = z.object({
  releaseCategory: z.string(),
  sourceTerm: RcSourceTermSchema.optional(),
  linkedSourceTerm: RcLinkedSourceTermSchema.optional(),
  sourceTermDefinitionRef: z.string().optional(),
  eventSequenceFamilyReferences: z.array(EventSequenceFamilyWorkbookReferenceSchema).optional(),
  releaseCharacteristics: ReleaseCharacteristicsSchema,
});

export const RcLinkedWorkbooksSchema = z.object({
  ES: z.string().optional(),
  MS: z.string().optional(),
});

export const RcScopeSchema = z.object({
  metrics: RcConsequenceMetricsSchema.optional(),
  protectiveActionsModellingDegree: z.string(),
  meteorologyModellingDegree: z.string(),
  atmosphericDispersionModellingDegree: z.string(),
  implementsSrs: z.array(SRReferenceSchema),
});

export const ReleaseCategoryToConsequenceAnalysisSchema = z.object({
  releaseCategoryInputs: z.array(ReleaseCategoryInputsSchema),
  releaseCategoryAndSourceTermReviewed: z.boolean(),
  reviewBasis: z.string().optional(),
  implementsSrs: z.array(SRReferenceSchema),
});

export const ProtectiveActionAnalysisSchema = z.object({
  siteAndReceptors: RcSiteReceptorsSchema.optional(),
  modelUncertainty: ModelUncertaintyIdentificationSchema,
  implementsSrs: z.array(SRReferenceSchema),
});

export const MeteorologicalDataAnalysisSchema = z.object({
  weatherInputs: RcWeatherInputsSchema.optional(),
  modelUncertainty: ModelUncertaintyIdentificationSchema,
  implementsSrs: z.array(SRReferenceSchema),
});

export const AtmosphericDispersionAnalysisSchema = z.object({
  transportInputs: RcTransportInputsSchema.optional(),
  modelUncertainty: ModelUncertaintyIdentificationSchema,
  implementsSrs: z.array(SRReferenceSchema),
});

export const ConsequenceQuantificationAnalysisSchema = z.object({
  caseRecords: RcCaseRecordsSchema.optional(),
  consequenceCodesUsed: z.array(
    z.object({
      code: z.string(),
      benchmarkBasis: z.string().optional(),
    }),
  ),
  modelAndCodeLimitations: z.array(
    z.object({
      code: z.string().optional(),
      feature: z.string(),
      limitation: z.string(),
      justification: z.string().optional(),
    }),
  ),
  eventSequenceConsequences: z.array(
    z.object({
      uuid: z.string().optional(),
      eventSequenceFamily: z.string(),
      eventSequenceFamilyReference: EventSequenceFamilyWorkbookReferenceSchema.optional(),
      releaseCategoryReference: z.string().optional(),
      sourceTermReference: z.string().optional(),
      consequenceResults: z.array(
        z.object({
          metric: z.string(),
          meanValue: z.number(),
          unit: z.string().optional(),
          uncertaintyDistribution: ParameterDistributionSchema.optional(),
          uncertaintyDescription: z.string().optional(),
        }),
      ),
      riskSignificance: ImportanceLevelSchema.optional(),
      origin: z.enum(["CATEGORY_RESULT", "OVERRIDE"]).optional(),
      overrideReason: z.string().optional(),
    }),
  ),
  implementsSrs: z.array(SRReferenceSchema),
});

export const RcDocumentationSchema = z.object({
  processDescription: z.string(),
  inputsDescription: z.string(),
  appliedMethods: z.string(),
  resultsSummary: z.string(),
  rcreProcess: z.string(),
  rcpaProcess: z.string(),
  rcpaModelUncertaintySources: z.string(),
  rcpaBoundingSiteDocumentation: z.string().optional(),
  rcmeProcess: z.string(),
  rcmeModelUncertaintySources: z.string(),
  rcmeBoundingSiteDocumentation: z.string().optional(),
  rcadProcess: z.string(),
  rcadModelUncertaintySources: z.string(),
  rcadBoundingSiteDocumentation: z.string().optional(),
  rcqProcess: z.string(),
  rcqModelUncertaintySources: z.string(),
  rcqLimitations: z.string(),
  praTaskInterfaces: z.string(),
  implementsSrs: z.array(SRReferenceSchema),
});

export const RadiologicalConsequenceAnalysisSchema = z.object({
  ...technicalElementSchema(TechnicalElementTypes.CONSEQUENCE_ANALYSIS).shape,
  praScope: z.string(),
  linkedWorkbooks: RcLinkedWorkbooksSchema.optional(),
  scope: RcScopeSchema,
  releaseCategoryToConsequence: ReleaseCategoryToConsequenceAnalysisSchema,
  protectiveActionParameters: ProtectiveActionAnalysisSchema,
  meteorologicalData: MeteorologicalDataAnalysisSchema,
  atmosphericTransportAndDispersion: AtmosphericDispersionAnalysisSchema,
  consequenceQuantification: ConsequenceQuantificationAnalysisSchema,
  modelUncertainty: BaseModelUncertaintyDocumentationSchema,
  documentation: RcDocumentationSchema,
  configurationControlRecordId: z.string().optional(),
  exampleDocuments: z.array(z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(["doc", "sheet", "image"]),
    sizeLabel: z.string(),
    uploadedLabel: z.string(),
    extracted: z.string(),
    linked: z.number(),
    url: z.string().optional(),
  })).optional(),
  newlyDevelopedMethodIds: z.array(z.string()).optional(),
});

type Expect<T extends true> = T;
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type _AssertRcMirrorsType = Expect<Equal<z.infer<typeof RadiologicalConsequenceAnalysisSchema>, RadiologicalConsequenceAnalysis>>;
