import { z } from "zod";
import type { RcDepositionData, RcTransportCategory, RcTransportInputs, RcTransportSettings } from "../../rc/transport";
const finite = z.number().finite(), id = z.number().int().positive();
export const RC_VELOCITY_LIMITS = { minimum: 0, maximum: 10 };
export const RC_GROUP_LIMIT = 999;
export const RcDepositionDataSchema: z.ZodType<RcDepositionData> = z.object({
  velocities: z.array(finite.min(0).max(10)).min(1).max(20),
  groups: z.array(z.object({ id, name: z.string().min(1).max(100), fractions: z.array(finite.min(0).max(1)).min(1).max(20), wet: z.boolean().optional(), dry: z.boolean().optional() })).min(1).max(100),
}).superRefine((d, ctx) => {
  if (new Set(d.groups.map(g => g.id)).size !== d.groups.length) ctx.addIssue({ code: "custom", message: "Deposition group IDs must be unique" });
  if (d.groups.some(g => g.fractions.length !== d.velocities.length || Math.abs(g.fractions.reduce((a, b) => a + b, 0) - 1) > .002))
    ctx.addIssue({ code: "custom", message: "Each group's particle-size fractions must match the bins and sum to one" });
});
export const RcTransportSettingsSchema: z.ZodType<RcTransportSettings> = z.object({
  groupVelocities: z.array(z.object({ groupId: id, name: z.string().min(1).max(100), velocity: finite.min(RC_VELOCITY_LIMITS.minimum).max(RC_VELOCITY_LIMITS.maximum) })).max(RC_GROUP_LIMIT),
  decayMode: z.enum(["parent", "ingrowth"]),
}).refine(settings => new Set(settings.groupVelocities.map(entry => entry.groupId)).size === settings.groupVelocities.length, "Each chemical group has one deposition velocity");
const file = z.object({ documentId: z.string().uuid(), filename: z.string().min(1).max(255), sha256: z.string().regex(/^[a-f0-9]{64}$/), size: id.max(12 * 1024 * 1024), uploadedAt: z.string().datetime() });
export const RcTransportCategorySchema: z.ZodType<RcTransportCategory> = z.object({ categoryId: z.string().min(1).max(255), settings: RcTransportSettingsSchema.optional(), deposition: z.object({ file }).optional() });
export const RcTransportInputsSchema: z.ZodType<RcTransportInputs> = z.object({ revision: id, categories: z.array(RcTransportCategorySchema).max(500) }).superRefine((inputs, ctx) => {
  if (new Set(inputs.categories.map(category => category.categoryId)).size !== inputs.categories.length) ctx.addIssue({ code: "custom", message: "Transport category IDs must be unique" });
});
