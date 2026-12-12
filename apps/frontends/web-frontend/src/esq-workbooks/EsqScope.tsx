import { Fragment, JSX, useId, useState } from "react";
import {
  ESQ_PLAN_DEFAULTS,
  type EsqLinkCode,
  type EsqLinkedWorkbooks,
  type EsqQuantificationPlan,
  type EsqScopeAspect,
  type EsqStateWeighting,
} from "interfaces-mef-types/esq/event-sequence-quantification";
import { HANDOFF_ELEMENT_CODES, importedSections } from "interfaces-mef-types/technical-element-handoff";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { WorkbookInput, WorkbookTextarea } from "../workbooks/commitOnDeactivateFields";
import { readableId } from "../workbooks/workbookHandoff";
import { DialogHead, DialogShell } from "../es-workbooks/EsScope";
import { FormRow, sciText } from "./esqShared";
import { useEsqWorkbook } from "./esqWorkbookContext";
import { withLinkedWorkbook } from "./esqLinks";
import { esqIeModules, esqRiFloor } from "interfaces-mef-types/esq/esq-linked-data";
import {
  ESQ_HS_READS,
  ESQ_LINK_SOURCES,
  ESQ_SCOPE_ASPECTS,
  STATE_WEIGHTING_OPTIONS,
  exampleLinkLabel,
  type EsqLinkRequest,
  type EsqPlanKey,
} from "./esqViewData";
import {
  planChanged,
  planReason,
  planValues,
  scopeRowsView,
  scopeSummaryOf,
  withPlan,
  withPlanDefault,
  withPlanReason,
  withRestIncluded,
  withScopeItemAdded,
  withScopeReason,
  withScopeState,
  type EsqScopeRow,
  type EsqScopeState,
} from "./esqSelectors";
import "./css/esqScope.css";

function linkedWorkbookLabel(id: string, options: readonly { id: string; name: string }[]): string {
  return options.find((workbook) => workbook.id === id)?.name ?? exampleLinkLabel(id) ?? "the linked workbook";
}

function rowTitle(row: EsqScopeRow): string {
  const code = readableId(row.key);
  if (code !== undefined) return code;
  return row.label.length > 0 ? row.label : "Unnamed record";
}

function rowSub(row: EsqScopeRow): string {
  if (row.byHand) return "Typed";
  const code = readableId(row.key);
  return code !== undefined && row.label.length > 0 && row.label !== code ? row.label : "";
}

function rowName(row: EsqScopeRow): string {
  return row.label.length > 0 ? row.label : rowTitle(row);
}

function scopeStateOf(value: string): EsqScopeState {
  return value === "included" ? "included" : value === "excluded" ? "excluded" : "unset";
}

function withArticle(noun: string): string {
  return `${"aeiou".includes(noun.charAt(0)) ? "an" : "a"} ${noun}`;
}

function sourceCode(code: EsqLinkCode): string {
  return code === "HS" ? "HS" : HANDOFF_ELEMENT_CODES[code];
}

function sourceReads(code: EsqLinkCode): string[] {
  return code === "HS" ? ESQ_HS_READS : importedSections("ESQ", code).map((section) => section.name);
}

function EsqSourcesCard({ request, onBack }: { request: EsqLinkRequest | null; onBack?: () => void }): JSX.Element {
  const { esq, editable, mutateEsq, upstream } = useEsqWorkbook();
  const links: EsqLinkedWorkbooks = esq.linkedWorkbooks ?? {};

  function onLink(code: EsqLinkCode, id: string): void {
    if (!editable) return;
    mutateEsq((draft) => withLinkedWorkbook(draft, code, id));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Sources" level={3} /></div>
      <table className="postable esq-sources" aria-label="Sources">
        <thead>
          <tr><th scope="col">Element</th><th scope="col">Workbook</th><th scope="col">ESQ reads</th><th scope="col"><span className="esq-sources__sr-only">Open</span></th></tr>
        </thead>
        <tbody>
          {ESQ_LINK_SOURCES.map((source) => {
            const code = source.code;
            const label = sourceCode(code);
            const options = upstream.options[code];
            const linkedId = links[code];
            const linked = options.find((workbook) => workbook.id === linkedId);
            const exampleLabel = linkedId === undefined ? undefined : exampleLinkLabel(linkedId);
            const nothingToLink = options.length === 0 && linkedId === undefined;
            const unavailable = linkedId !== undefined && (upstream.unavailable ?? []).includes(code);
            return (
              <Fragment key={code}>
                <tr>
                  <td className="esq-sources__code">{label}</td>
                  <td>
                    <select
                      className="posfield__select"
                      aria-label={`${label} workbook`}
                      value={linkedId ?? ""}
                      disabled={!editable || nothingToLink}
                      onChange={(event) => onLink(code, event.target.value)}
                    >
                      <option value="">{nothingToLink ? `No ${label} workbooks in this project` : "Not linked"}</option>
                      {exampleLabel !== undefined && linkedId !== undefined && <option value={linkedId}>{exampleLabel}</option>}
                      {options.map((workbook) => <option key={workbook.id} value={workbook.id}>{workbook.name}</option>)}
                      {linkedId !== undefined && linked === undefined && exampleLabel === undefined && <option value={linkedId}>{`${label} workbook not in this project`}</option>}
                    </select>
                    {unavailable && <span className="esq-sources__error" role="alert">Linked workbook unavailable</span>}
                  </td>
                  <td className="esq-sources__reads">
                    {sourceReads(code).map((name) => <span key={name} className="wbhandoff__chip posmono">{name}</span>)}
                  </td>
                  <td className="esq-sources__open">
                    {linked !== undefined && <a className="posnav__btn posnav__btn--sm" href={`${source.route}/${linked.id}`} target="_blank" rel="noopener noreferrer">Open</a>}
                  </td>
                </tr>
                {request !== null && code === "SY" && (
                  <tr className="esq-sources__request">
                    <td colSpan={4}>
                      <div className="esq-scope-request" role="status">
                        <span>{`Step 02 needs an SY workbook to link ${request.name} to a fault tree. Pick it here, then go back.`}</span>
                        {onBack !== undefined && <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" onClick={onBack}>Back to Step 02</button>}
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

function CoverageTable({ onEdit }: { onEdit: (aspect: EsqScopeAspect) => void }): JSX.Element {
  const { esq, upstream } = useEsqWorkbook();
  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Coverage" level={3} /></div>
      <table className="postable postable--mid esq-scope-table" aria-label="Coverage">
        <thead><tr><th scope="col">Item</th><th scope="col">Included</th><th scope="col">Not included</th></tr></thead>
        <tbody>
          {ESQ_SCOPE_ASPECTS.map((spec) => {
            const rows = scopeRowsView(esq, upstream, spec.aspect);
            const summary = scopeSummaryOf(rows, rowName);
            const unset = rows.filter((row) => row.state === "unset").length;
            const noReason = rows.filter((row) => row.state === "excluded" && row.reason.trim().length === 0).length;
            return (
              <tr key={spec.aspect}>
                <td>
                  <button type="button" className="esq-scope-name" onClick={() => onEdit(spec.aspect)}>{spec.label}</button>
                  {unset > 0 && <span className="esq-scope-flag">{unset} not set</span>}
                  {noReason > 0 && <span className="esq-scope-flag">{noReason} without a reason</span>}
                </td>
                <td>{summary.included}</td>
                <td>{summary.notIncluded}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CoverageDialog({ aspect, onClose }: { aspect: EsqScopeAspect; onClose: () => void }): JSX.Element {
  const { esq, editable, mutateEsq, upstream } = useEsqWorkbook();
  const [draft, setDraft] = useState("");
  const spec = ESQ_SCOPE_ASPECTS.find((candidate) => candidate.aspect === aspect) ?? ESQ_SCOPE_ASPECTS[0];
  const rows = scopeRowsView(esq, upstream, aspect);
  const unset = rows.filter((row) => row.state === "unset").length;
  const showEs = rows.some((row) => row.inEs !== undefined);
  const showActions = editable && rows.some((row) => row.byHand);
  const addLabel = `Add ${withArticle(spec.item)}`;

  function setState(row: EsqScopeRow, next: EsqScopeState): void {
    if (!editable) return;
    mutateEsq((current) => withScopeState(current, aspect, row, next));
  }
  function setReason(row: EsqScopeRow, reason: string): void {
    if (!editable) return;
    mutateEsq((current) => withScopeReason(current, aspect, row, reason));
  }
  function add(): void {
    const name = draft.trim();
    if (!editable || name.length === 0) return;
    mutateEsq((current) => withScopeItemAdded(current, aspect, name));
    setDraft("");
  }
  function includeRest(): void {
    if (!editable) return;
    mutateEsq((current) => withRestIncluded(current, aspect, scopeRowsView(current, upstream, aspect)));
  }

  return (
    <DialogShell label={spec.label} onClose={onClose} fit>
      <DialogHead cap="Coverage" title={spec.label} onClose={onClose} />
      <div className="modal__body esq-scope-dialog">
        {editable && unset > 0 && (
          <div className="posrow esq-scope-dialog-bar">
            <button type="button" className="posnav__btn posnav__btn--sm" onClick={includeRest}>Include the {unset} not set</button>
          </div>
        )}
        {rows.length > 0 && (
          <table className="postable postable--mid esq-scope-items" aria-label={spec.label}>
            <thead>
              <tr>
                <th scope="col">Item</th>
                {showEs && <th scope="col">In ES</th>}
                <th scope="col">Included</th>
                <th scope="col" className="esq-scope-reason-col">Reason for exclusion</th>
                {showActions && <th scope="col" className="esq-scope-act" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const title = rowTitle(row);
                const sub = rowSub(row);
                const reasonMissing = row.state === "excluded" && row.reason.trim().length === 0;
                return (
                  <tr key={row.key}>
                    <td>
                      <span className="postable__name">{title}</span>
                      {sub.length > 0 && <span className="postable__name-sub">{sub}</span>}
                    </td>
                    {showEs && <td>{row.inEs === undefined ? "" : row.inEs ? "Yes" : "No"}</td>}
                    <td>
                      <select className="posfield__select" aria-label={`${title} included`} value={row.state} disabled={!editable} onChange={(event) => setState(row, scopeStateOf(event.target.value))}>
                        {!row.byHand && <option value="unset">Not set</option>}
                        <option value="included">Included</option>
                        <option value="excluded">Excluded</option>
                      </select>
                    </td>
                    <td>
                      {row.state === "excluded" && (editable ? (
                        <>
                          <WorkbookTextarea className="posfield__textarea esq-scope-reason" rows={1} fitContent aria-label={`${title} reason for exclusion`} aria-invalid={reasonMissing} value={row.reason} onChange={(event) => setReason(row, event.target.value)} />
                          {reasonMissing && <span className="esq-scope-reason-error" role="alert">Reason required</span>}
                        </>
                      ) : row.reason)}
                    </td>
                    {showActions && (
                      <td className="esq-scope-act">
                        {row.byHand && <button type="button" className="posnav__btn posnav__btn--sm" aria-label={`Remove ${title}`} onClick={() => setState(row, "unset")}>Remove</button>}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {editable && (
          <div className="esq-scope-add">
            <input
              className="posfield__input"
              aria-label={addLabel}
              placeholder={addLabel}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }}
            />
            <button type="button" className="posnav__btn posnav__btn--sm" disabled={draft.trim().length === 0} onClick={add}>Add</button>
          </div>
        )}
      </div>
    </DialogShell>
  );
}

function PlanRestore({ changed, editable, onRestore }: { changed: boolean; editable: boolean; onRestore: () => void }): JSX.Element | null {
  if (!changed || !editable) return null;
  return <button type="button" className="posnav__btn posnav__btn--sm" onClick={onRestore}>Restore default</button>;
}

function PlanReasonRow({ planKey, id }: { planKey: EsqPlanKey; id: string }): JSX.Element | null {
  const { esq, editable, mutateEsq } = useEsqWorkbook();
  if (!planChanged(esq, planKey)) return null;
  const reason = planReason(esq, planKey);
  return (
    <FormRow label="Reason for change" htmlFor={id} top>
      <WorkbookTextarea
        id={id}
        className="posfield__textarea"
        rows={2}
        fitContent
        aria-invalid={reason.trim().length === 0}
        value={reason}
        disabled={!editable}
        onChange={(event) => { const text = event.target.value; if (editable) mutateEsq((draft) => withPlanReason(draft, planKey, text)); }}
      />
      {reason.trim().length === 0 && <span className="esq-form__error" role="alert">Reason required</span>}
    </FormRow>
  );
}

function PlanCard(): JSX.Element {
  const { esq, editable, mutateEsq, upstream } = useEsqWorkbook();
  const fieldId = useId();
  const values = planValues(esq);
  const plan: EsqQuantificationPlan = esq.quantificationPlan ?? {};
  const ieId = esq.linkedWorkbooks?.IE;
  const ieModules = esqIeModules(upstream.ie);
  const modules = plan.modulesPerPlant;
  const modulesLinked = modules?.link !== undefined;
  const modulesTypedOver = !modulesLinked && ieId !== undefined && ieModules !== undefined && modules !== undefined;
  const ieName = ieId === undefined ? undefined : linkedWorkbookLabel(ieId, upstream.options.IE);
  const riId = esq.linkedWorkbooks?.RI;
  const riFloor = esqRiFloor(upstream.ri, modules?.value);
  const floor = plan.reportingFloorPerYear;
  const floorLinked = floor?.link !== undefined;
  const floorFromRi = riId !== undefined && (floorLinked || riFloor !== undefined);
  const riName = riId === undefined ? undefined : linkedWorkbookLabel(riId, upstream.options.RI);
  const multiIncluded = esq.modelIntegration.multiReactorSequencesIncluded;
  const multiBasis = esq.modelIntegration.multiReactorInclusionBasis ?? "";

  function patchPlan(fields: (current: EsqQuantificationPlan) => EsqQuantificationPlan): void {
    if (!editable) return;
    mutateEsq((draft) => withPlan(draft, fields(draft.quantificationPlan ?? {})));
  }
  function restore(key: EsqPlanKey): void {
    if (!editable) return;
    mutateEsq((draft) => withPlanDefault(draft, key));
  }
  function onStateWeighting(value: EsqStateWeighting): void {
    patchPlan((current) => ({ ...current, stateWeighting: value === ESQ_PLAN_DEFAULTS.stateWeighting ? undefined : { value, reason: current.stateWeighting?.reason } }));
  }
  function onReportingFloor(text: string): void {
    const value = Number(text);
    if (text.trim().length === 0 || !Number.isFinite(value)) return;
    patchPlan((current) => {
      const reason = current.reportingFloorPerYear?.reason;
      if (floorFromRi) return { ...current, reportingFloorPerYear: { value, reason: reason ?? "" } };
      return { ...current, reportingFloorPerYear: value === ESQ_PLAN_DEFAULTS.reportingFloorPerYear ? undefined : { value, reason } };
    });
  }
  function onFloorSource(value: string): void {
    if (value === "linked") {
      patchPlan((current) => {
        const { reportingFloorPerYear: _typed, ...rest } = current;
        return rest;
      });
      return;
    }
    patchPlan((current) => ({ ...current, reportingFloorPerYear: { value: current.reportingFloorPerYear?.value ?? values.reportingFloorPerYear, reason: "" } }));
  }
  function onConvergence(text: string): void {
    const value = Number(text);
    if (text.trim().length === 0 || !Number.isFinite(value)) return;
    patchPlan((current) => ({ ...current, convergenceStepPercent: value === ESQ_PLAN_DEFAULTS.convergenceStepPercent ? undefined : { value, reason: current.convergenceStepPercent?.reason } }));
  }
  function onModulesSource(value: string): void {
    if (value === "linked") {
      patchPlan((current) => {
        const { modulesPerPlant: _typed, ...rest } = current;
        return rest;
      });
      return;
    }
    patchPlan((current) => (current.modulesPerPlant === undefined ? current : { ...current, modulesPerPlant: { value: current.modulesPerPlant.value, reason: "" } }));
  }
  function onModulesTyped(text: string): void {
    const value = Number(text);
    if (text.trim().length === 0) {
      patchPlan((current) => ({ ...current, modulesPerPlant: undefined }));
      return;
    }
    if (Number.isInteger(value) && value >= 1) patchPlan((current) => ({ ...current, modulesPerPlant: current.modulesPerPlant?.reason === undefined ? { value } : { value, reason: current.modulesPerPlant.reason } }));
  }
  function onModulesReason(text: string): void {
    patchPlan((current) => (current.modulesPerPlant === undefined ? current : { ...current, modulesPerPlant: { ...current.modulesPerPlant, reason: text } }));
  }
  function onMultiReactor(value: string): void {
    if (!editable) return;
    mutateEsq((draft) => ({ ...draft, modelIntegration: { ...draft.modelIntegration, multiReactorSequencesIncluded: value === "included" } }));
  }
  function onMultiBasis(text: string): void {
    if (!editable) return;
    mutateEsq((draft) => ({ ...draft, modelIntegration: { ...draft.modelIntegration, multiReactorInclusionBasis: text } }));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Quantification plan" level={3} /></div>
      <div className="esq-form esq-form--card">
        <FormRow label="State weighting" htmlFor={`${fieldId}-weighting`}>
          <select id={`${fieldId}-weighting`} className="posfield__select" value={values.stateWeighting} disabled={!editable} onChange={(event) => onStateWeighting(event.target.value === "TYPED_SHARES" ? "TYPED_SHARES" : "POS_HOURS")}>
            {STATE_WEIGHTING_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
          <PlanRestore changed={planChanged(esq, "stateWeighting")} editable={editable} onRestore={() => restore("stateWeighting")} />
        </FormRow>
        <PlanReasonRow planKey="stateWeighting" id={`${fieldId}-weighting-reason`} />
        <FormRow label="Modules per plant" htmlFor={`${fieldId}-modules`}>
          {modulesLinked ? (
            <span id={`${fieldId}-modules`} className="posmono esq-form__value">{modules?.value}</span>
          ) : (
            <WorkbookInput id={`${fieldId}-modules`} className="posfield__input posmono esq-form__number" type="number" min="1" step="1" value={modules?.value ?? ""} disabled={!editable}
              onChange={(event) => onModulesTyped(event.target.value)} />
          )}
          {ieId !== undefined && (modulesLinked || ieModules !== undefined) ? (
            <select className="posfield__select" aria-label="Modules per plant from" value={modulesLinked ? "linked" : "typed"} disabled={!editable} onChange={(event) => onModulesSource(event.target.value)}>
              <option value="linked">IE · {ieName}</option>
              <option value="typed">Typed in ESQ</option>
            </select>
          ) : (
            <span className="esq-form__unit">Typed</span>
          )}
          {modules === undefined && <span className="esq-form__error" role="alert">Required</span>}
        </FormRow>
        {modulesTypedOver && (
          <FormRow label="Reason" htmlFor={`${fieldId}-modules-reason`} top>
            <WorkbookTextarea id={`${fieldId}-modules-reason`} className="posfield__textarea" rows={2} fitContent aria-invalid={(modules.reason ?? "").trim().length === 0} value={modules.reason ?? ""} disabled={!editable}
              onChange={(event) => onModulesReason(event.target.value)} />
            {(modules.reason ?? "").trim().length === 0 && <span className="esq-form__error" role="alert">Reason required</span>}
          </FormRow>
        )}
        <FormRow label="Sequences with several reactors" htmlFor={`${fieldId}-multi`}>
          <select id={`${fieldId}-multi`} className="posfield__select" value={multiIncluded ? "included" : "excluded"} disabled={!editable} onChange={(event) => onMultiReactor(event.target.value)}>
            <option value="included">Included</option>
            <option value="excluded">Not in scope</option>
          </select>
        </FormRow>
        <FormRow label="Basis" htmlFor={`${fieldId}-multi-basis`} top>
          <WorkbookTextarea id={`${fieldId}-multi-basis`} className="posfield__textarea" rows={2} fitContent value={multiBasis} disabled={!editable} onChange={(event) => onMultiBasis(event.target.value)} />
          {!multiIncluded && multiBasis.trim().length === 0 && <span className="esq-form__error" role="alert">Basis required</span>}
        </FormRow>
        <FormRow label="Reporting floor" htmlFor={`${fieldId}-floor`}>
          {floorLinked ? (
            <span id={`${fieldId}-floor`} className="posmono esq-form__value">{sciText(values.reportingFloorPerYear)}</span>
          ) : (
            <WorkbookInput id={`${fieldId}-floor`} className="posfield__input posmono esq-form__number" type="number" step="any" min="0" value={values.reportingFloorPerYear} disabled={!editable}
              onChange={(event) => onReportingFloor(event.target.value)} />
          )}
          <span className="esq-form__unit">per reactor-year</span>
          {floorFromRi && (
            <select className="posfield__select" aria-label="Reporting floor from" value={floorLinked ? "linked" : "typed"} disabled={!editable} onChange={(event) => onFloorSource(event.target.value)}>
              <option value="linked">RI · {riName}</option>
              <option value="typed">Typed in ESQ</option>
            </select>
          )}
          {!floorFromRi && <PlanRestore changed={planChanged(esq, "reportingFloorPerYear")} editable={editable} onRestore={() => restore("reportingFloorPerYear")} />}
          {!(values.reportingFloorPerYear > 0) && <span className="esq-form__error" role="alert">Enter a value above zero</span>}
        </FormRow>
        <PlanReasonRow planKey="reportingFloorPerYear" id={`${fieldId}-floor-reason`} />
        <FormRow label="Convergence step" htmlFor={`${fieldId}-convergence`}>
          <WorkbookInput id={`${fieldId}-convergence`} className="posfield__input posmono esq-form__number" type="number" step="any" min="0" max="100" value={values.convergenceStepPercent} disabled={!editable}
            onChange={(event) => onConvergence(event.target.value)} />
          <span className="esq-form__unit">% per decade</span>
          <PlanRestore changed={planChanged(esq, "convergenceStepPercent")} editable={editable} onRestore={() => restore("convergenceStepPercent")} />
          {!(values.convergenceStepPercent > 0 && values.convergenceStepPercent < 100) && <span className="esq-form__error" role="alert">Enter a value between 0 and 100</span>}
        </FormRow>
        <PlanReasonRow planKey="convergenceStepPercent" id={`${fieldId}-convergence-reason`} />
      </div>
    </div>
  );
}

function EsqScopeScreen({ linkRequest = null, onBackToModel }: {
  linkRequest?: EsqLinkRequest | null;
  onBackToModel?: () => void;
}): JSX.Element {
  const [dialog, setDialog] = useState<EsqScopeAspect | null>(null);

  return (
    <>
      <EsqSourcesCard request={linkRequest} {...(onBackToModel === undefined ? {} : { onBack: onBackToModel })} />

      <CoverageTable onEdit={setDialog} />

      <PlanCard />

      {dialog !== null && <CoverageDialog aspect={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

export { EsqScopeScreen };
