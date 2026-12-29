import type { RcWeatherData, RcWeatherInputs, RcWeatherMixingHeightMode, RcWeatherModel, RcWeatherRecord, RcWeatherTrial } from "interfaces-mef-types/rc/weather";
import { weatherIssues, weatherMixingHeightRule, weatherModel, weatherSeasonalHeights } from "./weather";

export const weatherTreatmentNames: Record<RcWeatherModel["mode"], string> = {
  constant: "Constant weather",
  fixed_start: "One record of the weather file",
  stratified: "Random records of each day",
};
export const weatherSeasonalRuleNames: Record<Exclude<RcWeatherMixingHeightMode, "file">, string> = {
  seasonal_day_only: "Seasonal afternoon value",
  seasonal_day_night: "Seasonal morning and afternoon values",
};

export function defaultWeatherModel(data: RcWeatherData): RcWeatherModel {
  return {
    mode: "fixed_start",
    mixingHeight: data.mixingHeightMode === "per_record" ? "file" : "seasonal_day_only",
    fixedStart: { ...data.first },
  };
}

function random(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let next = value;
    next = Math.imul(next ^ next >>> 15, next | 1);
    next ^= next + Math.imul(next ^ next >>> 7, next | 61);
    return ((next ^ next >>> 14) >>> 0) / 4294967296;
  };
}

function season(day: number): number { return day >= 80 && day <= 171 ? 1 : day >= 172 && day <= 263 ? 2 : day >= 264 && day <= 355 ? 3 : 0; }
function daylight(day: number, period: number, intervalMinutes: number, latitude: number): boolean {
  const radians = Math.PI / 180, declination = 23.44 * Math.sin(2 * Math.PI * (284 + day) / 365) * radians;
  const cosine = Math.max(-1, Math.min(1, -Math.tan(latitude * radians) * Math.tan(declination)));
  const halfDayHours = Math.acos(cosine) / radians / 15, hour = (period - .5) * intervalMinutes / 60;
  return hour >= 12 - halfDayHours && hour < 12 + halfDayHours;
}
function mixingHeightReader(weather: RcWeatherInputs, data: RcWeatherData): (record: RcWeatherRecord) => number {
  const rule = weatherMixingHeightRule(weather), seasonal = weatherSeasonalHeights(weather), latitude = weather.settings.latitude;
  return (record) => {
    if (rule === "file") {
      if (record.mixingHeightMetres === undefined) throw new Error("The selected weather record has no mixing height.");
      return record.mixingHeightMetres;
    }
    if (rule === undefined || !seasonal) throw new Error("The weather file holds no mixing heights.");
    const index = season(record.day);
    if (rule === "seasonal_day_only") return seasonal.afternoonMetres[index];
    if (latitude === undefined) throw new Error("Enter the latitude.");
    return (daylight(record.day, record.period, data.intervalMinutes, latitude) ? seasonal.afternoonMetres : seasonal.morningMetres)[index];
  };
}

export function generateWeatherTrials(weather: RcWeatherInputs, records: RcWeatherRecord[]): RcWeatherTrial[] {
  const issues = weatherIssues(weather), model = weatherModel(weather), data = weather.data;
  if (issues.length) throw new Error(issues[0]);
  if (model.mode === "constant") {
    const constant = model.constant;
    if (constant?.windSpeedMetresPerSecond === undefined || constant.stabilityClass === undefined || constant.mixingHeightMetres === undefined) throw new Error("Enter the constant weather values.");
    return [{ id: "1", windSpeedMetresPerSecond: constant.windSpeedMetresPerSecond, stabilityClass: constant.stabilityClass, mixingHeightMetres: constant.mixingHeightMetres }];
  }
  if (!data || !records.length) throw new Error("Import the weather file.");
  const mixingHeight = mixingHeightReader(weather, data);
  const trial = (record: RcWeatherRecord, index: number): RcWeatherTrial => ({ id: String(index + 1), day: record.day, period: record.period,
    windSpeedMetresPerSecond: record.windSpeedMetresPerSecond, stabilityClass: record.stabilityClass, mixingHeightMetres: mixingHeight(record) });
  if (model.mode === "fixed_start") {
    const day = model.fixedStart?.day, period = model.fixedStart?.period;
    const record = records.find(item => item.day === day && item.period === period);
    if (!record) throw new Error("The weather file holds no record for this day and period.");
    return [trial(record, 0)];
  }
  const count = model.sampling?.samplesPerDay, seed = model.sampling?.randomSeed, days = new Map<number, number[]>();
  if (count === undefined || seed === undefined) throw new Error("Enter the records in each day and the random seed.");
  records.forEach((record, index) => days.set(record.day, [...(days.get(record.day) ?? []), index]));
  const selected: number[] = [];
  for (const [day, indices] of days) {
    const next = random(seed ^ day), samples = Math.min(count, indices.length);
    for (let sample = 0; sample < samples; sample++) {
      const from = Math.floor(sample * indices.length / samples), to = Math.floor((sample + 1) * indices.length / samples);
      selected.push(indices[from + Math.floor(next() * Math.max(1, to - from))]);
    }
  }
  return selected.map((index, position) => trial(records[index], position));
}
