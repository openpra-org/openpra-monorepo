import type { RcSourceTerm } from "./source-term";

export interface RcWeatherRecord {
  day: number;
  period: number;
  windSpeedMetresPerSecond: number;
  stabilityClass: "A" | "B" | "C" | "D" | "E" | "F" | "G";
  mixingHeightMetres?: number;
}
export interface RcWeatherData {
  recordCount: number;
  dayCount: number;
  first: { day: number; period: number };
  last: { day: number; period: number };
  intervalMinutes: 15 | 30 | 60;
  mixingHeightMode: "per_record" | "seasonal" | "missing";
  seasonalHeightsMetres?: number[];
  gaps: number;
}
export interface RcWeatherSettings {
  latitude?: number;
}
export type RcWeatherTreatmentMode = "constant" | "fixed_start" | "stratified";
export type RcWeatherMixingHeightMode = "file" | "seasonal_day_only" | "seasonal_day_night";
export interface RcWeatherPosition { day?: number; period?: number }
export interface RcWeatherSampling {
  randomSeed?: number;
  samplesPerDay?: number;
}
export interface RcConstantWeather {
  windSpeedMetresPerSecond?: number;
  stabilityClass?: Exclude<RcWeatherRecord["stabilityClass"], "G">;
  mixingHeightMetres?: number;
}
export interface RcWeatherModel {
  mode: RcWeatherTreatmentMode;
  mixingHeight?: RcWeatherMixingHeightMode;
  fixedStart?: RcWeatherPosition;
  sampling?: RcWeatherSampling;
  constant?: RcConstantWeather;
}
export interface RcWeatherTrial {
  id: string;
  day?: number;
  period?: number;
  windSpeedMetresPerSecond: number;
  stabilityClass: RcWeatherRecord["stabilityClass"];
  mixingHeightMetres: number;
}
export interface RcWeatherInputs {
  revision: number;
  settings: RcWeatherSettings;
  model?: RcWeatherModel;
  data?: RcWeatherData;
  weatherFile?: NonNullable<RcSourceTerm["originalFile"]>;
}
export interface RcWeatherTrialPage { revision: number; total: number; offset: number; trials: RcWeatherTrial[] }
