import type { RcWeatherData, RcWeatherRecord } from "interfaces-mef-types/rc/weather";
import { RcWeatherInputsSchema } from "interfaces-mef-types/zod/rc/weather";
import { rcNumber as parseNumber } from "./source-term-parser";

const rcNumber = (text: string): number => parseNumber(text, "weather value");

const integer = (text: string, field: string): number => {
  if (!/^\s*[+-]?\d+\s*$/.test(text)) throw new Error(`Check the fixed-column ${field} field`);
  return Number(text);
};
const range = (value: number, min: number, max: number, name: string): number => {
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`Check ${name}: expected ${min} to ${max}`);
  return value;
};

/** MACCS 5.2 User Guide, Appendix B.1, Tables B-2 through B-7. No implicit MACCS clamps are applied. */
export function parseRcWeather(raw: string): { data: RcWeatherData; records: RcWeatherRecord[] } {
  const lines = raw.replace(/^\uFEFF/, "").replace(/\r/g, "").split("\n");
  if (lines.length < 3) throw new Error("Choose a MACCS weather file with two header lines and fixed-column records");
  let intervalMinutes = 60, windSectors: number | undefined, perRecord = false;
  const records: RcWeatherRecord[] = [], headers = new Set<string>();
  let seasonalHeightsMetres: number[] | undefined;
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (line.startsWith("/")) {
      const [key, value, extra] = line.trim().split(/\s+/);
      if (records.length || headers.has(key) || extra !== undefined) throw new Error(`Duplicate or misplaced weather header on line ${i + 1}`);
      headers.add(key);
      if (key === "/PERIOD") intervalMinutes = integer(value ?? "", "interval");
      else if (key === "/NUMCOR") windSectors = integer(value ?? "", "sector count");
      else if (key === "/UTCTIM") range(integer(value ?? "", "time offset"), -23, 23, "time offset");
      else if (key === "/MIXHGT" && value === undefined) perRecord = true;
      else throw new Error(`Unrecognized weather header on line ${i + 1}`);
      continue;
    }
    if (![15, 30, 60].includes(intervalMinutes) || windSectors !== undefined && ![16, 32, 48, 64].includes(windSectors)) throw new Error("Check the weather interval and wind-sector count");
    if (seasonalHeightsMetres) throw new Error("Unexpected data after seasonal mixing heights");
    // A seasonal trailer is eight F10.0 fields, not a whitespace-delimited weather row.
    const hasWeatherPrefix = /^\s*\d+\s*$/.test(line.slice(1, 4)) && /^\s*\d+\s*$/.test(line.slice(5, 7)) && !line[0].trim() && !line.slice(4, 5).trim() && !line.slice(7, 8).trim();
    if (!perRecord && records.length && !hasWeatherPrefix && line.length >= 71) {
      if (line.slice(80).trim()) throw new Error("Seasonal mixing heights must use eight 10-column fields");
      seasonalHeightsMetres = Array.from({ length: 8 }, (_, j) => {
        const field = line.padEnd(80).slice(j * 10, (j + 1) * 10).trimStart();
        return range(rcNumber(/[.EeDd]/.test(field) ? field.trim() : field.replace(/ /g, "0")), 1, 100, "seasonal mixing height") * 100;
      });
      continue;
    }
    if (line.slice(0, 1).trim() || line.slice(4, 5).trim() || line.slice(7, 8).trim() || line.length < 17) throw new Error(`Check fixed-column spacing on line ${i + 1}`);
    const day = range(integer(line.slice(1, 4), "day"), 1, 365, "day");
    const period = range(integer(line.slice(5, 7), "period"), 1, 1440 / intervalMinutes, "period");
    range(integer(line.slice(8, 10), "direction"), 1, windSectors ?? 64, "wind sector");
    const windSpeedMetresPerSecond = range(integer(line.slice(10, 13), "speed"), 1, 300, "wind-speed code") / 10;
    const stability = range(integer(line.slice(13, 14), "stability"), 1, 7, "stability code");
    range(integer(line.slice(14, 17), "rain"), -1, 999, "rain code");
    if (!perRecord && line.slice(17).trim()) throw new Error(`Extra weather fields on line ${i + 1}; per-record mixing heights need /MIXHGT`);
    const mixingHeightMetres = perRecord ? range(rcNumber(line.slice(17).trim()), 100, 10000, "mixing height") : undefined;
    records.push({ day, period, windSpeedMetresPerSecond, stabilityClass: "ABCDEFG"[stability - 1] as RcWeatherRecord["stabilityClass"], mixingHeightMetres });
    if (records.length > 35040) throw new Error("Choose at most one 365-day MACCS weather file");
  }
  if (!records.length) throw new Error("The file contains no weather records");
  let previous = -1, gaps = 0;
  for (const row of records) {
    const position = (row.day - 1) * (1440 / intervalMinutes) + row.period;
    if (position <= previous) throw new Error("Weather records must be unique and in time order");
    if (previous >= 0 && position > previous + 1) gaps++;
    previous = position;
  }
  const position = (r: RcWeatherRecord) => ({ day: r.day, period: r.period });
  const data = { recordCount: records.length, dayCount: new Set(records.map(r => r.day)).size, first: position(records[0]), last: position(records[records.length - 1]),
    intervalMinutes, mixingHeightMode: perRecord ? "per_record" : seasonalHeightsMetres ? "seasonal" : "missing", seasonalHeightsMetres, gaps };
  return { data: RcWeatherInputsSchema.parse({ revision: 1, settings: {}, data }).data!, records };
}
