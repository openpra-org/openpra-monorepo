import { useRef, useState, type JSX, type ReactNode } from "react";
import { DistributionType } from "interfaces-mef-types/core/events";
import type { RcResultProfileRow, RcResultStatistics } from "interfaces-mef-types/rc/case-records";
import type { RcConsequenceRun, RcConsequenceRunDistance, RcConsequenceRunFile, RcConsequenceRunResult } from "interfaces-mef-types/rc/consequence-runs";
import { rcResultChance, rcResultNumber, rcResultStatisticsColumns, type RcTypedConsequence } from "interfaces-shared-types/rc-workbooks/family-consequences";
import { rcMetricThresholdText, rcOrdinal } from "interfaces-shared-types/rc-workbooks/metrics";
import { COUNT_VIEW, useWorkbookView } from "../workbooks/workbookViewMemory";
import { OF_RECORD, type RcResultRow, type RcRunRow, type RcTypedRow } from "./rcConsequenceRows";
import { useRcRunData } from "./useRcConsequenceRuns";
import type { RcCaseActions, RcConsequenceRunActions } from "./rcWorkbookContext";
import "./css/rcConsequenceRuns.css";

interface ShownValue {
  label: string;
  value: string;
}

interface ShownRow {
  key: string;
  cells: string[];
}

interface FileDownload {
  label: string;
  read: () => Promise<RcConsequenceRunFile>;
}

const PAGE = 10;
const NO_VALUE = "—";
const DOSE_UNIT = "Sv";
const LENGTH_DIGITS = 8;
const FILE_RELEASE_MS = 1_000;

function pageOf(index: number): number {
  return Math.floor(Math.max(0, index) / PAGE) * PAGE;
}

function pageStart(offset: number, total: number): number {
  return Math.min(offset, pageOf(total - 1));
}

function metresText(value: number): string {
  return `${String(Number(value.toPrecision(LENGTH_DIGITS)))} m`;
}

function withUnit(value: number, unit: string): string {
  return unit === "" ? rcResultNumber(value) : `${rcResultNumber(value)} ${unit}`;
}

function optionalNumber(value: number | null | undefined): string {
  return value === undefined || value === null ? NO_VALUE : rcResultNumber(value);
}

function thresholdText(threshold: number, unit: string): string {
  return unit === DOSE_UNIT ? rcMetricThresholdText({ quantity: "INDIVIDUAL_DOSE" }, threshold) : withUnit(threshold, unit);
}

function statisticValues(statistics: RcResultStatistics, unit: string): ShownValue[] {
  return [
    ...(statistics.mean === undefined ? [] : [{ label: "Mean", value: withUnit(statistics.mean, unit) }]),
    ...[...statistics.percentiles].sort((a, b) => a.percentile - b.percentile).map((row) => ({ label: `${rcOrdinal(row.percentile)} percentile`, value: withUnit(row.value, unit) })),
    ...[...statistics.exceedances].sort((a, b) => a.threshold - b.threshold).map((row) => ({ label: `Chance of exceeding ${thresholdText(row.threshold, unit)}`, value: rcResultChance(row.probability) })),
  ];
}

function oneTrialValues(row: RcConsequenceRunDistance, unit: string): ShownValue[] {
  const { groundDepositionBqPerSquareMetre: deposition, dispersionSecondsPerCubicMetre: dispersion } = row;
  return [
    { label: "Dose", value: withUnit(row.maximumSv, unit) },
    ...(deposition === undefined ? [] : [{ label: "Ground deposition", value: withUnit(deposition, "Bq/m²") }]),
    ...(dispersion === undefined ? [] : [{ label: "χ/Q", value: withUnit(dispersion, "s/m³") }]),
  ];
}

function oneTrialDose(statistics: RcResultStatistics): number | undefined {
  return statistics.mean ?? statistics.percentiles.at(0)?.value;
}

function typedStatistics(typed: RcTypedConsequence): RcResultStatistics {
  const { meanValue, uncertaintyDistribution: distribution } = typed.result;
  const percentiles =
    distribution?.type === DistributionType.LOGNORMAL
      ? [
          { percentile: 5, value: distribution.median / distribution.errorFactor },
          { percentile: 50, value: distribution.median },
          { percentile: 95, value: distribution.median * distribution.errorFactor },
        ]
      : [];
  return { mean: meanValue, percentiles, exceedances: [] };
}

function saveFile(file: RcConsequenceRunFile): void {
  const url = URL.createObjectURL(new Blob([file.text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), FILE_RELEASE_MS);
}

function RunPager({ noun, total, offset, size = PAGE, onChange }: { noun: string; total: number; offset: number; size?: number; onChange: (offset: number) => void }): JSX.Element | null {
  if (total <= size) return null;
  return (
    <nav className="rc-runs__pager" aria-label={`${noun} pagination`}>
      <span aria-live="polite">{`${noun} ${String(offset + 1)} to ${String(Math.min(offset + size, total))} of ${String(total)}`}</span>
      <div>
        <button type="button" className="posnav__btn posnav__btn--sm" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - size))}>
          Previous
        </button>
        <button type="button" className="posnav__btn posnav__btn--sm" disabled={offset + size >= total} onClick={() => onChange(offset + size)}>
          Next
        </button>
      </div>
    </nav>
  );
}

function ValueBlock({ title, values }: { title?: string; values: ShownValue[] }): JSX.Element {
  return (
    <div className="rc-runs__block">
      {title !== undefined && <h4>{title}</h4>}
      <dl className="rc-runs__values" aria-label={title ?? "Values of the run"}>
        {values.map((entry) => (
          <div key={entry.label}>
            <dt>{entry.label}</dt>
            <dd>{entry.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function TableBlock({ title, heads, rows, kind, picked, onPick, children }: {
  title: string;
  heads: string[];
  rows: ShownRow[];
  kind?: "trials";
  picked?: string;
  onPick?: (key: string) => void;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="rc-runs__block">
      <h4>{title}</h4>
      <div className="rc-runs__scroll">
        <table className={`rc-runs__table${kind === undefined ? "" : ` rc-runs__table--${kind}`}${onPick === undefined ? "" : " rc-runs__table--picks"}`} aria-label={title}>
          <thead>
            <tr>
              {heads.map((head) => (
                <th scope="col" key={head}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={row.key === picked ? "is-picked" : undefined} onClick={onPick === undefined ? undefined : () => onPick(row.key)}>
                {row.cells.map((cell, index) => (
                  <td key={heads[index]}>
                    {index === 0 && onPick !== undefined ? (
                      <button type="button" className="rc-runs__distance" aria-pressed={row.key === picked}>
                        {cell}
                      </button>
                    ) : (
                      cell
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {children}
    </div>
  );
}

function RunDistances({ run, distances, index, onIndex }: { run: RcConsequenceRun; distances: RcConsequenceRunDistance[]; index: number; onIndex: (index: number) => void }): JSX.Element {
  const [offset, setOffset] = useWorkbookView<number>(`rc.runs.profile.${run.id}`, pageOf(index), COUNT_VIEW, false);
  const start = pageStart(offset, distances.length);
  const oneTrial = run.trialCount === 1;
  const deposition = oneTrial && distances.some((row) => row.groundDepositionBqPerSquareMetre !== undefined);
  const dispersion = oneTrial && distances.some((row) => row.dispersionSecondsPerCubicMetre !== undefined);
  const heads = oneTrial
    ? [`Dose (${run.unit})`, ...(deposition ? ["Ground deposition (Bq/m²)"] : []), ...(dispersion ? ["χ/Q (s/m³)"] : [])]
    : rcResultStatisticsColumns(distances[0].statistics, run.unit).map((column) => column.label);
  const cells = (row: RcConsequenceRunDistance): string[] =>
    oneTrial
      ? [rcResultNumber(row.maximumSv), ...(deposition ? [optionalNumber(row.groundDepositionBqPerSquareMetre)] : []), ...(dispersion ? [optionalNumber(row.dispersionSecondsPerCubicMetre)] : [])]
      : rcResultStatisticsColumns(row.statistics, run.unit).map((column) => column.value);
  return (
    <TableBlock
      title="Dose by distance"
      heads={["Distance", ...heads]}
      rows={distances.slice(start, start + PAGE).map((row, at) => ({ key: String(start + at), cells: [metresText(row.distanceMetres), ...cells(row)] }))}
      picked={String(index)}
      onPick={(key) => onIndex(Number(key))}
    >
      <RunPager noun="Distances" total={distances.length} offset={start} onChange={setOffset} />
    </TableBlock>
  );
}

function RunTrials({ run, index, byDistance, actions }: { run: RcConsequenceRun; index: number; byDistance: boolean; actions: RcConsequenceRunActions }): JSX.Element | null {
  const [offset, setOffset] = useWorkbookView<number>(`rc.runs.trials.${run.id}.${String(index)}`, 0, COUNT_VIEW, false);
  const page = useRcRunData(run.id, `${run.id}/${String(index)}/${String(offset)}`, () => actions.readTrials(run.id, index, offset));
  if (page.error !== undefined) {
    return (
      <p className="rc-quantification__error" role="alert">
        {page.error}
      </p>
    );
  }
  if (page.data === undefined) return null;
  return (
    <TableBlock
      title={`Dose by weather trial${byDistance ? ` at ${metresText(page.data.distanceMetres)}` : ""}`}
      kind="trials"
      heads={["Trial", "Stability", "Wind (m/s)", "Mixing height (m)", `Dose (${run.unit})`, "χ/Q (s/m³)"]}
      rows={page.data.rows.map((row) => ({
        key: row.trialId,
        cells: [row.trialId, row.stabilityClass, rcResultNumber(row.windSpeedMetresPerSecond), rcResultNumber(row.mixingHeightMetres), rcResultNumber(row.doseSv), optionalNumber(row.dispersionSecondsPerCubicMetre)],
      }))}
    >
      <RunPager noun="Weather trials" total={page.data.total} offset={page.data.offset} size={page.data.size} onChange={setOffset} />
    </TableBlock>
  );
}

function RunNuclides({ run, row, title }: { run: RcConsequenceRun; row: RcConsequenceRunDistance; title: string }): JSX.Element | null {
  const [offset, setOffset] = useWorkbookView<number>(`rc.runs.nuclides.${run.id}.${String(row.distanceMetres)}`, 0, COUNT_VIEW, false);
  const doses = row.nuclideDoses ?? [];
  if (doses.length === 0) return null;
  const total = doses.reduce((sum, entry) => sum + entry.doseSv, 0);
  const start = pageStart(offset, doses.length);
  return (
    <TableBlock
      title={title}
      heads={["Nuclide", `Dose (${run.unit})`, "Share (%)"]}
      rows={doses.slice(start, start + PAGE).map((entry) => ({
        key: entry.nuclide,
        cells: [entry.nuclide, rcResultNumber(entry.doseSv), total > 0 ? rcResultNumber((100 * entry.doseSv) / total) : NO_VALUE],
      }))}
    >
      <RunPager noun="Nuclides" total={doses.length} offset={start} onChange={setOffset} />
    </TableBlock>
  );
}

function RunValues({ run, result, index, onIndex, actions }: { run: RcConsequenceRun; result: RcConsequenceRunResult; index: number; onIndex: (index: number) => void; actions: RcConsequenceRunActions }): JSX.Element {
  const byDistance = run.receptorKind === "DISTANCE_PROFILE";
  const oneTrial = run.trialCount === 1;
  const row = result.distances[index];
  const place = metresText(row.distanceMetres);
  const leftOut = result.nuclidesNotInDose ?? [];
  const values = [
    ...(byDistance ? [] : oneTrial ? oneTrialValues(row, run.unit) : statisticValues(row.statistics, run.unit)),
    ...(leftOut.length === 0 ? [] : [{ label: "Nuclides not in the dose", value: leftOut.join(", ") }]),
  ];
  return (
    <>
      {byDistance && <RunDistances run={run} distances={result.distances} index={index} onIndex={onIndex} />}
      {values.length > 0 && <ValueBlock title={byDistance ? undefined : `Dose at ${place}`} values={values} />}
      {!oneTrial && <RunTrials run={run} index={index} byDistance={byDistance} actions={actions} />}
      <RunNuclides run={run} row={row} title={byDistance ? `Dose by nuclide at ${place}` : "Dose by nuclide"} />
    </>
  );
}

function ResultDistances({ resultId, profile, unit, oneTrial }: { resultId: string; profile: RcResultProfileRow[]; unit: string; oneTrial: boolean }): JSX.Element {
  const [offset, setOffset] = useWorkbookView<number>(`rc.results.profile.${resultId}`, 0, COUNT_VIEW, false);
  const start = pageStart(offset, profile.length);
  return (
    <TableBlock
      title="Dose by distance"
      heads={["Distance", ...(oneTrial ? [`Dose (${unit})`] : rcResultStatisticsColumns(profile[0].statistics, unit).map((column) => column.label))]}
      rows={profile.slice(start, start + PAGE).map((row) => ({
        key: String(row.distanceMetres),
        cells: [metresText(row.distanceMetres), ...(oneTrial ? [optionalNumber(oneTrialDose(row.statistics))] : rcResultStatisticsColumns(row.statistics, unit).map((column) => column.value))],
      }))}
    >
      <RunPager noun="Distances" total={profile.length} offset={start} onChange={setOffset} />
    </TableBlock>
  );
}

function Downloads({ files }: { files: FileDownload[] }): JSX.Element {
  const [error, setError] = useState("");
  const reading = useRef(false);
  const download = async (file: FileDownload): Promise<void> => {
    if (reading.current) return;
    reading.current = true;
    setError("");
    try {
      saveFile(await file.read());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The file could not be downloaded.");
    } finally {
      reading.current = false;
    }
  };
  return (
    <>
      <div className="rc-runs__files">
        {files.map((file) => (
          <button key={file.label} type="button" className="posnav__btn posnav__btn--sm" onClick={() => void download(file)}>
            {file.label}
          </button>
        ))}
      </div>
      {error !== "" && (
        <p className="rc-quantification__error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function ValuesCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="poscard rc-handoff__wide-card">
      <section className="rc-quantification" aria-label={title}>
        <div className="rc-runs__head">
          <h3>{title}</h3>
          {action}
        </div>
        {children}
      </section>
    </div>
  );
}

function RecordedButton(): JSX.Element {
  return (
    <button type="button" className="posnav__btn posnav__btn--sm" disabled>
      {OF_RECORD}
    </button>
  );
}

function RcRunCard({ row, editable, actions }: { row: RcRunRow; editable: boolean; actions: RcConsequenceRunActions }): JSX.Element {
  const { run, result: recorded } = row;
  const finished = run.status === "SUCCEEDED";
  const details = useRcRunData(run.id, finished ? run.id : "", () => actions.read(run.id));
  const recordedIndex = recorded?.calculation === undefined ? -1 : run.distancesMetres.indexOf(recorded.calculation.distanceMetres);
  const [pickedIndex, setPickedIndex] = useWorkbookView<number>(`rc.runs.distance.${run.id}`, Math.max(0, recordedIndex), COUNT_VIEW);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const index = Math.min(pickedIndex, run.distancesMetres.length - 1);
  const byDistance = run.receptorKind === "DISTANCE_PROFILE";
  const ofRecord = recorded !== undefined && (!byDistance || recordedIndex === index);
  const result = details.data?.result ?? null;

  const record = async (): Promise<void> => {
    setBusy(true);
    setError("");
    try {
      await actions.record(run.id, index);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The values of record could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const action = !editable ? null : ofRecord ? (
    <RecordedButton />
  ) : row.recordable ? (
    <button type="button" className="posnav__btn posnav__btn--sm" disabled={busy} onClick={() => void record()}>
      {byDistance ? `Use as values of record at ${metresText(run.distancesMetres[index])}` : "Use as values of record"}
    </button>
  ) : null;
  const failures = [error, details.error ?? "", run.failure?.message ?? ""].filter((text) => text !== "");
  return (
    <ValuesCard title={run.label} action={action}>
      {failures.map((text) => (
        <p key={text} className="rc-quantification__error" role="alert">
          {text}
        </p>
      ))}
      {result !== null && <RunValues run={run} result={result} index={index} onIndex={setPickedIndex} actions={actions} />}
      <Downloads
        files={[
          { label: "Download engine input", read: () => actions.readFile(run.id, "input") },
          ...(finished ? [{ label: "Download engine output", read: () => actions.readFile(run.id, "output") }] : []),
        ]}
      />
    </ValuesCard>
  );
}

function RcResultCard({ row, editable, actions }: { row: RcResultRow; editable: boolean; actions: RcCaseActions | undefined }): JSX.Element {
  const { result } = row;
  const calculation = result.calculation;
  const oneTrial = calculation?.trialCount === 1;
  const dose = oneTrialDose(result.statistics);
  const values = oneTrial && dose !== undefined ? [{ label: "Dose", value: withUnit(dose, result.unit) }] : statisticValues(result.statistics, result.unit);
  return (
    <ValuesCard title={calculation?.runLabel ?? result.categoryId} action={editable ? <RecordedButton /> : null}>
      <ValueBlock title={calculation === undefined ? row.metricName : `Dose at ${metresText(calculation.distanceMetres)}`} values={values} />
      {result.profile !== undefined && result.profile.length > 0 && <ResultDistances resultId={result.id} profile={result.profile} unit={result.unit} oneTrial={oneTrial} />}
      {actions !== undefined && <Downloads files={[{ label: "Download output", read: () => actions.readOutput(result.id) }]} />}
    </ValuesCard>
  );
}

function RcTypedCard({ row, editable, familyName }: { row: RcTypedRow; editable: boolean; familyName: string }): JSX.Element {
  const { entry, result } = row.typed;
  const source = entry.overrideReason?.trim() ?? "";
  const values = [
    ...statisticValues(typedStatistics(row.typed), result.unit ?? ""),
    { label: "Event sequence family", value: familyName },
    ...(source === "" ? [] : [{ label: "Source", value: source }]),
  ];
  return (
    <ValuesCard title={row.categoryId === "" ? entry.eventSequenceFamily : row.categoryId} action={editable ? <RecordedButton /> : null}>
      <ValueBlock title={row.metricName} values={values} />
    </ValuesCard>
  );
}

export { PAGE, RcResultCard, RcRunCard, RcTypedCard, RunPager, pageOf, pageStart };
