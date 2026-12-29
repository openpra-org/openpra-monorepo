import { z } from "zod";
import type { RcWeatherInputs, RcWeatherModel, RcWeatherSettings } from "../../rc/weather";

interface Limits { minimum: number; maximum: number }
const finite = z.number().finite(), integer = finite.int();
const interval = z.union([z.literal(15), z.literal(30), z.literal(60)]);
export const RC_WEATHER_LIMITS = {
  latitude: { minimum: -90, maximum: 90 },
  day: { minimum: 1, maximum: 365 },
  period: { minimum: 1, maximum: 96 },
  randomSeed: { minimum: 0, maximum: 255 },
  samplesPerDay: { minimum: 1, maximum: 96 },
  windSpeedMetresPerSecond: { minimum: .5, maximum: 30 },
  mixingHeightMetres: { minimum: 100, maximum: 10000 },
} as const;
const ranged = (limits: Limits, message: string) => z.number({ error: message }).min(limits.minimum, message).max(limits.maximum, message);
const whole = (limits: Limits, message: string) => ranged(limits, message).int(message);
export const RcWeatherSettingsSchema: z.ZodType<RcWeatherSettings> = z.object({ latitude: ranged(RC_WEATHER_LIMITS.latitude, "Enter a latitude from -90 to 90.").optional() });
const position = z.object({ day: integer.min(1).max(365), period: integer.min(1).max(96) });
export const RcWeatherModelSchema: z.ZodType<RcWeatherModel> = z.object({
  mode: z.enum(["constant", "fixed_start", "stratified"], { error: "Choose the trial selection." }),
  mixingHeight: z.enum(["file", "seasonal_day_only", "seasonal_day_night"], { error: "Choose the mixing height." }).optional(),
  fixedStart: z.object({ day: whole(RC_WEATHER_LIMITS.day, "Enter a day from 1 to 365.").optional(), period: whole(RC_WEATHER_LIMITS.period, "Enter a period from 1 to 96.").optional() }).optional(),
  sampling: z.object({ randomSeed: whole(RC_WEATHER_LIMITS.randomSeed, "Enter a random seed from 0 to 255.").optional(),
    samplesPerDay: whole(RC_WEATHER_LIMITS.samplesPerDay, "Enter the records in each day from 1 to 96.").optional() }).optional(),
  constant: z.object({ windSpeedMetresPerSecond: ranged(RC_WEATHER_LIMITS.windSpeedMetresPerSecond, "Enter a wind speed from 0.5 to 30 m/s.").optional(),
    stabilityClass: z.enum(["A", "B", "C", "D", "E", "F"], { error: "Choose a stability class from A to F." }).optional(),
    mixingHeightMetres: ranged(RC_WEATHER_LIMITS.mixingHeightMetres, "Enter a mixing height from 100 to 10000 m.").optional() }).optional(),
});
const file = z.object({ documentId: z.string().uuid(), filename: z.string().min(1).max(255), sha256: z.string().regex(/^[a-f0-9]{64}$/), size: integer.positive().max(8 * 1024 * 1024), uploadedAt: z.string().datetime() });
export const RcWeatherInputsSchema: z.ZodType<RcWeatherInputs> = z.object({
  revision: integer.positive(), settings: RcWeatherSettingsSchema.catch({}),
  model: RcWeatherModelSchema.optional().catch(undefined),
  data: z.object({ recordCount: integer.positive().max(35040), dayCount: integer.positive().max(365), first: position, last: position,
    intervalMinutes: interval, mixingHeightMode: z.enum(["per_record", "seasonal", "missing"]), seasonalHeightsMetres: z.array(finite.min(100).max(10000)).length(8).optional(),
    gaps: integer.nonnegative() }).optional(),
  weatherFile: file.optional(),
});
