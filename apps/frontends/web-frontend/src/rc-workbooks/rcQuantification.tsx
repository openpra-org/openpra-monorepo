import { useMemo, useState, type JSX, type MouseEvent } from "react";
import type { RcCaseStep } from "interfaces-mef-types/rc/case-records";
import { currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { rcWithoutTypedConsequences } from "interfaces-shared-types/rc-workbooks/family-consequences";
import { rcInputStepNames, rcMissingRunInputs, type RcMissingInputs } from "interfaces-shared-types/rc-workbooks/run-inputs";
import { COUNT_VIEW, TEXT_VIEW, useWorkbookView } from "../workbooks/workbookViewMemory";
import { rcConsequenceRows, rcRowStatus, rcRunActive, rcTypedKey, type RcConsequenceRow } from "./rcConsequenceRows";
import { PAGE, RcResultCard, RcRunCard, RcTypedCard, RunPager, pageOf, pageStart } from "./rcConsequenceRuns";
import { categoryTitle } from "./rcMsSourceTerm";
import { RcSignButton } from "./rcSignButton";
import { useRcConsequenceRuns } from "./useRcConsequenceRuns";
import { useRcWorkbook } from "./rcWorkbookContext";
import "./css/rcQuantification.css";

const STEP_IDS: Record<RcCaseStep, string> = { source: "scope", site: "protective", weather: "weather", transport: "dispersion" };

function withUnsavedSource(missing: RcMissingInputs[]): RcMissingInputs[] {
  const items = missing.find((row) => row.step === "source")?.items ?? [];
  return [{ step: "source", items: [...items, "unsaved source term edits"] }, ...missing.filter((row) => row.step !== "source")];
}

function itemsText(items: string[]): string {
  const text = items.join(", ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

function removeLabel(row: RcConsequenceRow): string {
  return row.kind === "run" ? `Remove ${row.name}` : `Remove the values of ${row.categoryId}`;
}

function stayOnRow(event: MouseEvent<HTMLTableCellElement>): void {
  event.stopPropagation();
}

interface RunsTableProps {
  rows: RcConsequenceRow[];
  pickedKey: string;
  editable: boolean;
  busy: boolean;
  statusOf: (row: RcConsequenceRow) => string;
  onPick: (key: string) => void;
  onRemove: (row: RcConsequenceRow) => void;
}

function RunsTable({ rows, pickedKey, editable, busy, statusOf, onPick, onRemove }: RunsTableProps): JSX.Element {
  const [asked, setAsked] = useState("");
  const [kept, setKept] = useState("");
  return (
    <div className="rc-runs__scroll">
      <table className="rc-runs__table rc-runs__table--picks rc-quantification__runs" aria-label="Runs" onFocus={() => setKept("")}>
        <thead>
          <tr>
            <th scope="col">Run</th>
            <th scope="col">Release category</th>
            <th scope="col">Metric</th>
            <th scope="col">Trials</th>
            <th scope="col">Status</th>
            {editable && <th scope="col" aria-label="Remove" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={row.key === pickedKey ? "is-picked" : undefined} onClick={() => onPick(row.key)}>
              <td>
                <button type="button" className="rc-runs__pick" aria-pressed={row.key === pickedKey}>
                  {row.name}
                </button>
              </td>
              <td>{row.categoryId}</td>
              <td>{row.metricName}</td>
              {editable && row.ofRecord && row.key === asked ? (
                <td colSpan={3} onClick={stayOnRow}>
                  <div className="rc-quantification__question" role="group" aria-label={removeLabel(row)}>
                    <span>Remove the values of record?</span>
                    <RcSignButton
                      sign="tick"
                      label="Remove"
                      disabled={busy}
                      onClick={() => {
                        setAsked("");
                        onRemove(row);
                      }}
                    />
                    <RcSignButton
                      sign="cross"
                      label="Keep"
                      focused
                      onClick={() => {
                        setAsked("");
                        setKept(row.key);
                      }}
                    />
                  </div>
                </td>
              ) : (
                <>
                  <td>{row.trials}</td>
                  <td>{statusOf(row)}</td>
                  {editable && (
                    <td onClick={stayOnRow}>
                      <RcSignButton
                        sign="minus"
                        label={removeLabel(row)}
                        disabled={busy}
                        focused={row.key === kept}
                        onClick={() => {
                          if (row.ofRecord) setAsked(row.key);
                          else onRemove(row);
                        }}
                      />
                    </td>
                  )}
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RcQuantificationPanel({ onOpenStep }: { onOpenStep: (id: string) => void }): JSX.Element {
  const { rc, linked, links, editable: workbookEditable, mutateRc, sourceTermDrafts, caseRecords, consequenceRuns } = useRcWorkbook();
  const feed = useRcConsequenceRuns(consequenceRuns);
  const [pickedCategory, setPickedCategory] = useWorkbookView<string>("rc.quantification.category", "", TEXT_VIEW);
  const [pickedMetric, setPickedMetric] = useWorkbookView<string>("rc.quantification.metric", "", TEXT_VIEW);
  const [pickedKey, setPickedKey] = useWorkbookView<string>("rc.quantification.row", "", TEXT_VIEW);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const editable = workbookEditable && consequenceRuns !== undefined;
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
  const metrics = rc.scope.metrics ?? [];
  const categoryId = (categories.find((category) => category.releaseCategory === pickedCategory) ?? categories.at(0))?.releaseCategory ?? "";
  const metric = metrics.find((entry) => entry.id === pickedMetric) ?? metrics.at(0);
  const unsavedSource = sourceTermDrafts[categoryId] !== undefined;
  const missing = useMemo(() => {
    const inputs = rcMissingRunInputs(currentRcCase(rc, categoryId), metric);
    return unsavedSource ? withUnsavedSource(inputs) : inputs;
  }, [rc, categoryId, metric, unsavedSource]);

  const rows = useMemo(() => (feed.loaded ? rcConsequenceRows(rc, feed.runs) : []), [rc, feed.loaded, feed.runs]);
  const pickedIndex = Math.max(0, rows.findIndex((row) => row.key === pickedKey));
  const picked = rows.at(pickedIndex);
  const [offset, setOffset] = useWorkbookView<number>("rc.quantification.offset", pageOf(pickedIndex), COUNT_VIEW, false);
  const start = pageStart(offset, rows.length);

  const work = async (run: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError("");
    try {
      await run();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The request did not finish.");
    } finally {
      setBusy(false);
      feed.refresh();
    }
  };

  const startRun = (): void => {
    if (consequenceRuns === undefined || metric === undefined) return;
    void work(async () => {
      const started = await consequenceRuns.start({ categoryId, metricId: metric.id });
      feed.keep(started);
      setPickedKey(started.id);
      setOffset(0);
    });
  };

  const removeRow = (row: RcConsequenceRow): void => {
    if (row.kind === "typed") {
      mutateRc((draft) => rcWithoutTypedConsequences(draft, (typed) => rcTypedKey(typed) === row.key));
      return;
    }
    void work(async () => {
      if (row.kind === "result") {
        await caseRecords?.removeResult(row.result.id);
        return;
      }
      await consequenceRuns?.remove(row.run.id);
      feed.drop(row.run.id);
    });
  };

  const familyName = (id: string): string => {
    const name = links.es?.eventSequenceFamilies.find((family) => family.uuid === id)?.name.trim() ?? "";
    return name === "" ? id : `${id} · ${name}`;
  };

  return (
    <>
      {(editable || rows.length > 0 || feed.error !== "") && (
        <div className="poscard rc-handoff__wide-card">
          <section className="rc-quantification" aria-label="OpenRC runs">
            {editable && (
              <div className="rc-quantification__start">
                <label>
                  Release category
                  <select className="posfield__select" aria-label="Release category" disabled={categories.length === 0} value={categoryId} onChange={(event) => setPickedCategory(event.target.value)}>
                    {categories.map((category) => (
                      <option key={category.releaseCategory} value={category.releaseCategory}>
                        {categoryTitle(linked, category.releaseCategory)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Consequence metric
                  <select className="posfield__select" aria-label="Consequence metric" disabled={metrics.length === 0} value={metric?.id ?? ""} onChange={(event) => setPickedMetric(event.target.value)}>
                    {metrics.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name.trim() || entry.id}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="posnav__btn posnav__btn--primary" disabled={busy || missing.length > 0} onClick={startRun}>
                  Run OpenRC
                </button>
              </div>
            )}
            {editable && missing.length > 0 && (
              <div className="rc-quantification__missing">
                <h4>Missing inputs</h4>
                <div>
                  {missing.map((row) => (
                    <div key={row.step}>
                      <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => onOpenStep(STEP_IDS[row.step])}>
                        {rcInputStepNames[row.step]}
                      </button>
                      <span>{itemsText(row.items)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {[error, feed.error]
              .filter((text) => text !== "")
              .map((text) => (
                <p key={text} className="rc-quantification__error" role="alert">
                  {text}
                </p>
              ))}
            {rows.length > 0 && (
              <div>
                <RunsTable
                  rows={rows.slice(start, start + PAGE)}
                  pickedKey={picked?.key ?? ""}
                  editable={editable}
                  busy={busy}
                  statusOf={(row) => rcRowStatus(rc, row)}
                  onPick={setPickedKey}
                  onRemove={removeRow}
                />
                <RunPager noun="Runs" total={rows.length} offset={start} onChange={setOffset} />
              </div>
            )}
          </section>
        </div>
      )}
      {picked?.kind === "run" && consequenceRuns !== undefined && !rcRunActive(picked.run) && <RcRunCard key={picked.key} row={picked} editable={editable} actions={consequenceRuns} />}
      {picked?.kind === "result" && <RcResultCard key={picked.key} row={picked} editable={editable} actions={caseRecords} />}
      {picked?.kind === "typed" && <RcTypedCard key={picked.key} row={picked} editable={editable} familyName={familyName(picked.typed.entry.eventSequenceFamily)} />}
    </>
  );
}
