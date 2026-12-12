import { Fragment, JSX, useEffect, useRef, useState, type ReactNode } from "react";
import type { EsScopeAspect, KeySafetyFunction } from "interfaces-mef-types/es/event-sequence-analysis";
import { HANDOFF_ELEMENT_CODES, importedSections } from "interfaces-mef-types/technical-element-handoff";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { WorkbookInput, WorkbookTextarea } from "../workbooks/commitOnDeactivateFields";
import { ESIcon } from "./esIcons";
import { ES_SCOPE_ASPECTS } from "./esViewData";
import { useEsWorkbook } from "./esWorkbookContext";
import { esTypedWindows } from "./esLinkedTiming";
import { scopeLinked, scopeRowsView, scopeSummaryOf, withScopeReason, withScopeState, type EsScopeRowView, type EsScopeState } from "./esSelectors";
import "./css/esScope.css";

type EsLinkCode = "POS" | "IE" | "SC" | "SY" | "HRA";

interface EsLinkOption {
  workbookId: string;
  name: string;
}

interface EsLinkActions {
  available: (code: EsLinkCode) => Promise<EsLinkOption[]>;
  link: (code: EsLinkCode, workbookId: string) => Promise<void>;
  unlink: (code: EsLinkCode) => Promise<void>;
}

type EsScopeDialog = { kind: "scope"; aspect: EsScopeAspect } | { kind: "function"; id: string };

type LinkErrors = Partial<Record<EsLinkCode, string>>;

interface ScopeChoice {
  id: string;
  label: string;
}

const LINK_ROWS: { code: EsLinkCode; route: string }[] = [
  { code: "POS", route: "/pos-workbooks" },
  { code: "IE", route: "/ie-workbooks" },
  { code: "SC", route: "/sc-workbooks" },
  { code: "SY", route: "/sy-workbooks" },
  { code: "HRA", route: "/hr-workbooks" },
];

const FUNCTION_PAGE = 10;

function withoutError(errors: LinkErrors, code: EsLinkCode): LinkErrors {
  const next = { ...errors };
  delete next[code];
  return next;
}

function scopeStateOf(value: string): EsScopeState {
  if (value === "included") return "included";
  if (value === "excluded") return "excluded";
  return "unset";
}

function EsSourcesCard({ links }: { links?: EsLinkActions }): JSX.Element {
  const { es, posLink, ieLink, upstream, editable } = useEsWorkbook();
  const [options, setOptions] = useState<Partial<Record<EsLinkCode, EsLinkOption[]>>>({});
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<LinkErrors>({});
  const [pending, setPending] = useState<{ code: EsLinkCode; workbookId: string } | null>(null);
  const requested = useRef(new Set<EsLinkCode>());
  const typedWindows = esTypedWindows(es).length;

  useEffect(() => {
    if (links === undefined) return;
    for (const { code } of LINK_ROWS) {
      if (requested.current.has(code)) continue;
      requested.current.add(code);
      links.available(code)
        .then((found) => setOptions((current) => ({ ...current, [code]: found })))
        .catch((failure: Error) => setErrors((current) => ({ ...current, [code]: failure.message })));
    }
  }, [links]);

  function linkedIdOf(code: EsLinkCode): string | null {
    if (code === "POS") return posLink.linkedPosWorkbookId;
    if (code === "IE") return ieLink.linkedIeWorkbookId;
    return es.linkedWorkbooks?.[code] ?? null;
  }

  function applyLink(code: EsLinkCode, workbookId: string): void {
    if (links === undefined || !editable) return;
    setBusy(true);
    setErrors((current) => withoutError(current, code));
    (workbookId.length === 0 ? links.unlink(code) : links.link(code, workbookId))
      .catch((failure: Error) => setErrors((current) => ({ ...current, [code]: failure.message })))
      .finally(() => setBusy(false));
  }

  function onLink(code: EsLinkCode, workbookId: string): void {
    if (links === undefined || !editable) return;
    if (workbookId.length > 0 && (code === "HRA" || code === "SC") && typedWindows > 0) {
      setPending({ code, workbookId });
      return;
    }
    setPending(null);
    applyLink(code, workbookId);
  }

  function confirmPending(): void {
    if (pending === null) return;
    setPending(null);
    applyLink(pending.code, pending.workbookId);
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Sources" level={3} /></div>
      <table className="postable es-rowtable es-sources" aria-label="Sources">
        <thead>
          <tr><th scope="col">Element</th><th scope="col">Workbook</th><th scope="col">ES reads</th><th scope="col"><span className="es-sr-only">Open</span></th></tr>
        </thead>
        <tbody>
          {LINK_ROWS.map(({ code, route }) => {
            const label = HANDOFF_ELEMENT_CODES[code];
            const linkedId = linkedIdOf(code);
            const linkedName = code === "POS" ? posLink.linkedName : code === "IE" ? ieLink.linkedName : null;
            const choices = options[code];
            const linked = choices?.find((option) => option.workbookId === linkedId);
            const unavailable = code !== "POS" && code !== "IE" && (upstream?.unavailable ?? []).includes(code);
            const error = errors[code];
            const waiting = pending !== null && pending.code === code ? pending : null;
            return (
              <Fragment key={code}>
                <tr>
                  <td className="es-sources__code">{label}</td>
                  <td>
                    <select
                      className="posfield__select"
                      aria-label={`${label} workbook`}
                      value={linkedId ?? ""}
                      disabled={!editable || links === undefined || busy || choices === undefined}
                      onChange={(event) => onLink(code, event.target.value)}
                    >
                      <option value="">{choices !== undefined && choices.length === 0 && linkedId === null ? `No ${label} workbooks in this project` : "Not linked"}</option>
                      {(choices ?? []).map((option) => <option key={option.workbookId} value={option.workbookId}>{option.name}</option>)}
                      {linkedId !== null && linked === undefined && <option value={linkedId}>{linkedName ?? (linkedId.startsWith("example") ? `Example ${label} workbook` : choices === undefined ? "" : `${label} workbook not in this project`)}</option>}
                    </select>
                    {unavailable && <span className="es-sources__error" role="alert">Linked workbook unavailable</span>}
                    {error !== undefined && <span className="es-sources__error" role="alert">{error}</span>}
                  </td>
                  <td className="es-sources__reads">
                    {importedSections("ES", code).map((section) => <span key={section.key} className="wbhandoff__chip posmono">{section.name}</span>)}
                  </td>
                  <td className="es-sources__open">
                    {linked !== undefined && <a className="posnav__btn posnav__btn--sm" href={`${route}/${linked.workbookId}`} target="_blank" rel="noopener noreferrer">Open</a>}
                  </td>
                </tr>
                {waiting !== null && (
                  <tr className="es-sources__confirm">
                    <td colSpan={4}>
                      <div className="es-link-confirm" role="group" aria-label="Confirm the link">
                        <span>Linking replaces the {typedWindows} operator {typedWindows === 1 ? "window" : "windows"} typed in Step 03.</span>
                        <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" disabled={busy} onClick={confirmPending}>Link {choices?.find((option) => option.workbookId === waiting.workbookId)?.name ?? label}</button>
                        <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => setPending(null)}>Cancel</button>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ScopeSummaryCard({ onOpen }: { onOpen: (aspect: EsScopeAspect) => void }): JSX.Element {
  const { es, posLink, ieLink } = useEsWorkbook();
  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Analysis scope" level={3} /></div>
      <table className="postable es-rowtable es-scope-summary" aria-label="Analysis scope">
        <thead><tr><th scope="col">Item</th><th scope="col">Included</th><th scope="col">Not included</th></tr></thead>
        <tbody>
          {ES_SCOPE_ASPECTS.map(({ aspect, label }) => {
            const summary = scopeSummaryOf(scopeRowsView(es, aspect, posLink, ieLink));
            return (
              <tr key={aspect}>
                <td><button type="button" className="es-rowtable__name" onClick={() => onOpen(aspect)}>{label}</button></td>
                <td className="es-rowtable__wrap">{summary.included}</td>
                <td>{summary.notIncluded}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SafetyFunctions({ onOpen }: { onOpen: (id: string) => void }): JSX.Element {
  const { es, editable, mutateEs } = useEsWorkbook();
  const [page, setPage] = useState(0);
  const functions = es.keySafetyFunctions;
  const total = functions.length;
  const pages = Math.max(1, Math.ceil(total / FUNCTION_PAGE));
  const current = Math.min(page, pages - 1);
  const shown = functions.slice(current * FUNCTION_PAGE, (current + 1) * FUNCTION_PAGE);
  const actionLabel = editable ? "Edit" : "View";

  function addFunction(): void {
    if (!editable) return;
    const id = crypto.randomUUID();
    setPage(Math.floor(total / FUNCTION_PAGE));
    mutateEs((draft) => ({ ...draft, keySafetyFunctions: [...draft.keySafetyFunctions, { id, name: "New safety function", description: "", supportingSystems: [] }] }));
    onOpen(id);
  }

  return (
    <div className="poscard">
      <div className="poscard__head">
        <WorkbookSectionHeading title="Key safety functions" level={3} />
        <div className="posrow">
          {pages > 1 ? (
            <span className="es-pager">
              <span className="possubtle">{current * FUNCTION_PAGE + 1} to {Math.min(total, (current + 1) * FUNCTION_PAGE)} of {total} functions</span>
              <button type="button" className="posnav__btn posnav__btn--sm" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
              <button type="button" className="posnav__btn posnav__btn--sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
            </span>
          ) : <span className="possubtle">{total} function{total === 1 ? "" : "s"}</span>}
          {editable && <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" onClick={addFunction}>Add function</button>}
        </div>
      </div>
      {total === 0 ? <p className="posmuted es-scope-empty">No key safety functions yet.</p> : (
        <table className="postable postable--mid es-scope-functions" aria-label="Key safety functions">
          <thead><tr><th scope="col">Function</th><th scope="col">Supporting systems</th><th scope="col" className="es-scope-edit" aria-label="Actions" /></tr></thead>
          <tbody>
            {shown.map((fn) => (
              <tr key={fn.id}>
                <td><span className="postable__name">{fn.name}</span></td>
                <td>{fn.supportingSystems.length === 0 ? <span className="posmuted">None</span> : fn.supportingSystems.join(", ")}</td>
                <td className="es-scope-edit"><button type="button" className="posnav__btn posnav__btn--sm" aria-label={`${actionLabel} ${fn.name}`} onClick={() => onOpen(fn.id)}>{actionLabel}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function DialogShell({ label, onClose, children, fit = false }: { label: string; onClose: () => void; children: ReactNode; fit?: boolean }): JSX.Element {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    dialog.current?.focus();
    return () => { if (trigger instanceof HTMLElement) trigger.focus(); };
  }, []);
  useEffect(() => {
    function onKey(event: KeyboardEvent): void { if (event.key === "Escape") onClose(); }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [onClose]);
  return (
    <div className="modal__backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialog} className={fit ? "modal es-details-modal es-details-modal--fit" : "modal es-details-modal"} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}

function DialogHead({ cap, title, onClose }: { cap: string; title?: string; onClose: () => void }): JSX.Element {
  return (
    <div className="modal__head">
      <div>
        <div className="posdrawer__cap">{cap}</div>
        {title !== undefined && <h2 className="modal__title">{title}</h2>}
      </div>
      <button type="button" className="modal__close" onClick={onClose} aria-label="Close"><ESIcon.Close /></button>
    </div>
  );
}

function ChoiceEditor({ label, choices, values, editable, addLabel, onChange, mono = true, showLabel = true }: {
  mono?: boolean;
  showLabel?: boolean;
  label: string;
  choices: readonly ScopeChoice[];
  values: readonly string[];
  editable: boolean;
  addLabel: string;
  onChange: (values: string[]) => void;
}): JSX.Element {
  const [draft, setDraft] = useState("");
  const known = new Set(choices.map((choice) => choice.id));
  const all = [...choices, ...values.filter((value) => !known.has(value)).map((value) => ({ id: value, label: "" }))];
  function add(): void {
    const value = draft.trim();
    if (value.length > 0 && !values.includes(value)) onChange([...values, value]);
    setDraft("");
  }
  return (
    <div className="posfield es-dialog-list" role="group" aria-label={label}>
      {showLabel && <span className="posfield__label">{label}</span>}
      {!editable && values.length === 0 && <span className="posmuted">None recorded.</span>}
      {all.length > 0 && (
        <div className="es-dialog-checks">
          {all.map((choice) => (
            <label key={choice.id} className="es-dialog-check">
              <input type="checkbox" checked={values.includes(choice.id)} disabled={!editable} onChange={(event) => onChange(event.target.checked ? [...values, choice.id] : values.filter((value) => value !== choice.id))} />
              <span className={mono ? "es-dialog-check__id" : undefined}>{choice.id}</span>
              {choice.label.length > 0 && choice.label !== choice.id && <span className="es-dialog-check__name">{choice.label}</span>}
            </label>
          ))}
        </div>
      )}
      {editable && (
        <div className="es-dialog-list__row">
          <input className="posfield__input" aria-label={addLabel} placeholder={addLabel} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} />
          <button type="button" className="posnav__btn posnav__btn--sm" disabled={draft.trim().length === 0} onClick={add}>Add</button>
        </div>
      )}
    </div>
  );
}

function ScopeDialog({ aspect, onClose }: { aspect: EsScopeAspect; onClose: () => void }): JSX.Element {
  const { es, posLink, ieLink, editable, mutateEs } = useEsWorkbook();
  const label = ES_SCOPE_ASPECTS.find((entry) => entry.aspect === aspect)?.label ?? "Analysis scope";
  const rows = scopeRowsView(es, aspect, posLink, ieLink);
  const linked = scopeLinked(aspect, posLink, ieLink);

  function onState(row: EsScopeRowView, next: EsScopeState): void {
    if (!editable) return;
    mutateEs((draft) => withScopeState(draft, aspect, row, next));
  }
  function onReason(row: EsScopeRowView, reason: string): void {
    if (!editable) return;
    mutateEs((draft) => withScopeReason(draft, aspect, row, reason));
  }

  return (
    <DialogShell label={label} onClose={onClose}>
      <DialogHead cap="Analysis scope" title={label} onClose={onClose} />
      <div className="modal__body">
        <table className="postable es-scope-window" aria-label={label}>
          <thead><tr><th scope="col">Item</th><th scope="col">Included</th><th scope="col">Reason for exclusion</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={3} className="es-scope-window__empty">Nothing recorded yet.</td></tr>}
            {rows.map((row) => {
              const reasonMissing = row.state === "excluded" && row.reason.trim().length === 0;
              return (
                <tr key={row.key}>
                  <td><strong>{row.label}</strong>{row.detail !== undefined && <span className="es-scope-window__detail">{row.detail}</span>}</td>
                  <td>
                    <select className="posfield__select" aria-label={`${row.label} inclusion`} value={row.state} disabled={!editable} onChange={(event) => onState(row, scopeStateOf(event.target.value))}>
                      {(!linked || row.state === "unset") && <option value="unset">Not set</option>}
                      <option value="included">Included</option>
                      <option value="excluded">Excluded</option>
                    </select>
                  </td>
                  <td>
                    {row.state === "excluded" ? (
                      <>
                        <WorkbookInput className="posfield__input" aria-label={`${row.label} exclusion reason`} aria-invalid={reasonMissing} value={row.reason} disabled={!editable} onChange={(event) => onReason(row, event.target.value)} />
                        {reasonMissing && <span className="es-scope-window__error" role="alert">Reason required</span>}
                      </>
                    ) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </DialogShell>
  );
}

function FunctionDialog({ id, onClose }: { id: string; onClose: () => void }): JSX.Element | null {
  const { es, upstream, editable, mutateEs } = useEsWorkbook();
  const fn = es.keySafetyFunctions.find((candidate) => candidate.id === id);
  if (fn === undefined) return null;
  const criteria = [...(upstream?.sc?.overallSuccessCriteria ?? [])].sort((left, right) => Number(right.keySafetyFunctions.includes(id)) - Number(left.keySafetyFunctions.includes(id)));
  const systems = (upstream?.sy?.systemDefinitions ?? []).map((system) => ({ id: system.abbreviation === undefined || system.abbreviation.length === 0 ? system.name : `${system.name} (${system.abbreviation})`, label: "" }));
  const recordId = fn.successCriteriaId;

  function patch(fields: Partial<KeySafetyFunction>): void {
    if (!editable) return;
    mutateEs((draft) => ({ ...draft, keySafetyFunctions: draft.keySafetyFunctions.map((candidate) => (candidate.id === id ? { ...candidate, ...fields } : candidate)) }));
  }
  function remove(): void {
    if (!editable) return;
    onClose();
    mutateEs((draft) => ({ ...draft, keySafetyFunctions: draft.keySafetyFunctions.filter((candidate) => candidate.id !== id) }));
  }

  return (
    <DialogShell label="Key safety function" onClose={onClose}>
      <DialogHead cap="Key safety function" onClose={onClose} />
      <div className="modal__body">
        <div className="posfield-grid">
          <div className="posfield posfield-grid--span2"><label className="posfield__label">Name</label>
            {editable ? <WorkbookInput className="posfield__input" aria-label="Name" value={fn.name} onChange={(event) => { if (event.target.value.trim().length > 0) patch({ name: event.target.value }); }} /> : <div>{fn.name}</div>}
          </div>
          <div className="posfield posfield-grid--span2"><label className="posfield__label">What it must do</label>
            {editable ? <WorkbookTextarea className="posfield__textarea" rows={2} aria-label="What it must do" value={fn.description} onChange={(event) => patch({ description: event.target.value })} /> : <div>{fn.description}</div>}
          </div>
          <div className="posfield posfield-grid--span2"><label className="posfield__label">SC record</label>
            {criteria.length > 0 ? (
              <select className="posfield__select" aria-label="SC record" value={recordId ?? ""} disabled={!editable} onChange={(event) => patch({ successCriteriaId: event.target.value.length === 0 ? undefined : event.target.value })}>
                <option value="">None</option>
                {criteria.map((criterion) => <option key={criterion.uuid} value={criterion.uuid}>{criterion.successCriteriaId} · {criterion.description}</option>)}
                {recordId !== undefined && !criteria.some((criterion) => criterion.uuid === recordId) && <option value={recordId}>{recordId}</option>}
              </select>
            ) : editable
              ? <WorkbookInput className="posfield__input posmono" aria-label="SC record" value={recordId ?? ""} onChange={(event) => { const value = event.target.value.trim(); patch({ successCriteriaId: value.length === 0 ? undefined : value }); }} />
              : <div className="posmono">{recordId ?? ""}</div>}
          </div>
        </div>
        <ChoiceEditor label="Supporting systems" choices={systems} values={fn.supportingSystems} editable={editable} addLabel="Add a supporting system" mono={false} onChange={(supportingSystems) => patch({ supportingSystems })} />
        {editable && <div className="posrow es-dialog-actions"><button type="button" className="posnav__btn posnav__btn--sm" onClick={remove}>Remove function</button></div>}
      </div>
    </DialogShell>
  );
}

function EsScopeScreen({ links }: { links?: EsLinkActions }): JSX.Element {
  const [dialog, setDialog] = useState<EsScopeDialog | null>(null);

  return (
    <>
      <EsSourcesCard links={links} />

      <ScopeSummaryCard onOpen={(aspect) => setDialog({ kind: "scope", aspect })} />

      <SafetyFunctions onOpen={(id) => setDialog({ kind: "function", id })} />

      {dialog?.kind === "scope" && <ScopeDialog aspect={dialog.aspect} onClose={() => setDialog(null)} />}
      {dialog?.kind === "function" && <FunctionDialog id={dialog.id} onClose={() => setDialog(null)} />}
    </>
  );
}

export { ChoiceEditor, DialogHead, DialogShell, EsScopeScreen, type EsLinkActions, type EsLinkCode, type EsLinkOption };
