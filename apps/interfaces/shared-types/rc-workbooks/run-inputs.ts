import type { RcCaseData, RcCaseSnapshot, RcCaseSnapshotMetric, RcCaseStep } from "interfaces-mef-types/rc/case-records";
import type { RcConsequenceMetric } from "interfaces-mef-types/rc/metrics";
import type { RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { RcWeatherInputs } from "interfaces-mef-types/rc/weather";
import { RcSourceTermValuesSchema } from "interfaces-mef-types/zod/rc/source-term";
import { rcTextFingerprint } from "./linked-data";
import { receptorDistances } from "./site-receptors";
import { groupVelocity, groupsWithoutVelocity, transportCategory, transportSettings } from "./transport";
import { weatherMissingInputs, weatherMixingHeightRule, weatherModel } from "./weather";

export interface RcMissingInputs {
  step: RcCaseStep;
  items: string[];
}

export const rcInputStepNames: Record<RcCaseStep, string> = {
  source: "01. Scope",
  site: "02. Receptors",
  weather: "03. Meteorology",
  transport: "04. Atmospheric Dispersion",
};

const LISTED_ENTRIES = 5;
const DISTANCE_DIGITS = 12;

function segmentText(ids: readonly number[]): string {
  if (ids.length === 1) return `segment ${ids[0]}`;
  return ids.length > LISTED_ENTRIES ? `${ids.length} segments` : `segments ${ids.join(", ")}`;
}

function missingSourceInputs(data: RcCaseData): string[] {
  const source = data.source?.values;
  if (source === undefined || !RcSourceTermValuesSchema.safeParse(source).success) return ["source term"];
  const fields: [keyof RcSourceTermValues["releases"][number], string][] = [["startSeconds", "start time"], ["durationSeconds", "duration"], ["heightMetres", "release height"]];
  return fields.flatMap(([key, name]) => {
    const ids = source.releases.filter((release) => release[key] === undefined).map((release) => release.id);
    return ids.length === 0 ? [] : [`${name} of ${segmentText(ids)}`];
  });
}

function missingMetricInputs(metric: RcConsequenceMetric | undefined): string[] {
  if (metric === undefined) return ["consequence metric"];
  const { mean, percentiles, exceedanceThresholds } = metric.statistics;
  return [
    ...(metric.window === undefined ? ["exposure window"] : []),
    ...(!mean && percentiles.length === 0 && exceedanceThresholds.length === 0 ? ["statistic"] : []),
  ];
}

function missingSiteInputs(data: RcCaseData, metric: RcConsequenceMetric | undefined): string[] {
  const settings = data.site?.settings;
  const atBoundary = metric?.receptor.kind === "EAB_MAXIMUM";
  const listed = receptorDistances(data.site).length > 0;
  const placed = metric === undefined ? listed || settings?.boundaryDistanceMetres !== undefined : atBoundary ? settings?.boundaryDistanceMetres !== undefined : listed;
  return [
    ...(placed ? [] : [atBoundary ? "EAB distance" : "receptor distance"]),
    ...(settings?.receptorHeightMetres === undefined ? ["receptor height"] : []),
  ];
}

function missingTransportInputs(data: RcCaseData): string[] {
  const source = data.source?.values;
  if (source === undefined) return [];
  const groups = groupsWithoutVelocity(source, transportSettings(transportCategory(data.transport, data.categoryId)));
  if (groups.length === 0) return [];
  return [`deposition velocity of ${groups.length > LISTED_ENTRIES ? `${groups.length} chemical groups` : groups.join(", ")}`];
}

export function rcMissingRunInputs(data: RcCaseData, metric: RcConsequenceMetric | undefined): RcMissingInputs[] {
  const category = data.categoryId.length === 0 ? ["release category"] : [];
  const rows: RcMissingInputs[] = [
    { step: "source", items: [...category, ...missingSourceInputs(data), ...missingMetricInputs(metric)] },
    { step: "site", items: missingSiteInputs(data, metric) },
    { step: "weather", items: weatherMissingInputs(data.weather) },
    { step: "transport", items: missingTransportInputs(data) },
  ];
  return rows.filter((row) => row.items.length > 0);
}

export function rcMissingRunInputsText(missing: readonly RcMissingInputs[]): string {
  return `Enter the missing inputs: ${missing.map((row) => `${rcInputStepNames[row.step]} (${row.items.join(", ")})`).join(", ")}.`;
}

export function rcRunDistances(data: RcCaseData, metric: RcConsequenceMetric): number[] {
  const boundary = data.site?.settings.boundaryDistanceMetres;
  if (metric.receptor.kind === "EAB_MAXIMUM") return boundary === undefined ? [] : [boundary];
  const distances = receptorDistances(data.site).filter((distance) => Number.isFinite(distance) && distance > 0);
  return [...new Set(distances.map((distance) => Number(distance.toPrecision(DISTANCE_DIGITS))))].sort((left, right) => left - right);
}

function sourceValues(data: RcCaseData): (string | number | null)[][] {
  const source = data.source?.values;
  if (source === undefined) return [];
  const settings = transportSettings(transportCategory(data.transport, data.categoryId));
  return [
    [settings.decayMode],
    ...source.groups.map((group) => [group.id, groupVelocity(source, settings, group) ?? null]),
    ...source.inventory.map((nuclide) => [nuclide.name, nuclide.activityBq, nuclide.group]),
    ...source.releases.map((release) => [release.id, release.startSeconds ?? null, release.durationSeconds ?? null, release.heightMetres ?? null, ...release.fractions]),
  ];
}

function weatherValues(weather: RcWeatherInputs | undefined): (string | number | null)[] {
  const model = weatherModel(weather);
  if (model.mode === "constant") {
    return [model.mode, model.constant?.windSpeedMetresPerSecond ?? null, model.constant?.stabilityClass ?? null, model.constant?.mixingHeightMetres ?? null];
  }
  const rule = weatherMixingHeightRule(weather);
  const picked = model.mode === "fixed_start" ? [model.fixedStart?.day ?? null, model.fixedStart?.period ?? null] : [model.sampling?.samplesPerDay ?? null, model.sampling?.randomSeed ?? null];
  return [model.mode, weather?.weatherFile?.sha256 ?? null, rule ?? null, rule === "seasonal_day_night" ? weather?.settings.latitude ?? null : null, ...picked];
}

export function rcRunInputsKey(data: RcCaseData, metric: RcConsequenceMetric): number {
  return rcTextFingerprint(JSON.stringify([
    sourceValues(data),
    weatherValues(data.weather),
    [data.site?.settings.receptorHeightMetres ?? null, ...rcRunDistances(data, metric)],
    [metric.quantity, metric.receptor.kind, metric.window?.seconds ?? null, metric.window?.start ?? null],
    [metric.statistics.mean, metric.statistics.percentiles, metric.statistics.exceedanceThresholds],
  ]));
}

function sameMetric(saved: RcCaseSnapshotMetric, metric: RcConsequenceMetric): boolean {
  const { mean, percentiles, exceedanceThresholds } = metric.statistics;
  const before = saved.statistics;
  return saved.quantity === metric.quantity && saved.windowSeconds === metric.window?.seconds
    && (before === undefined || JSON.stringify([before.mean, before.percentiles, before.exceedanceThresholds]) === JSON.stringify([mean, percentiles, exceedanceThresholds]));
}

export function rcRunInputsChanged(snapshot: RcCaseSnapshot | undefined, metricId: string, data: RcCaseData): boolean {
  const metric = data.metrics?.find((entry) => entry.id === metricId);
  const saved = snapshot?.metrics?.find((entry) => entry.id === metricId);
  if (metric === undefined || saved === undefined) return true;
  if (saved.inputKey !== undefined) return saved.inputKey !== rcRunInputsKey(data, metric);
  const before = snapshot?.versions?.split(",");
  const now = [data.source, data.site, data.weather, data.transport].map((part) => String(part?.revision ?? 0));
  return !sameMetric(saved, metric) || (before !== undefined && now.some((revision, index) => revision !== before[index]));
}
