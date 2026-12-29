import { z } from "zod";
import type { RcSiteReceptors, RcSiteSettings } from "../../rc/site-receptors";

const finite = z.number().finite();
export const RC_RECEPTOR_LIMIT = 100;
export const RcSiteSettingsSchema: z.ZodType<RcSiteSettings> = z.object({ receptorHeightMetres: finite.nonnegative().optional(), boundaryDistanceMetres: finite.positive().optional() });
export const RcReceptorDistancesSchema = z.array(finite.positive()).max(RC_RECEPTOR_LIMIT);
const file = z.object({ documentId: z.string().uuid(), filename: z.string().min(1).max(255), sha256: z.string().regex(/^[a-f0-9]{64}$/), size: z.number().int().positive(), uploadedAt: z.string().datetime() });
export const RcSiteReceptorsSchema: z.ZodType<RcSiteReceptors> = z.object({ revision: z.number().int().positive(), settings: RcSiteSettingsSchema,
  distancesMetres: RcReceptorDistancesSchema.optional(), siteFile: file.optional() });
