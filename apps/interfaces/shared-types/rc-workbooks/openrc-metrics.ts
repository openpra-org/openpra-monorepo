import type { RcCaseRecords, RcCaseSnapshotMetric } from "interfaces-mef-types/rc/case-records";
import type { RcConsequenceMetric } from "interfaces-mef-types/rc/metrics";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcFamilyConsequence } from "./family-consequences";
import { blankRcMetric, rcMetricRunsInOpenRc } from "./metrics";

const resultName = (metric: RcConsequenceMetric): string => metric.name.trim() || metric.id;

function recordsWithOpenRcMetrics(records: RcCaseRecords, hiddenIds: ReadonlySet<string>): RcCaseRecords {
  const runs = (metric: RcCaseSnapshotMetric): boolean => !hiddenIds.has(metric.id) && rcMetricRunsInOpenRc({ ...blankRcMetric, id: metric.id, quantity: metric.quantity });
  return {
    ...records,
    snapshots: records.snapshots.map((snapshot) => (snapshot.metrics === undefined ? snapshot : { ...snapshot, metrics: snapshot.metrics.filter(runs) })),
    results: records.results.filter((result) => {
      const metric = records.snapshots.find((snapshot) => snapshot.id === result.snapshotId)?.metrics?.find((entry) => entry.id === result.metricId);
      return metric === undefined ? !hiddenIds.has(result.metricId) : runs(metric);
    }),
  };
}

function familiesWithOpenRcMetrics(entries: RcFamilyConsequence[], hiddenNames: ReadonlySet<string>): RcFamilyConsequence[] {
  return entries.flatMap((entry) => {
    if (entry.origin !== "CATEGORY_RESULT") return [entry];
    const consequenceResults = entry.consequenceResults.filter((result) => !hiddenNames.has(result.metric));
    return consequenceResults.length === 0 ? [] : [{ ...entry, consequenceResults }];
  });
}

export function rcWithOpenRcMetrics(rc: RadiologicalConsequenceAnalysis): RadiologicalConsequenceAnalysis {
  const stored = rc.scope.metrics ?? [];
  const metrics = stored.filter(rcMetricRunsInOpenRc);
  const hidden = stored.filter((metric) => !rcMetricRunsInOpenRc(metric));
  const shownNames = new Set(metrics.map(resultName));
  const hiddenNames = new Set(hidden.map(resultName).filter((name) => !shownNames.has(name)));
  const quantification = rc.consequenceQuantification;
  const records = quantification.caseRecords;
  return {
    ...rc,
    scope: { ...rc.scope, metrics },
    consequenceQuantification: {
      ...quantification,
      ...(records === undefined ? {} : { caseRecords: recordsWithOpenRcMetrics(records, new Set(hidden.map((metric) => metric.id))) }),
      eventSequenceConsequences: familiesWithOpenRcMetrics(quantification.eventSequenceConsequences, hiddenNames),
    },
  };
}
