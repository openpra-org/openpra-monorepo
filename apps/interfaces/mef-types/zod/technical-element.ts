import { z } from "zod";
import { TechnicalElementTypes } from "../technical-element";
import type { PlantIdentity, TechnicalElementMetadata } from "../technical-element";
import { NamedSchema, UniqueSchema } from "./core/meta";
import { BaseAssumptionSchema } from "./core/documentation";
import { VersionInfoSchema } from "./core/version";
import {
  CapabilityCategorySchema,
  CommentCollectionSchema,
  PlantStageSchema,
  ReviewerReferenceSchema,
  SRConformanceSchema,
  WorkflowHistoryEntrySchema,
  WorkflowStateSchema,
} from "./core/pra-common";

export const TechnicalElementTypesSchema = z.enum(TechnicalElementTypes);

function textAfter(text: string, mark: string): string {
  const at = text.lastIndexOf(mark);
  return at < 0 ? text : text.slice(at + mark.length);
}

function megawattsInText(text: string): number {
  const amount = textAfter(textAfter(text.toLowerCase().split(",").join(""), "×"), " x ").trim();
  const scale = amount.includes("gw") ? 1000 : amount.includes("kw") ? 0.001 : 1;
  return Number.parseFloat(amount) * scale;
}

export function thermalPowerMegawatts(value: number | string): number | undefined {
  const megawatts = typeof value === "number" ? value : megawattsInText(value);
  return Number.isFinite(megawatts) && megawatts > 0 ? megawatts : undefined;
}

// Additional
export const PlantIdentitySchema = z.object({
  name: z.string(),
  vendor: z.string(),
  reactorType: z.string(),
  thermalPower: z.union([z.number(), z.string()]).transform(thermalPowerMegawatts).optional(),
  primaryCoolant: z.string(),
  intermediateCoolant: z.string().optional(),
  powerConversionFluid: z.string().optional(),
  siteName: z.string().optional(),
  numberOfModules: z.number().optional(),
});

export const TechnicalElementMetadataSchema = z.object({
  versionInfo: VersionInfoSchema,
  analysisDate: z.string(),
  analysts: z.array(z.string()),
  reviewers: z.array(ReviewerReferenceSchema),
  scope: z.string(),
  limitations: z.array(z.string()),
  lastModifiedDate: z.string(),
  lastModifiedBy: z.string(),
  // Additional
  plantIdentity: PlantIdentitySchema.optional(),
});

export function technicalElementSchema<T extends TechnicalElementTypes>(type: T) {
  return z.object({
    ...UniqueSchema.shape,
    ...NamedSchema.shape,
    type: z.literal(type),
    version: z.string(),
    created: z.string(),
    modified: z.string(),
    owner: z.string().optional(),
    tags: z.array(z.string()).optional(),
    commonAssumptions: z.array(BaseAssumptionSchema).optional(),
    references: z
      .array(
        z.object({
          technicalElementId: z.string(),
          technicalElementType: TechnicalElementTypesSchema,
          description: z.string(),
        }),
      )
      .optional(),
    workflowState: WorkflowStateSchema,
    workflowHistory: z.array(WorkflowHistoryEntrySchema),
    capabilityCategory: CapabilityCategorySchema.optional(),
    plantStage: PlantStageSchema,
    metadata: TechnicalElementMetadataSchema,
    conformanceMatrix: z.array(SRConformanceSchema),
    internalReviewComments: CommentCollectionSchema,
    activePeerReviewIds: z.array(z.string()),
    activeAuditIds: z.array(z.string()),
  });
}

type Expect<T extends true> = T;
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type _AssertTechnicalElementMetadata = Expect<Equal<z.infer<typeof TechnicalElementMetadataSchema>, TechnicalElementMetadata>>;
// Additional
type _AssertPlantIdentity = Expect<Equal<z.infer<typeof PlantIdentitySchema>, PlantIdentity>>;
