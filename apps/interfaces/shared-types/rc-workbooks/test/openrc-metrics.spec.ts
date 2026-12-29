import type { RcCaseSnapshot, RcCategoryResult } from "interfaces-mef-types/rc/case-records";
import type { RcConsequenceMetric } from "interfaces-mef-types/rc/metrics";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { currentRcCase } from "../case-records";
import { withRcFamilyConsequences } from "../family-consequences";
import { rcMetricPresets, rcMetricUnit } from "../metrics";
import { rcWithOpenRcMetrics } from "../openrc-metrics";

const preset = (key: string, id: string): RcConsequenceMetric => {
  const found = rcMetricPresets.find((item) => item.key === key);
  if (found === undefined) throw new Error(`Missing preset ${key}`);
  return { id, ...found.metric };
};
const dose = preset("lmp-fc", "RCM-01"), fatality = preset("qho-early", "RCM-02");
const cost: RcConsequenceMetric = { ...dose, id: "RCM-03", name: "Off-site cost", quantity: "ECONOMIC_COST" };

const SNAPSHOT = "00000000-0000-4000-8000-000000000001";
const file = { documentId: "00000000-0000-4000-8000-000000000009", filename: "run.out", sha256: "a".repeat(64), size: 10, uploadedAt: "2026-09-01T00:00:00.000Z" };
const snapshot = (metrics: RcConsequenceMetric[]): RcCaseSnapshot => ({ id: SNAPSHOT, label: "Case 01", categoryId: "RC-1", file, inputHash: "b".repeat(64), createdBy: "analyst",
  metrics: metrics.map((metric) => ({ id: metric.id, name: metric.name, quantity: metric.quantity, unit: rcMetricUnit(metric), statistics: metric.statistics })) });
const result = (metric: RcConsequenceMetric, mean: number): RcCategoryResult => ({ id: `00000000-0000-4000-8000-0000000001${metric.id.slice(4)}`, snapshotId: SNAPSHOT, categoryId: "RC-1", metricId: metric.id,
  unit: rcMetricUnit(metric), statistics: { mean, percentiles: [], exceedances: [] }, version: "code 1.0", reference: "Run 1", confirmed: true, file, recordedBy: "analyst", valueSource: "transcribed" });
const reference = { referenceType: "EVENT_SEQUENCE_FAMILY" as const, workbookId: "es-1", entityId: "ESF-EARLY" };
const workbook = (metrics: RcConsequenceMetric[], saved: RcConsequenceMetric[], results: RcCategoryResult[], consequences: RadiologicalConsequenceAnalysis["consequenceQuantification"]["eventSequenceConsequences"] = []) => ({
  scope: { metrics },
  releaseCategoryToConsequence: { releaseCategoryInputs: [{ releaseCategory: "RC-1", eventSequenceFamilyReferences: [reference], releaseCharacteristics: {} }] },
  protectiveActionParameters: {}, meteorologicalData: {}, atmosphericTransportAndDispersion: {},
  consequenceQuantification: { caseRecords: { revision: 1, snapshots: [snapshot(saved)], results }, eventSequenceConsequences: consequences },
}) as RadiologicalConsequenceAnalysis;

describe("RC workbook with the metrics OpenRC can run", () => {
  it("leaves out the other metrics, their results and their family values, and keeps them stored", () => {
    const stored = withRcFamilyConsequences(workbook([dose, fatality, cost], [dose, fatality, cost], [result(dose, 0.01), result(fatality, 0.2), result(cost, 5)]));
    const view = rcWithOpenRcMetrics(stored);
    const records = view.consequenceQuantification.caseRecords;
    expect(view.scope.metrics).toEqual([dose]);
    expect(records?.snapshots[0].metrics?.map((metric) => metric.id)).toEqual(["RCM-01"]);
    expect(records?.results.map((entry) => entry.metricId)).toEqual(["RCM-01"]);
    expect(view.consequenceQuantification.eventSequenceConsequences.map((row) => row.consequenceResults.map((entry) => entry.metric))).toEqual([["30-day dose at the EAB"]]);
    expect(stored.scope.metrics).toEqual([dose, fatality, cost]);
    expect(stored.consequenceQuantification.caseRecords?.results).toHaveLength(3);
    expect(stored.consequenceQuantification.eventSequenceConsequences[0].consequenceResults).toHaveLength(3);
  });

  it("drops a copied family row without a shown value and keeps a hand-typed row as it is", () => {
    const copied = withRcFamilyConsequences(workbook([dose, fatality], [dose, fatality], [result(fatality, 0.2)]));
    expect(copied.consequenceQuantification.eventSequenceConsequences).toHaveLength(1);
    expect(rcWithOpenRcMetrics(copied).consequenceQuantification.eventSequenceConsequences).toEqual([]);
    const typed = { uuid: "RCQ-ESF-EARLY", eventSequenceFamily: "ESF-EARLY", eventSequenceFamilyReference: reference, consequenceResults: [{ metric: fatality.name, meanValue: 0.1, unit: "per event" }],
      origin: "OVERRIDE" as const, overrideReason: "Separate run." };
    expect(rcWithOpenRcMetrics(workbook([dose, fatality], [dose, fatality], [], [typed])).consequenceQuantification.eventSequenceConsequences[0]).toBe(typed);
  });

  it("reads the kind of a removed metric from the snapshot of its result", () => {
    const removed: RcConsequenceMetric = { ...dose, id: "RCM-04", name: "Older dose" };
    const view = rcWithOpenRcMetrics(workbook([dose], [dose, cost, removed], [result(cost, 5), result(removed, 0.02)]));
    expect(view.consequenceQuantification.caseRecords?.results.map((entry) => entry.metricId)).toEqual(["RCM-04"]);
  });

  it("builds the same case from the stored workbook and from what the workbook shows", () => {
    const stored = workbook([dose, fatality], [], []);
    const saved = currentRcCase(stored, "RC-1"), shown = currentRcCase(rcWithOpenRcMetrics(stored), "RC-1");
    expect(saved.metrics).toEqual([dose]);
    expect(shown).toEqual(saved);
  });
});
