import type { RcWeatherData, RcWeatherInputs, RcWeatherModel, RcWeatherRecord } from "interfaces-mef-types/rc/weather";
import { defaultWeatherModel, generateWeatherTrials, weatherSeasonalRuleNames, weatherTreatmentNames } from "../weather-trials";

const classes = ["A", "B", "C", "D", "E", "F"] as const;
const annualRecords = (heights = true): RcWeatherRecord[] => Array.from({ length: 365 * 24 }, (_, index) => {
  const day = Math.floor(index / 24) + 1, period = index % 24 + 1;
  return { day, period, windSpeedMetresPerSecond: period / 2, stabilityClass: classes[(period - 1) % 6], mixingHeightMetres: heights ? 500 + day : undefined };
});
const file = { documentId: "00000000-0000-4000-8000-000000000003", filename: "weather.MET", sha256: "c".repeat(64), size: 1, uploadedAt: "2026-01-01T00:00:00.000Z" };
const year: RcWeatherData = { recordCount: 8760, dayCount: 365, first: { day: 1, period: 1 }, last: { day: 365, period: 24 }, intervalMinutes: 60, mixingHeightMode: "per_record", gaps: 0 };
const seasonal: RcWeatherData = { ...year, mixingHeightMode: "seasonal", seasonalHeightsMetres: [590, 530, 430, 500, 1120, 1800, 1830, 1010] };
const input = (model: RcWeatherModel, data: RcWeatherData = year, latitude?: number): RcWeatherInputs => ({ revision: 1, settings: { latitude }, data, weatherFile: file, model });
const random = (randomSeed: number, samplesPerDay: number): RcWeatherInputs => input({ mode: "stratified", sampling: { randomSeed, samplesPerDay } });

describe("weather trial generation", () => {
  it("names the three trial selections and the two seasonal mixing height rules", () => {
    expect(weatherTreatmentNames).toEqual({ constant: "Constant weather", fixed_start: "One record of the weather file", stratified: "Random records of each day" });
    expect(weatherSeasonalRuleNames).toEqual({ seasonal_day_only: "Seasonal afternoon value", seasonal_day_night: "Seasonal morning and afternoon values" });
  });

  it("starts a new weather file at its first record", () => {
    expect(defaultWeatherModel({ ...year, first: { day: 32, period: 5 } })).toEqual({ mode: "fixed_start", mixingHeight: "file", fixedStart: { day: 32, period: 5 } });
    expect(defaultWeatherModel(seasonal).mixingHeight).toBe("seasonal_day_only");
  });

  it("makes one trial from constant weather with no weather file", () => {
    const weather: RcWeatherInputs = { revision: 1, settings: {}, model: { mode: "constant", constant: { windSpeedMetresPerSecond: 3, stabilityClass: "D", mixingHeightMetres: 700 } } };
    expect(generateWeatherTrials(weather, [])).toEqual([{ id: "1", windSpeedMetresPerSecond: 3, stabilityClass: "D", mixingHeightMetres: 700 }]);
    weather.model = { mode: "constant", constant: { stabilityClass: "D", mixingHeightMetres: 700 } };
    expect(() => generateWeatherTrials(weather, [])).toThrow("Enter the wind speed.");
  });

  it("makes one trial from the selected record of the weather file", () => {
    const records = annualRecords();
    expect(generateWeatherTrials(input({ mode: "fixed_start", fixedStart: { day: 365, period: 24 } }), records)).toEqual([{ id: "1", day: 365, period: 24, windSpeedMetresPerSecond: 12, stabilityClass: "F", mixingHeightMetres: 865 }]);
    expect(() => generateWeatherTrials(input({ mode: "fixed_start", fixedStart: { day: 1, period: 25 } }), records)).toThrow("The weather file holds no record for this day and period.");
    expect(() => generateWeatherTrials(input({ mode: "fixed_start", fixedStart: { day: 1, period: 1 } }), [])).toThrow("Import the weather file.");
  });

  it("selects the same random records of each day for the same seed", () => {
    const records = annualRecords();
    const one = generateWeatherTrials(random(1, 1), records);
    expect(one).toHaveLength(365);
    expect(one[0]).toEqual({ id: "1", day: 1, period: 7, windSpeedMetresPerSecond: 3.5, stabilityClass: "A", mixingHeightMetres: 501 });
    expect(one.slice(0, 8).map(trial => [trial.id, trial.day, trial.period])).toEqual([["1", 1, 7], ["2", 2, 18], ["3", 3, 18], ["4", 4, 17], ["5", 5, 23], ["6", 6, 1], ["7", 7, 13], ["8", 8, 5]]);
    expect(one.slice(360).map(trial => [trial.id, trial.day, trial.period])).toEqual([["361", 361, 12], ["362", 362, 10], ["363", 363, 24], ["364", 364, 18], ["365", 365, 9]]);
    expect(generateWeatherTrials(random(1, 1), records)).toEqual(one);
    expect(generateWeatherTrials(random(2, 1), records).slice(0, 3).map(trial => trial.period)).toEqual([18, 7, 16]);
  });

  it("selects one random record from each equal part of the day", () => {
    const records = annualRecords();
    const two = generateWeatherTrials(random(1, 2), records);
    expect(two).toHaveLength(730);
    expect(two.slice(0, 8).map(trial => [trial.day, trial.period])).toEqual([[1, 4], [1, 13], [2, 9], [2, 13], [3, 9], [3, 16], [4, 9], [4, 22]]);
    const four = generateWeatherTrials(random(4, 4), records);
    expect(four).toHaveLength(1460);
    expect(four.map(trial => trial.id)).toEqual(Array.from({ length: 1460 }, (_, index) => String(index + 1)));
    expect(four.every((trial, index) => trial.day === Math.floor(index / 4) + 1 && Math.ceil((trial.period ?? 0) / 6) === index % 4 + 1)).toBe(true);
  });

  it("takes the mixing height from the season when the weather file holds seasonal values", () => {
    const records = annualRecords(false);
    const height = (day: number, period: number, mixingHeight: RcWeatherModel["mixingHeight"], latitude?: number): number =>
      generateWeatherTrials(input({ mode: "fixed_start", mixingHeight, fixedStart: { day, period } }, seasonal, latitude), records)[0].mixingHeightMetres;
    expect([15, 120, 200, 300].map(day => height(day, 1, "seasonal_day_only"))).toEqual([1120, 1800, 1830, 1010]);
    expect([height(1, 7, "seasonal_day_night", 35.2989), height(4, 17, "seasonal_day_night", 35.2989), height(7, 13, "seasonal_day_night", 35.2989), height(2, 18, "seasonal_day_night", 35.2989)]).toEqual([590, 1120, 1120, 590]);
    expect(() => height(1, 7, "seasonal_day_night")).toThrow("Enter the latitude.");
  });
});
