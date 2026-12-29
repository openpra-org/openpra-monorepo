import { readFileSync } from "fs";
import { resolve } from "path";
import type { RcWeatherData, RcWeatherInputs, RcWeatherModel } from "interfaces-mef-types/rc/weather";
import { RcWeatherInputsSchema } from "interfaces-mef-types/zod/rc/weather";
import { parseRcWeather } from "../weather-parser";
import { weatherChecks, weatherFileData, weatherIssues, weatherMixingHeightRule, weatherModel, weatherSeasonalHeights, weatherTrialCount } from "../weather";

const fixture = (name: string) => readFileSync(resolve(__dirname, "fixtures", name), "utf8");
const weather = fixture("MacMetGen-Noah-published-day.MET");
const file = { documentId: "00000000-0000-4000-8000-000000000003", filename: "weather.MET", sha256: "c".repeat(64), size: 834, uploadedAt: "2026-01-01T00:00:00.000Z" };
const year: RcWeatherData = { recordCount: 8760, dayCount: 365, first: { day: 1, period: 1 }, last: { day: 365, period: 24 }, intervalMinutes: 60, mixingHeightMode: "per_record", gaps: 0 };
const inputs = (model: RcWeatherModel, data?: RcWeatherData, latitude?: number): RcWeatherInputs => ({ revision: 1, settings: { latitude }, model, data, weatherFile: data ? file : undefined });

describe("Step 03 weather file", () => {
  it("decodes the published fixed columns without splitting the joined speed/stability fields", () => {
    const { data, records } = parseRcWeather(weather);
    expect(data).toEqual({ recordCount: 24, dayCount: 1, intervalMinutes: 60, mixingHeightMode: "per_record", first: { day: 1, period: 1 }, last: { day: 1, period: 24 }, gaps: 0 });
    expect(records[0]).toEqual({ day: 1, period: 1, windSpeedMetresPerSecond: 2.2, stabilityClass: "E", mixingHeightMetres: 140 });
    expect(records[23]).toEqual({ day: 1, period: 24, windSpeedMetresPerSecond: 3.7, stabilityClass: "D", mixingHeightMetres: 843 });
  });
  it("reads a seasonal trailer in 100-metre units and keeps low wind and class G records", () => {
    const lines = weather.split("\n");
    const line = lines[5].slice(0, 10) + "  1" + "7" + " -1";
    const seasonal = ["12.", "1.2E1", "10", "11", "12", "13", "14", "15"].map(s => s.padStart(10)).join("");
    const { data, records } = parseRcWeather([lines[0], lines[1], "/NUMCOR 64", line.padEnd(80), seasonal].join("\n"));
    expect(data).toMatchObject({ intervalMinutes: 60, mixingHeightMode: "seasonal", seasonalHeightsMetres: [1200, 1200, 1000, 1100, 1200, 1300, 1400, 1500] });
    expect(records[0]).toEqual({ day: 1, period: 1, windSpeedMetresPerSecond: .1, stabilityClass: "G" });
    expect(parseRcWeather([lines[0], lines[1], line].join("\n")).data.mixingHeightMode).toBe("missing");
  });
  it("rejects malformed, duplicate and misencoded records and counts gaps", () => {
    const lines = weather.trimEnd().split("\n");
    expect(() => parseRcWeather([...lines, lines[5]].join("\n"))).toThrow(/unique/);
    expect(() => parseRcWeather(weather.replace("/PERIOD 60", "/PERIOD 60\n/PERIOD 30"))).toThrow(/Duplicate/);
    expect(() => parseRcWeather(weather.replace("/PERIOD 60", "/PERIOD 60\n/NUMCOR 16"))).toThrow(/sector/);
    expect(() => parseRcWeather(weather.replace("/PERIOD 60", "/PERIOD 20"))).toThrow();
    expect(() => parseRcWeather(weather.replace("140.", "99."))).toThrow(/mixing height/);
    expect(parseRcWeather(lines.filter((_, i) => i !== 6).join("\n")).data).toMatchObject({ gaps: 1, recordCount: 23 });
    expect(parseRcWeather(weather.replace("/PERIOD 60", "/PERIOD 15")).data.intervalMinutes).toBe(15);
  });
});

describe("Step 03 weather checks", () => {
  it("asks for the three constant weather values and then counts one trial", () => {
    expect(weatherChecks(undefined)).toEqual({ missing: ["Enter the wind speed.", "Choose the stability class.", "Enter the mixing height."], invalid: [] });
    expect(weatherTrialCount(undefined)).toBe(0);
    expect(weatherIssues(inputs({ mode: "constant", constant: { windSpeedMetresPerSecond: 2.2 } }))).toEqual(["Choose the stability class.", "Enter the mixing height."]);
    const complete = inputs({ mode: "constant", constant: { windSpeedMetresPerSecond: 2.2, stabilityClass: "E", mixingHeightMetres: 140 } });
    expect(weatherIssues(complete)).toEqual([]);
    expect(weatherTrialCount(complete)).toBe(1);
  });
  it("needs a weather file with mixing heights for the two file options", () => {
    const day = parseRcWeather(weather).data, bare: RcWeatherData = { ...day, mixingHeightMode: "missing" };
    expect(weatherIssues(inputs({ mode: "fixed_start" }))).toEqual(["Import the weather file."]);
    expect(weatherIssues(inputs({ mode: "stratified" }))).toEqual(["Import the weather file."]);
    expect(weatherFileData(inputs({ mode: "fixed_start" }, day))).toEqual(day);
    expect(weatherFileData(inputs({ mode: "fixed_start" }, bare))).toBeUndefined();
    expect(weatherIssues(inputs({ mode: "fixed_start", fixedStart: { day: 1, period: 1 } }, bare))).toEqual(["Import the weather file."]);
  });
  it("accepts one record only inside the weather file", () => {
    const day = parseRcWeather(weather).data;
    expect(weatherChecks(inputs({ mode: "fixed_start", fixedStart: { day: 1 } }, day))).toEqual({ missing: ["Enter the day and the period."], invalid: [] });
    expect(weatherChecks(inputs({ mode: "fixed_start", fixedStart: { day: 2, period: 1 } }, day))).toEqual({ missing: [], invalid: ["The weather file holds no record for this day and period."] });
    expect(weatherChecks(inputs({ mode: "fixed_start", fixedStart: { day: 1, period: 25 } }, day)).invalid).toEqual(["The weather file holds no record for this day and period."]);
    const record = inputs({ mode: "fixed_start", fixedStart: { day: 1, period: 24 } }, day);
    expect(weatherIssues(record)).toEqual([]);
    expect(weatherTrialCount(record)).toBe(1);
  });
  it("accepts random records only for one complete year and an even division of the day", () => {
    const day = parseRcWeather(weather).data, random = (samplesPerDay?: number, randomSeed?: number, data = year): RcWeatherInputs => inputs({ mode: "stratified", sampling: { randomSeed, samplesPerDay } }, data);
    expect(weatherChecks(inputs({ mode: "stratified" }, day))).toEqual({ missing: ["Enter the records in each day.", "Enter the random seed."], invalid: ["Random records of each day need one complete 365-day weather year."] });
    expect(weatherChecks(random(5, 1)).invalid).toEqual(["Records in each day must divide 24 evenly."]);
    expect(weatherChecks(random(25, 1)).invalid).toEqual(["Records in each day cannot exceed 24 for 60-minute records."]);
    expect(weatherChecks(random(48, 1, { ...year, recordCount: 35040, last: { day: 365, period: 96 }, intervalMinutes: 15 }))).toEqual({ missing: [], invalid: [] });
    expect(weatherIssues(random(4))).toEqual(["Enter the random seed."]);
    expect(weatherTrialCount(random(4))).toBe(0);
    expect(weatherTrialCount(random(4, 1))).toBe(1460);
  });
  it("asks for the latitude only for the seasonal morning and afternoon values", () => {
    const seasonal: RcWeatherData = { ...year, mixingHeightMode: "seasonal", seasonalHeightsMetres: [590, 530, 430, 500, 1120, 1800, 1830, 1010] };
    const afternoon = inputs({ mode: "fixed_start", fixedStart: { day: 1, period: 1 } }, seasonal);
    expect(weatherMixingHeightRule(afternoon)).toBe("seasonal_day_only");
    expect(weatherSeasonalHeights(afternoon)).toEqual({ morningMetres: [590, 530, 430, 500], afternoonMetres: [1120, 1800, 1830, 1010] });
    expect(weatherIssues(afternoon)).toEqual([]);
    const both: RcWeatherModel = { mode: "fixed_start", mixingHeight: "seasonal_day_night", fixedStart: { day: 1, period: 1 } };
    expect(weatherMixingHeightRule(inputs(both, seasonal))).toBe("seasonal_day_night");
    expect(weatherIssues(inputs(both, seasonal))).toEqual(["Enter the latitude."]);
    expect(weatherIssues(inputs(both, seasonal, 35.2989))).toEqual([]);
    expect(weatherMixingHeightRule(inputs(both, year))).toBe("file");
    expect(weatherMixingHeightRule(inputs({ mode: "constant" }))).toBeUndefined();
  });
  it("reads the stored inputs of the earlier design without a migration", () => {
    const kept = RcWeatherInputsSchema.parse({ revision: 4, settings: { latitude: 35, longitude: -80, year: 2024, windSectors: 16 },
      model: { mode: "constant", constant: { windSpeedMetresPerSecond: 2.2, windDirection: "uniform", stabilityClass: "E", rainMillimetresPerHour: 0, mixingHeightMetres: 140 }, boundary: { enabled: false } },
      trialSet: { generatedAt: "2026-09-11T12:00:00Z", trialCount: 16 }, review: { reviewedAt: "2026-09-11T12:00:00Z", reviewedBy: "analyst" } });
    expect(kept).toEqual({ revision: 4, settings: { latitude: 35 }, model: { mode: "constant", constant: { windSpeedMetresPerSecond: 2.2, stabilityClass: "E", mixingHeightMetres: 140 } } });
    expect(weatherTrialCount(kept)).toBe(1);
    const removed = RcWeatherInputsSchema.parse({ revision: 2, settings: { latitude: 200 }, model: { mode: "uniform_bin", sampling: { randomSeed: 17, samplesPerBin: 3 } } });
    expect(removed).toEqual({ revision: 2, settings: {} });
    expect(weatherModel(removed)).toEqual({ mode: "constant" });
    expect(weatherIssues(removed)).toEqual(["Enter the wind speed.", "Choose the stability class.", "Enter the mixing height."]);
  });
});
