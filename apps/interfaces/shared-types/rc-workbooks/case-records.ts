import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcCaseCheck, RcCaseData, RcCaseSnapshotMetric } from "interfaces-mef-types/rc/case-records";
import { RcSourceTermValuesSchema } from "interfaces-mef-types/zod/rc/source-term";
import { siteReceptorIssues } from "./site-receptors";
import { weatherIssues } from "./weather";
import { groupsWithoutVelocity, transportSettings } from "./transport";
import { rcMetricRunsInOpenRc, rcMetricUnit } from "./metrics";
import { rcRunInputsKey } from "./run-inputs";

export function currentRcCase(rc: RadiologicalConsequenceAnalysis, categoryId: string): RcCaseData {
  const transport = rc.atmosphericTransportAndDispersion.transportInputs;
  return { schemaVersion: 4, categoryId, metrics: (rc.scope?.metrics ?? []).filter(rcMetricRunsInOpenRc), source: rc.releaseCategoryToConsequence.releaseCategoryInputs.find(c => c.releaseCategory === categoryId)?.sourceTerm,
    site: rc.protectiveActionParameters.siteAndReceptors, weather: rc.meteorologicalData.weatherInputs,
    transport: transport && { revision: transport.revision, categories: transport.categories.filter(c => c.categoryId === categoryId) } };
}
export const caseSnapshotMetrics = (c: RcCaseData): RcCaseSnapshotMetric[] => (c.metrics ?? []).map(metric => ({ id: metric.id, name: metric.name, quantity: metric.quantity, ...(metric.window ? { windowSeconds: metric.window.seconds } : {}), unit: rcMetricUnit(metric), statistics: metric.statistics, inputKey: rcRunInputsKey(c, metric) }));
export function caseChecks(c: RcCaseData): RcCaseCheck[] {
  const source = c.source?.values, t = c.transport?.categories.find(v => v.categoryId === c.categoryId);
  const sourceItems: string[] = [], transportItems: string[] = [];
  if (!source) sourceItems.push("Save or import the Step 01 source inventory and releases.");
  else {
    if (!RcSourceTermValuesSchema.safeParse(source).success) sourceItems.push("Check inventory, group assignments and release fractions in Step 01.");
    for (const [key, label] of [["startSeconds", "start time"], ["durationSeconds", "duration"], ["heightMetres", "release height"]] as const) {
      const missing = source.releases.filter(r => r[key] === undefined).map(r => r.id);
      if (missing.length) sourceItems.push(`Supply ${label} for segments: ${missing.join(", ")}.`);
    }
  }
  const withoutVelocity = source ? groupsWithoutVelocity(source, transportSettings(t)) : [];
  if (withoutVelocity.length) transportItems.push(`Supply a deposition velocity for the chemical groups: ${withoutVelocity.join(", ")}.`);
  return [{ key: "source", items: sourceItems }, { key: "site", items: siteReceptorIssues(c.site) }, { key: "weather", items: weatherIssues(c.weather) }, { key: "transport", items: transportItems }];
}
