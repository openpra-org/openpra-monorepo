import type { RcWeatherData, RcWeatherInputs, RcWeatherMixingHeightMode, RcWeatherModel } from "interfaces-mef-types/rc/weather";
import { RcWeatherModelSchema } from "interfaces-mef-types/zod/rc/weather";

export const weatherSeasonNames = ["Winter", "Spring", "Summer", "Autumn"] as const;
export function weatherSeasonalHeights(w?: RcWeatherInputs): { morningMetres: number[]; afternoonMetres: number[] } | undefined {
  const trailer = w?.data?.seasonalHeightsMetres;
  return trailer ? { morningMetres: trailer.slice(0, 4), afternoonMetres: trailer.slice(4, 8) } : undefined;
}
export function weatherModel(w: RcWeatherInputs | undefined): RcWeatherModel {
  const parsed = RcWeatherModelSchema.safeParse(w?.model);
  return parsed.success ? parsed.data : { mode: "constant" };
}
export function weatherMixingHeightRule(w: RcWeatherInputs | undefined): RcWeatherMixingHeightMode | undefined {
  const mode = w?.data?.mixingHeightMode;
  if (mode === "per_record") return "file";
  if (mode !== "seasonal") return undefined;
  return weatherModel(w).mixingHeight === "seasonal_day_night" ? "seasonal_day_night" : "seasonal_day_only";
}
export function weatherFileData(w: RcWeatherInputs | undefined): RcWeatherData | undefined {
  return w?.weatherFile && w.data && w.data.mixingHeightMode !== "missing" ? w.data : undefined;
}
export const weatherPeriodsPerDay = (data: RcWeatherData): number => 1440 / data.intervalMinutes;
function isFullYear(data: RcWeatherData): boolean {
  const periods = weatherPeriodsPerDay(data);
  return data.dayCount === 365 && data.recordCount === 365 * periods && data.first.day === 1 && data.first.period === 1
    && data.last.day === 365 && data.last.period === periods && data.gaps === 0;
}
function isInRange(data: RcWeatherData, day: number, period: number): boolean {
  const periods = weatherPeriodsPerDay(data), position = (day - 1) * periods + period;
  return period <= periods && position >= (data.first.day - 1) * periods + data.first.period && position <= (data.last.day - 1) * periods + data.last.period;
}
interface WeatherFinding { input: string; text: string; invalid?: true }
function weatherFindings(w: RcWeatherInputs | undefined): WeatherFinding[] {
  const model = weatherModel(w), data = weatherFileData(w), found: WeatherFinding[] = [];
  if (model.mode === "constant") {
    if (model.constant?.windSpeedMetresPerSecond === undefined) found.push({ input: "wind speed", text: "Enter the wind speed." });
    if (model.constant?.stabilityClass === undefined) found.push({ input: "stability class", text: "Choose the stability class." });
    if (model.constant?.mixingHeightMetres === undefined) found.push({ input: "mixing height", text: "Enter the mixing height." });
    return found;
  }
  if (!data) return [{ input: "weather file", text: "Import the weather file." }];
  const periods = weatherPeriodsPerDay(data);
  if (model.mode === "fixed_start") {
    const day = model.fixedStart?.day, period = model.fixedStart?.period;
    if (day === undefined || period === undefined) found.push({ input: "day and period", text: "Enter the day and the period." });
    else if (!isInRange(data, day, period)) found.push({ input: "day and period in the weather file", text: "The weather file holds no record for this day and period.", invalid: true });
  } else {
    const count = model.sampling?.samplesPerDay;
    if (count === undefined) found.push({ input: "records in each day", text: "Enter the records in each day." });
    if (model.sampling?.randomSeed === undefined) found.push({ input: "random seed", text: "Enter the random seed." });
    if (!isFullYear(data)) found.push({ input: "weather file of one complete 365-day year", text: "Random records of each day need one complete 365-day weather year.", invalid: true });
    else if (count !== undefined && count > periods) found.push({ input: `records in each day, at most ${periods}`, text: `Records in each day cannot exceed ${periods} for ${data.intervalMinutes}-minute records.`, invalid: true });
    else if (count !== undefined && periods % count !== 0) found.push({ input: `records in each day that divide ${periods} evenly`, text: `Records in each day must divide ${periods} evenly.`, invalid: true });
  }
  if (weatherMixingHeightRule(w) === "seasonal_day_night" && w?.settings.latitude === undefined) found.push({ input: "latitude", text: "Enter the latitude." });
  return found;
}
export function weatherChecks(w: RcWeatherInputs | undefined): { missing: string[]; invalid: string[] } {
  const found = weatherFindings(w);
  return { missing: found.filter(entry => !entry.invalid).map(entry => entry.text), invalid: found.filter(entry => entry.invalid).map(entry => entry.text) };
}
export const weatherMissingInputs = (w: RcWeatherInputs | undefined): string[] => weatherFindings(w).map(entry => entry.input);
export function weatherIssues(w: RcWeatherInputs | undefined): string[] {
  const checks = weatherChecks(w);
  return [...checks.missing, ...checks.invalid];
}
export function weatherTrialCount(w: RcWeatherInputs | undefined): number {
  if (weatherIssues(w).length) return 0;
  const model = weatherModel(w);
  return model.mode === "stratified" ? (w?.data?.dayCount ?? 0) * (model.sampling?.samplesPerDay ?? 0) : 1;
}
