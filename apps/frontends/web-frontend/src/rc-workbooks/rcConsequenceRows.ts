import type { RcCategoryResult } from "interfaces-mef-types/rc/case-records";
import type { RcConsequenceRun, RcConsequenceRunStatus } from "interfaces-mef-types/rc/consequence-runs";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { rcLatestCategoryResult, rcTypedConsequences, type RcTypedConsequence } from "interfaces-shared-types/rc-workbooks/family-consequences";
import { rcRunInputsChanged } from "interfaces-shared-types/rc-workbooks/run-inputs";

interface RcRowHead {
  key: string;
  name: string;
  categoryId: string;
  metricName: string;
  trials: string;
  ofRecord: boolean;
}

interface RcRunRow extends RcRowHead {
  kind: "run";
  run: RcConsequenceRun;
  result: RcCategoryResult | undefined;
  recordable: boolean;
}

interface RcResultRow extends RcRowHead {
  kind: "result";
  result: RcCategoryResult;
}

interface RcTypedRow extends RcRowHead {
  kind: "typed";
  typed: RcTypedConsequence;
}

type RcConsequenceRow = RcRunRow | RcResultRow | RcTypedRow;

const NO_RUN = "No run";
const NO_TRIALS = "—";
const OF_RECORD = "Values of record";
const LAST_PERCENT = 99;

const STATUS_TEXT: Record<RcConsequenceRunStatus, string> = {
  QUEUED: "Queued",
  RUNNING: "Running",
  SUCCEEDED: "Finished",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

function rcRunActive(run: RcConsequenceRun): boolean {
  return run.status === "QUEUED" || run.status === "RUNNING";
}

function rcTypedKey(typed: RcTypedConsequence): string {
  return `typed:${typed.entry.uuid ?? typed.entry.eventSequenceFamily}:${String(typed.entry.consequenceResults.indexOf(typed.result))}`;
}

function runStatusText(run: RcConsequenceRun): string {
  const text = STATUS_TEXT[run.status];
  const progress = run.progress;
  if (run.status !== "RUNNING" || progress === null || progress.completed === 0 || progress.total === 0) return text;
  return `${text} · ${String(Math.min(LAST_PERCENT, Math.floor((100 * progress.completed) / progress.total)))}%`;
}

function rcConsequenceRows(rc: RadiologicalConsequenceAnalysis, runs: readonly RcConsequenceRun[]): RcConsequenceRow[] {
  const records = rc.consequenceQuantification.caseRecords;
  const results = records?.results ?? [];
  const snapshots = new Map((records?.snapshots ?? []).map((snapshot) => [snapshot.id, snapshot]));
  const categories = new Set(rc.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => category.releaseCategory));
  const metricNames = new Map((rc.scope.metrics ?? []).map((metric) => [metric.id, metric.name.trim() || metric.id]));
  const runIds = new Set(runs.map((run) => run.id));

  const runRows = runs.map((run): RcRunRow => {
    const latest = rcLatestCategoryResult(records, run.categoryId, run.metricId);
    const result = latest?.calculation?.runId === run.id ? latest : undefined;
    return {
      kind: "run",
      key: run.id,
      name: run.label,
      categoryId: run.categoryId,
      metricName: metricNames.get(run.metricId) ?? run.metricName,
      trials: String(run.trialCount),
      ofRecord: result !== undefined,
      run,
      result,
      recordable: run.status === "SUCCEEDED" && categories.has(run.categoryId) && metricNames.has(run.metricId) && snapshots.has(run.snapshotId),
    };
  });

  const resultRows = results
    .filter((result) => rcLatestCategoryResult(records, result.categoryId, result.metricId) === result && !(result.calculation !== undefined && runIds.has(result.calculation.runId)))
    .map((result): RcResultRow => {
      const savedName = snapshots.get(result.snapshotId)?.metrics?.find((metric) => metric.id === result.metricId)?.name.trim() ?? "";
      return {
        kind: "result",
        key: `result:${result.id}`,
        name: result.calculation?.runLabel ?? NO_RUN,
        categoryId: result.categoryId,
        metricName: metricNames.get(result.metricId) ?? (savedName === "" ? result.metricId : savedName),
        trials: result.calculation === undefined ? NO_TRIALS : String(result.calculation.trialCount),
        ofRecord: true,
        result,
      };
    });

  const typedRows = rcTypedConsequences(rc).map((typed): RcTypedRow => ({
    kind: "typed",
    key: rcTypedKey(typed),
    name: NO_RUN,
    categoryId: typed.categoryId,
    metricName: typed.result.metric,
    trials: NO_TRIALS,
    ofRecord: true,
    typed,
  }));

  return [...runRows, ...resultRows, ...typedRows];
}

function rcRowStatus(rc: RadiologicalConsequenceAnalysis, row: RcConsequenceRow): string {
  if (row.kind === "typed") return OF_RECORD;
  if (row.kind === "run" && row.run.status !== "SUCCEEDED") return runStatusText(row.run);
  const text = row.kind === "run" && !row.ofRecord ? runStatusText(row.run) : OF_RECORD;
  const { snapshotId, metricId } = row.kind === "run" ? row.run : row.result;
  const snapshot = rc.consequenceQuantification.caseRecords?.snapshots.find((entry) => entry.id === snapshotId);
  return rcRunInputsChanged(snapshot, metricId, currentRcCase(rc, row.categoryId)) ? `${text} · inputs changed` : text;
}

export { OF_RECORD, rcConsequenceRows, rcRowStatus, rcRunActive, rcTypedKey };
export type { RcConsequenceRow, RcResultRow, RcRunRow, RcTypedRow };
