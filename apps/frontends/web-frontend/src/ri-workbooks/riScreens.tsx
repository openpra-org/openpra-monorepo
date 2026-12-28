import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { WorkbookInput, WorkbookTextarea } from "../workbooks/commitOnDeactivateFields";
import { RiSignButton } from "./riSignButton";
import { importedSections } from "interfaces-mef-types/technical-element-handoff";
import { withEndStateCatalog } from "interfaces-mef-types/es/es-end-states";
import { type EventSequenceAnalysis } from "interfaces-mef-types/es/event-sequence-analysis";
import { type EventSequenceQuantification } from "interfaces-mef-types/esq/event-sequence-quantification";
import { COUNT_VIEW, TEXT_VIEW, jsonView, useWorkbookView } from "../workbooks/workbookViewMemory";
import { Fragment, JSX, type ReactNode, type RefObject, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import {
  PUBLISHED_REPORTING_FLOORS,
  PUBLISHED_RI_CRITERIA,
  type ConsequenceMeasure,
  type RiConsequenceStats,
  type RiInputConsequence,
  type RiInputFamily,
  type RiInputSequence,
  type RiskIntegration,
  type RiAbsoluteCriteria,
  type RiResolvedAbsoluteCriteria,
  type RiCumulativeTarget,
  type RiFcAnchor,
  type RiLinkedWorkbooks,
  type RiRelativeCriteria,
  type RiStatistic,
} from "interfaces-mef-types/ri/risk-integration";
import { type RcMetricQuantity } from "interfaces-mef-types/rc/metrics";
import { EndState } from "interfaces-mef-types/core/events";
import { rcOrdinal } from "interfaces-shared-types/rc-workbooks/metrics";
import { DrawerHead } from "./riFields";
import { RiTabs, sciText, shareText } from "./riShared";
import { useRiWorkbook, type RiUpstream } from "./riWorkbookContext";
import { loadLinkedEsqUncertainty } from "./riWorkbookApi";
import { chainCategories, chainResult, riChain } from "./riChain";
import {
  APPLICATION_TYPES,
  CUMULATIVE_TARGET_SPECS,
  FC_ANCHOR_SPECS,
  MEASURE_ROLE_SPECS,
  NEI_SET_LABEL,
  CRITERIA_SET_SHORT,
  REPORTING_FLOOR_LABEL,
  REPORTING_FLOOR_SOURCE,
  TYPED_RESULTS_LABEL,
  RELATIVE_CRITERIA_SPECS,
  RELATIVE_SET_LABEL,
  RI_CRITERIA_SPECS,
  RI_CRITERIA_SUBTABS,
  RI_LINK_CODES,
  RI_LINK_ROUTES,
  RI_SOURCE_SECTIONS,
  RI_STATISTICS,
  RI_STATISTIC_SHORT,
  exampleLinkLabel,
  type AppTypeId,
  type RiCriteriaSubTab,
  type RiCriterionSpec,
  type RiLinkCode,
  type RiNumberFormat,
} from "./riViewData";
import {
  anchorChanged,
  appTypeFromMef,
  fcFamilies,
  targetAnchors,
  exceedanceCurve,
  withSequenceRenamed,
  riInputProblems,
  resultKey,
  sequenceCodeFree,
  withTypedFamilyAdded,
  withFamilyPatched,
  withFamilyFrequency,
  withFamilyRemoved,
  withTypedSequenceAdded,
  withSequencePatched,
  withSequenceShare,
  withSequenceRemoved,
  withTypedResult,
  type RiInputProblem,
  remPerUnit,
  measureUnitOf,
  statsInUnit,
  withRoleUnit,
  withMeasureUnit,
  plantTotals,
  causesOf,
  sampledFrequencies,
  uncertaintyCauses,
  causeScales,
  sensitivityCauses,
  sensitivityRows,
  caseRows,
  familyBasicEvents,
  withBasicEventAdded,
  withBasicEventPatched,
  withBasicEventRemoved,
  importanceFamilyOf,
  withImportanceAdded,
  withImportanceEdited,
  importanceInFamily,
  importanceWithValue,
  withImportanceRemoved,
  type RiBreakdownId,
  type RiCause,
  type RiCausePart,
  type RiCaseRow,
  type RiSampledFrequencies,
  type RiSensitivityRow,
  type RiUncertaintyCause,
  type RiUncertaintyCauseId,
  type RiCurvePoint,
  type RiPlantTotal,
  type RiFcFamily,
  type RiFamilyCategory,
  applicationContextOf,
  measureNameFree,
  measureSourceOf,
  measuresInUse,
  rcMetricsToAdd,
  roleMeasureOf,
  roleRcMetrics,
  withMeasureRemoved,
  withMeasureRenamed,
  withRcMeasureAdded,
  withRoleResultsFrom,
  withTypedMeasureAdded,
  withFrequencyFloor,
  withFrequencyJustification,
  criteriaIssues,
  criteriaSetOf,
  nextAnchor,
  nextCriterion,
  nextTarget,
  targetChanged,
  withAbsoluteCriteria,
  withAbsoluteField,
  withRelativeCriteria,
  withRelativeField,
  applicationCriteriaReview,
  reportingFloorIssue,
} from "./riSelectors";
import { loadRiLinkReplacement, riRowsReplacedByLink } from "./riLinkedData";

interface RiDrawerContext {
  kind: "criteria";
  id: string;
}

// ─── Log-scale helpers for the plots ───────────────────────────────────────
function log10(v: number): number {
  return Math.log(v) / Math.LN10;
}
function scaleLog(v: number, min: number, max: number, lo: number, hi: number): number {
  const t = (log10(v) - log10(min)) / (log10(max) - log10(min));
  return lo + t * (hi - lo);
}
function expTick(p: number): string {
  return `1E${p < 0 ? "" : "+"}${p}`;
}

// ─── 01 — Application (HLR-RI-A) ───────────────────────────────────────────
function withLinkedWorkbook(ri: RiskIntegration, code: RiLinkCode, id: string): RiskIntegration {
  const context = applicationContextOf(ri);
  const next: RiLinkedWorkbooks = {};
  for (const candidate of RI_LINK_CODES) {
    const value = candidate === code ? id : context.linkedWorkbooks[candidate];
    if (value !== undefined && value.length > 0) next[candidate] = value;
  }
  return { ...ri, applicationContext: { ...context, linkedWorkbooks: next } };
}

function RiSourcesCard(): JSX.Element {
  const { ri, editable, mutateRi, upstream } = useRiWorkbook();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<RiLinkCode | null>(null);
  const [pending, setPending] = useState<{ code: RiLinkCode; workbookId: string } | null>(null);
  const latestMutate = useRef(mutateRi);
  const links = applicationContextOf(ri).linkedWorkbooks;

  useEffect(() => {
    latestMutate.current = mutateRi;
  }, [mutateRi]);

  function applyLink(code: RiLinkCode, id: string, replaces: boolean): void {
    if (!editable) return;
    setFailed(null);
    if (id.length === 0) {
      mutateRi((draft) => withLinkedWorkbook(draft, code, id));
      return;
    }
    setBusy(true);
    loadRiLinkReplacement(code, id)
      .then((replace) => latestMutate.current((draft) => withLinkedWorkbook(replaces ? replace(draft) : draft, code, id)))
      .catch(() => setFailed(code))
      .finally(() => setBusy(false));
  }

  function onLink(code: RiLinkCode, id: string): void {
    if (!editable) return;
    if (id.length > 0 && riRowsReplacedByLink(ri, code) !== undefined) {
      setPending({ code, workbookId: id });
      return;
    }
    setPending(null);
    applyLink(code, id, false);
  }

  function confirmPending(): void {
    if (pending === null) return;
    setPending(null);
    applyLink(pending.code, pending.workbookId, true);
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Sources" level={3} /></div>
      <table className="postable ri-rowtable ri-sources" aria-label="Sources">
        <thead>
          <tr><th>Element</th><th>Workbook</th><th>RI reads</th><th><span className="ri-sr-only">Open</span></th></tr>
        </thead>
        <tbody>
          {RI_LINK_CODES.map((code) => {
            const options = upstream.options[code];
            const linkedId = links[code];
            const linked = options.find((w) => w.id === linkedId);
            const exampleLabel = linkedId === undefined ? undefined : exampleLinkLabel(linkedId);
            const nothingToLink = options.length === 0 && linkedId === undefined;
            const replaced = riRowsReplacedByLink(ri, code);
            const unavailable = failed === code || (upstream.unavailable ?? []).includes(code);
            const waiting = pending !== null && pending.code === code && replaced !== undefined ? pending : null;
            return (
              <Fragment key={code}>
                <tr>
                  <td className="ri-sources__code">{code}</td>
                  <td>
                    <select
                      className="posfield__select"
                      aria-label={`${code} workbook`}
                      value={linkedId ?? ""}
                      disabled={!editable || nothingToLink || busy}
                      onChange={(e) => onLink(code, e.target.value)}
                    >
                      <option value="">{nothingToLink ? `No ${code} workbooks in this project` : "Not linked"}</option>
                      {exampleLabel !== undefined && linkedId !== undefined && <option value={linkedId}>{exampleLabel}</option>}
                      {options.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                      {linkedId !== undefined && linked === undefined && exampleLabel === undefined && <option value={linkedId}>{`${code} workbook not in this project`}</option>}
                    </select>
                    {unavailable && <span className="ricriteria__error" role="alert">Linked workbook unavailable</span>}
                  </td>
                  <td className="ri-sources__reads">
                    {importedSections("RI", code).filter((section) => RI_SOURCE_SECTIONS[code].includes(section.key)).map((section) => <span key={section.key} className="wbhandoff__chip posmono">{section.name}</span>)}
                  </td>
                  <td className="ri-sources__open">
                    {linked !== undefined && <a className="posnav__btn posnav__btn--sm" href={`${RI_LINK_ROUTES[code]}/${linked.id}`} target="_blank" rel="noopener noreferrer">Open</a>}
                  </td>
                </tr>
                {waiting !== null && (
                  <tr className="ri-sources__confirm">
                    <td colSpan={4}>
                      <div className="ri-link-confirm" role="group" aria-label="Confirm the link">
                        <span>Linking replaces the {replaced} entered in Step 02.</span>
                        <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" disabled={busy} onClick={confirmPending}>Link {options.find((w) => w.id === waiting.workbookId)?.name ?? code}</button>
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

function DecisionCard({ appType, setAppType, openDrawer }: {
  appType: AppTypeId;
  setAppType: (a: AppTypeId) => void;
  openDrawer: (ctx: RiDrawerContext) => void;
}): JSX.Element {
  const { ri, editable, mutateRi } = useRiWorkbook();
  const review = applicationCriteriaReview(ri, appType);
  const toFix = review.unjustified + review.invalid;
  const status = review.changed === 0 ? "published values" : `${review.changed} ${review.changed === 1 ? "value" : "values"} changed`;

  function onDecisionChange(next: AppTypeId): void {
    if (!editable) return;
    setAppType(next);
    mutateRi((draft) => {
      const context = applicationContextOf(draft);
      return { ...draft, applicationContext: { ...context, applicationType: next === "baseline_risk" ? "BASELINE_RISK" : "FIXED_RISK_TARGET" } };
    });
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Decision" level={3} /></div>
      <div className="ri-handoff__choices">
        {APPLICATION_TYPES.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`ri-choice${a.id === appType ? " ri-choice--active" : ""}`}
            aria-pressed={a.id === appType}
            disabled={!editable}
            onClick={() => onDecisionChange(a.id)}
          >
            {a.name}
          </button>
        ))}
      </div>
      <div className="ri-criteria-line">
        <span className="posfield__label">Criteria</span>
        <span>{CRITERIA_SET_SHORT[appType]}, {status}</span>
        {toFix > 0 && <span className="ri-tone--warn">{toFix} to fix</span>}
        <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => openDrawer({ kind: "criteria", id: appType })}>Edit criteria</button>
      </div>
    </div>
  );
}

interface CriterionRowModel {
  id: string;
  label: string;
  hint?: string;
  value: JSX.Element;
  published: string;
  changed: boolean;
  justification: string;
  issue?: string;
  onJustification: (text: string) => void;
}

function statisticLabel(value: RiStatistic): string {
  return RI_STATISTICS.find((s) => s.id === value)?.label ?? value;
}

function toStatistic(value: string): RiStatistic {
  return RI_STATISTICS.find((s) => s.id === value)?.id ?? "MEAN";
}

function numberText(value: number, format: RiNumberFormat): string {
  return format === "sci" ? sciText(value) : String(value);
}

function numberInputText(value: number, format: RiNumberFormat): string {
  if (format === "plain" || !Number.isFinite(value) || value === 0) return String(value);
  const [mantissa, exponent] = value.toExponential().split("e");
  const power = Number(exponent);
  return power === 0 ? mantissa : `${mantissa}E${power}`;
}

function withUnit(text: string, unit: string): string {
  return unit.length > 0 ? `${text} ${unit}` : text;
}

function CriterionNumber({ label, value, unit, format = "plain", disabled, onCommit }: {
  label: string;
  value: number;
  unit: string;
  format?: RiNumberFormat;
  disabled: boolean;
  onCommit: (value: number) => void;
}): JSX.Element {
  return (
    <span className="ricriteria__value">
      <WorkbookInput className="posfield__input" type="number" step="any" aria-label={label} value={numberInputText(value, format)} disabled={disabled} onChange={(e) => onCommit(Number(e.target.value))} />
      {unit.length > 0 && <span className="ricriteria__unit">{unit}</span>}
    </span>
  );
}

function CriterionStatistic({ label, value, percentilesOnly, disabled, onCommit }: {
  label: string;
  value: RiStatistic;
  percentilesOnly: boolean;
  disabled: boolean;
  onCommit: (value: RiStatistic) => void;
}): JSX.Element {
  const options = percentilesOnly ? RI_STATISTICS.filter((s) => s.id !== "MEAN") : RI_STATISTICS;
  return (
    <select className="posfield__select ricriteria__select" aria-label={label} value={value} disabled={disabled} onChange={(e) => onCommit(toStatistic(e.target.value))}>
      {options.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
    </select>
  );
}

function unbrokenHyphens(text: string): string {
  return text.split("-").join("\u2011");
}

function CriteriaTable({ label, rows, editable }: { label: string; rows: CriterionRowModel[]; editable: boolean }): JSX.Element {
  const fieldId = useId();
  return (
    <table className="postable ricriteria__table" aria-label={label}>
      <thead><tr><th>Criterion</th><th>Value</th></tr></thead>
      <tbody>
        {rows.map((row) => {
          const missing = row.changed && row.justification.trim().length === 0;
          const justificationId = `${fieldId}-${row.id}`;
          return (
            <tr key={row.id}>
              <td><strong>{unbrokenHyphens(row.label)}</strong>{row.hint !== undefined && <span className="ricriteria__hint">{row.hint}</span>}</td>
              <td>
                {row.value}
                {row.issue !== undefined && <span className="ricriteria__error" role="alert">{row.issue}</span>}
                {row.changed && (
                  <div className="ricriteria__changed">
                    <span>Published: {row.published}</span>
                    <div className="ricriteria__justification">
                      <label className="posfield__label" htmlFor={justificationId}>Justification</label>
                      <WorkbookInput
                        id={justificationId}
                        className="posfield__input"
                        aria-invalid={missing}
                        value={row.justification}
                        disabled={!editable}
                        onChange={(e) => row.onJustification(e.target.value)}
                      />
                    </div>
                    {missing && <span className="ricriteria__error" role="alert">Justification required</span>}
                  </div>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function reportingFloorRow(ri: RiskIntegration, editable: boolean, mutateRi: (fn: (draft: RiskIntegration) => RiskIntegration) => void, hint?: string): CriterionRowModel {
  const thresholds = ri.reportingThresholds;
  const published = PUBLISHED_REPORTING_FLOORS.minimumReportingFrequencyPerPlantYear;
  function mutate(fn: (draft: RiskIntegration) => RiskIntegration): void {
    if (editable) mutateRi(fn);
  }
  return {
    id: "minimum-reporting-frequency",
    label: REPORTING_FLOOR_LABEL,
    hint,
    value: <CriterionNumber label={REPORTING_FLOOR_LABEL} value={thresholds.minimumReportingFrequencyPerPlantYear} unit="per plant-year" format="sci" disabled={!editable} onCommit={(v) => mutate((d) => withFrequencyFloor(d, v))} />,
    published: `${sciText(published)} per plant-year`,
    changed: thresholds.minimumReportingFrequencyPerPlantYear !== published,
    justification: thresholds.frequencyJustification ?? "",
    issue: reportingFloorIssue(thresholds),
    onJustification: (text) => mutate((d) => withFrequencyJustification(d, text)),
  };
}

function withPublishedCriteria(ri: RiskIntegration, appType: AppTypeId): RiskIntegration {
  const set = criteriaSetOf(ri);
  const criteriaSet = appType === "baseline_risk"
    ? { ...set, relative: PUBLISHED_RI_CRITERIA.relative }
    : { ...set, absolute: PUBLISHED_RI_CRITERIA.absolute };
  return withFrequencyFloor({ ...ri, criteriaSet }, PUBLISHED_REPORTING_FLOORS.minimumReportingFrequencyPerPlantYear);
}

function CriteriaDocument({ appType }: { appType: AppTypeId }): JSX.Element {
  const { ri, editable, mutateRi } = useRiWorkbook();
  const review = applicationCriteriaReview(ri, appType);
  return (
    <div className="ricriteria__doc">
      <span>{appType === "baseline_risk" ? RELATIVE_SET_LABEL : NEI_SET_LABEL}</span>
      {editable && review.changed > 0 && (
        <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => mutateRi((draft) => withPublishedCriteria(draft, appType))}>Restore published values</button>
      )}
    </div>
  );
}

function AbsoluteCriteria(): JSX.Element {
  const { ri, editable, mutateRi } = useRiWorkbook();
  const [savedSub, setSub] = useWorkbookView<string>("application.criteria.tab", "target", TEXT_VIEW);
  const sub: RiCriteriaSubTab = RI_CRITERIA_SUBTABS.find((t) => t.id === savedSub)?.id ?? "target";
  const tabId = useId();
  const set = criteriaSetOf(ri);
  const a = set.absolute;
  const published = PUBLISHED_RI_CRITERIA.absolute;
  const issues = criteriaIssues(set);
  const dis = !editable;

  function patch(fn: (criteria: RiResolvedAbsoluteCriteria) => RiResolvedAbsoluteCriteria): void {
    if (!editable) return;
    mutateRi((draft) => withAbsoluteCriteria(draft, fn));
  }

  function specRow(spec: RiCriterionSpec): CriterionRowModel {
    if (spec.kind === "number") {
      const key = spec.key;
      const current = a[key];
      return {
        id: key,
        label: spec.label,
        hint: spec.source,
        value: <CriterionNumber label={spec.label} value={current.value} unit={spec.unit} format={spec.format} disabled={dis} onCommit={(v) => patch((x) => withAbsoluteField(x, key, nextCriterion(x[key], v, published[key].value)))} />,
        published: withUnit(numberText(published[key].value, spec.format), spec.unit),
        changed: current.value !== published[key].value,
        justification: current.justification ?? "",
        issue: issues.numbers[key],
        onJustification: (text) => patch((x) => withAbsoluteField(x, key, { ...x[key], justification: text })),
      };
    }
    const key = spec.key;
    const current = a[key];
    return {
      id: key,
      label: spec.label,
      hint: spec.source,
      value: <CriterionStatistic label={spec.label} value={current.value} percentilesOnly={spec.percentilesOnly === true} disabled={dis} onCommit={(v) => patch((x) => withAbsoluteField(x, key, nextCriterion(x[key], v, published[key].value)))} />,
      published: statisticLabel(published[key].value),
      changed: current.value !== published[key].value,
      justification: current.justification ?? "",
      issue: issues.statistics[key],
      onJustification: (text) => patch((x) => withAbsoluteField(x, key, { ...x[key], justification: text })),
    };
  }

  function setAnchor(index: number, next: (anchor: RiFcAnchor) => RiFcAnchor): void {
    patch((x) => ({ ...x, fcAnchors: x.fcAnchors.map((anchor, i) => (i === index ? next(anchor) : anchor)) }));
  }

  const anchorRows: CriterionRowModel[] = a.fcAnchors.map((anchor, index) => {
    const spec = FC_ANCHOR_SPECS[index];
    const label = spec?.label ?? `Anchor ${index + 1}`;
    const pub = published.fcAnchors[index];
    return {
      id: `anchor-${index}`,
      label,
      hint: spec?.source,
      value: (
        <span className="ricriteria__pair">
          <CriterionNumber label={`${label} dose`} value={anchor.doseRem} unit="rem at" disabled={dis} onCommit={(v) => setAnchor(index, (item) => nextAnchor({ ...item, doseRem: v }, index))} />
          <CriterionNumber label={`${label} frequency`} value={anchor.frequencyPerPlantYear} unit="per plant-year" format="sci" disabled={dis} onCommit={(v) => setAnchor(index, (item) => nextAnchor({ ...item, frequencyPerPlantYear: v }, index))} />
        </span>
      ),
      published: pub === undefined ? "—" : `${pub.doseRem} rem at ${sciText(pub.frequencyPerPlantYear)} per plant-year`,
      changed: anchorChanged(anchor, index),
      justification: anchor.justification ?? "",
      issue: issues.anchors[index],
      onJustification: (text) => setAnchor(index, (item) => ({ ...item, justification: text })),
    };
  });

  const targetRows: CriterionRowModel[] = a.cumulativeTargets.map((target) => {
    const spec = CUMULATIVE_TARGET_SPECS[target.id];
    const pub = published.cumulativeTargets.find((t) => t.id === target.id);
    function setTarget(next: (item: RiCumulativeTarget) => RiCumulativeTarget): void {
      patch((x) => ({ ...x, cumulativeTargets: x.cumulativeTargets.map((item) => (item.id === target.id ? next(item) : item)) }));
    }
    return {
      id: target.id,
      label: spec.label,
      hint: `${spec.receptor} · ${spec.source}`,
      value: <CriterionNumber label={`${spec.label} limit`} value={target.limitPerPlantYear} unit="per plant-year" format="sci" disabled={dis} onCommit={(v) => setTarget((item) => nextTarget({ ...item, limitPerPlantYear: v }))} />,
      published: pub === undefined ? "—" : `${sciText(pub.limitPerPlantYear)} per plant-year`,
      changed: targetChanged(target),
      justification: target.justification ?? "",
      issue: issues.targets[target.id],
      onJustification: (text) => setTarget((item) => ({ ...item, justification: text })),
    };
  });

  const specRows = RI_CRITERIA_SPECS[sub].map(specRow);
  const rows = sub === "target"
    ? [...anchorRows, ...specRows]
    : sub === "cumulative"
      ? [...targetRows, ...specRows]
      : sub === "categories" ? [...specRows, reportingFloorRow(ri, editable, mutateRi, REPORTING_FLOOR_SOURCE)] : specRows;
  const subLabel = RI_CRITERIA_SUBTABS.find((t) => t.id === sub)?.label ?? "";

  return (
    <div className="ricriteria__split">
      <div className="ricriteria__side">
        <RiTabs label="Criteria set sections" tabs={RI_CRITERIA_SUBTABS} active={sub} onChange={setSub} idBase={tabId} className="ri-subtabs" />
        <div role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-${sub}`} tabIndex={0}>
          <CriteriaTable label={subLabel} rows={rows} editable={editable} />
        </div>
      </div>
      <div className="ricriteria__side">
        <FcTargetPreview criteria={a} />
      </div>
    </div>
  );
}

function RelativeCriteria(): JSX.Element {
  const { ri, editable, mutateRi } = useRiWorkbook();
  const set = criteriaSetOf(ri);
  const r = set.relative;
  const published = PUBLISHED_RI_CRITERIA.relative;
  const issues = criteriaIssues(set);

  function patch(fn: (criteria: RiRelativeCriteria) => RiRelativeCriteria): void {
    if (!editable) return;
    mutateRi((draft) => withRelativeCriteria(draft, fn));
  }

  const rows: CriterionRowModel[] = RELATIVE_CRITERIA_SPECS.map((spec) => {
    const key = spec.key;
    const current = r[key];
    return {
      id: key,
      label: spec.label,
      value: <CriterionNumber label={spec.label} value={current.value} unit={spec.unit} disabled={!editable} onCommit={(v) => patch((x) => withRelativeField(x, key, nextCriterion(x[key], v, published[key].value)))} />,
      published: withUnit(String(published[key].value), spec.unit),
      changed: current.value !== published[key].value,
      justification: current.justification ?? "",
      issue: issues.relative[key],
      onJustification: (text) => patch((x) => withRelativeField(x, key, { ...x[key], justification: text })),
    };
  });

  return <CriteriaTable label="Relative criteria" rows={[...rows, reportingFloorRow(ri, editable, mutateRi)]} editable={editable} />;
}

interface FcPoint {
  dose: number;
  freq: number;
}

function doseOnTarget(line: FcPoint[], freq: number, fallback: number): number {
  for (let i = 0; i + 1 < line.length; i += 1) {
    const a = line[i];
    const b = line[i + 1];
    if (freq > Math.max(a.freq, b.freq) || freq < Math.min(a.freq, b.freq)) continue;
    if (a.freq === b.freq) return a.dose;
    const t = (log10(freq) - log10(a.freq)) / (log10(b.freq) - log10(a.freq));
    return Math.pow(10, log10(a.dose) + t * (log10(b.dose) - log10(a.dose)));
  }
  const head = line[0];
  return head !== undefined && freq > head.freq ? head.dose : fallback;
}

function FcTargetPreview({ criteria }: { criteria: RiAbsoluteCriteria }): JSX.Element {
  const clipId = `ri-fc-clip-${useId().split(":").join("")}`;
  const anchors = criteria.fcAnchors.filter((p) => p.doseRem > 0 && p.frequencyPerPlantYear > 0);
  const share = criteria.lbeTargetPercent.value / 100;
  const floorRem = criteria.lbeDoseFloorMrem.value / 1000;
  const bands = [
    { label: "AOO", lower: criteria.aooLowerPerPlantYear.value },
    { label: "DBE", lower: criteria.dbeLowerPerPlantYear.value },
    { label: "BDBE", lower: criteria.bdbeLowerPerPlantYear.value },
  ].filter((b) => b.lower > 0);
  const first = anchors[0];
  const second = anchors[1];
  const last = anchors[anchors.length - 1];
  if (first === undefined || second === undefined || last === undefined) {
    return <p className="posmuted">Enter at least two anchors above zero to draw the target.</p>;
  }

  const W = 560;
  const H = 420;
  const x0 = 58;
  const x1 = 544;
  const yTop = 14;
  const yBot = 370;
  const xLoExp = Math.floor(log10(Math.min(first.doseRem, floorRem > 0 ? floorRem : first.doseRem)));
  const xHiExp = Math.ceil(log10(last.doseRem)) + 1;
  const yHiExp = Math.ceil(log10(first.frequencyPerPlantYear)) + 1;
  const yLoExp = Math.floor(log10(Math.min(last.frequencyPerPlantYear, ...bands.map((b) => b.lower))));
  const xMin = Math.pow(10, xLoExp);
  const xMax = Math.pow(10, xHiExp);
  const yMin = Math.pow(10, yLoExp);
  const yMax = Math.pow(10, yHiExp);
  const mx = (d: number): number => scaleLog(d, xMin, xMax, x0, x1);
  const my = (f: number): number => scaleLog(f, yMin, yMax, yBot, yTop);

  const lx1 = log10(first.doseRem);
  const ly1 = log10(first.frequencyPerPlantYear);
  const run = log10(second.doseRem) - lx1;
  const slope = run === 0 ? 0 : (log10(second.frequencyPerPlantYear) - ly1) / run;
  const head: FcPoint[] = [];
  if (slope < 0) {
    const xAtTop = lx1 + (yHiExp - ly1) / slope;
    head.push(xAtTop >= xLoExp
      ? { dose: Math.pow(10, xAtTop), freq: yMax }
      : { dose: xMin, freq: Math.pow(10, ly1 + slope * (xLoExp - lx1)) });
  }
  const target: FcPoint[] = [...head, ...anchors.map((p) => ({ dose: p.doseRem, freq: p.frequencyPerPlantYear })), { dose: xMax, freq: last.frequencyPerPlantYear }];
  const lowered = target.map((p) => ({ dose: p.dose, freq: p.freq * share }));
  const points = (list: FcPoint[]): string => list.map((p) => `${mx(p.dose)},${my(p.freq)}`).join(" ");
  const xTicks: number[] = [];
  for (let e = xLoExp; e <= xHiExp; e += 1) xTicks.push(e);
  const yTicks: number[] = [];
  for (let e = yLoExp; e <= yHiExp; e += 1) yTicks.push(e);
  const labelX = Math.max(x0 + 6, (floorRem > 0 ? mx(floorRem) : x0) + 6);
  const boundLines = bands.map((b) => ({
    label: b.label,
    y: my(b.lower),
    xEnd: mx(Math.min(xMax, Math.max(xMin, doseOnTarget(target, b.lower, xMax)))),
  }));
  const extraTicks = bands.map((b) => b.lower).filter((v) => {
    const e = log10(v);
    if (Math.abs(e - Math.round(e)) < 1e-9) return false;
    return Math.abs(my(v) - my(Math.pow(10, Math.floor(e)))) >= 11 && Math.abs(my(v) - my(Math.pow(10, Math.ceil(e)))) >= 11;
  });

  return (
    <>
      <div className="rifc__legend rifc__legend--top">
        <div className="rifc__legend-item"><span className="rifc__legend-line rifc__legend-line--target" />F-C target</div>
        <div className="rifc__legend-item"><span className="rifc__legend-line rifc__legend-line--share" />{criteria.lbeTargetPercent.value}% of the target</div>
        <div className="rifc__legend-item"><span className="rifc__legend-line rifc__legend-line--floor" />{criteria.lbeDoseFloorMrem.value} mrem dose floor</div>
        <div className="rifc__legend-item"><span className="rifc__legend-line rifc__legend-line--band" />Category bounds</div>
      </div>
      <div className="rifc__center">
        <div className="rifc__plot">
          <svg className="rifc__svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Frequency-consequence target preview">
            <defs><clipPath id={clipId}><rect x={x0} y={yTop} width={x1 - x0} height={yBot - yTop} /></clipPath></defs>
            {xTicks.map((p) => (<line key={`gx${p}`} className="rifc__grid" x1={mx(Math.pow(10, p))} y1={yTop} x2={mx(Math.pow(10, p))} y2={yBot} />))}
            {yTicks.map((p) => (<line key={`gy${p}`} className="rifc__grid" x1={x0} y1={my(Math.pow(10, p))} x2={x1} y2={my(Math.pow(10, p))} />))}
            {boundLines.map((b) => (<line key={`band${b.label}`} className="rifc__fc-band" x1={x0} y1={b.y} x2={b.xEnd} y2={b.y} />))}
            {boundLines.map((b) => (<text key={`bandlab${b.label}`} className="rifc__fc-bandlab" x={labelX} y={b.y - 5}>{b.label}</text>))}
            <g clipPath={`url(#${clipId})`}>
              <polyline className="rifc__fc-share" points={points(lowered)} />
              <polyline className="rifc__fc-target" points={points(target)} />
              {floorRem > 0 && <line className="rifc__fc-floor" x1={mx(floorRem)} y1={yTop} x2={mx(floorRem)} y2={yBot} />}
            </g>
            <line className="rifc__axis" x1={x0} y1={yTop} x2={x0} y2={yBot} />
            <line className="rifc__axis" x1={x0} y1={yBot} x2={x1} y2={yBot} />
            {xTicks.map((p) => (<text key={`tx${p}`} className="rifc__lab" x={mx(Math.pow(10, p))} y={yBot + 14} textAnchor="middle">{expTick(p)}</text>))}
            {yTicks.map((p) => (<text key={`ty${p}`} className="rifc__lab" x={x0 - 6} y={my(Math.pow(10, p)) + 3} textAnchor="end">{expTick(p)}</text>))}
            {extraTicks.map((v) => (<text key={`tyx${v}`} className="rifc__lab" x={x0 - 6} y={my(v) + 3} textAnchor="end">{sciText(v)}</text>))}
            <text className="rifc__axlab" x={(x0 + x1) / 2} y={H - 8} textAnchor="middle">30-day TEDE at the EAB (rem)</text>
            <text className="rifc__axlab" x={-((yTop + yBot) / 2)} y={14} textAnchor="middle" transform="rotate(-90 0 0)">Frequency (per plant-year)</text>
            {anchors.map((p, i) => (
              <circle key={`anchor${i}`} className="rifc__fc-anchor" cx={mx(p.doseRem)} cy={my(p.frequencyPerPlantYear)} r={4.5}>
                <title>{`${p.doseRem} rem at ${sciText(p.frequencyPerPlantYear)} per plant-year`}</title>
              </circle>
            ))}
          </svg>
        </div>
      </div>
    </>
  );
}

function CriteriaDrawer({ onClose }: { onClose: () => void }): JSX.Element {
  const { ri } = useRiWorkbook();
  const appType = appTypeFromMef(ri);
  return (
    <>
      <DrawerHead title="Criteria" onClose={onClose} />
      <div className="modal__body ri-criteria-window">
        <CriteriaDocument appType={appType} />
        {appType === "baseline_risk" ? <RelativeCriteria /> : <AbsoluteCriteria />}
      </div>
      <FormFoot onClose={onClose} />
    </>
  );
}

function measureLabel(name: string): string {
  return name.trim().length > 0 ? name : "Unnamed measure";
}

function MeasureUnit({ measure, label, onCommit }: { measure: ConsequenceMeasure; label: string; onCommit: (unit: string) => void }): JSX.Element {
  const { ri, editable, upstream } = useRiWorkbook();
  const { choices, unit } = measureUnitOf(ri, measure, upstream.rc);
  if (choices.length === 0) return <>{unit}</>;
  return (
    <select className="posfield__select" aria-label={`Unit of ${label}`} value={unit} disabled={!editable} onChange={(e) => onCommit(e.target.value)}>
      {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
    </select>
  );
}

function LicensingMeasures(): JSX.Element {
  const { ri, editable, mutateRi, upstream } = useRiWorkbook();
  const measures = ri.scopeDefinition.consequenceMeasures;
  return (
    <div className="rimeasures__table-wrap">
      <table className="postable ri-rowtable rimeasures__table rimeasures__table--roles" aria-label="Consequence measures">
        <thead><tr><th>Used for</th><th>Results from</th><th>Unit</th></tr></thead>
        <tbody>
          {MEASURE_ROLE_SPECS.map((role) => {
            const measure = roleMeasureOf(measures, role);
            const source = measureSourceOf(measure, upstream.rc);
            const metrics = roleRcMetrics(ri, role, upstream.rc);
            return (
              <tr key={role.id}>
                <td>{role.label}</td>
                <td>
                  {metrics.length === 0 ? TYPED_RESULTS_LABEL : (
                    <select
                      className="posfield__select"
                      aria-label={`${role.label} results from`}
                      value={source.kind === "RC" ? source.metric.id : ""}
                      disabled={!editable}
                      onChange={(e) => {
                        const metricId = e.target.value;
                        mutateRi((draft) => withRoleResultsFrom(draft, role, metricId.length === 0 ? { kind: "TYPED" } : { kind: "RC", metricId }));
                      }}
                    >
                      {metrics.map((m) => <option key={m.id} value={m.id}>{m.name} · RC</option>)}
                      <option value="">{TYPED_RESULTS_LABEL}</option>
                    </select>
                  )}
                </td>
                <td><MeasureUnit measure={measure} label={role.label} onCommit={(unit) => mutateRi((draft) => withRoleUnit(draft, role, unit))} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RankingMeasures(): JSX.Element {
  const { ri, editable, mutateRi, upstream } = useRiWorkbook();
  const measures = ri.scopeDefinition.consequenceMeasures;
  const metrics = rcMetricsToAdd(ri, upstream.rc);
  const [choice, setChoice] = useState("");
  const [rejected, setRejected] = useState(0);
  const [savedPage, setPage] = useWorkbookView("application.measures.page", 0, COUNT_VIEW);
  const addId = useId();
  const picked = metrics.some((m) => m.id === choice) ? choice : "";
  const total = measures.length;
  const paged = total > INPUT_PAGE;
  const page = Math.min(savedPage, pageCount(total) - 1);
  const first = page * INPUT_PAGE;

  function add(): void {
    if (!editable) return;
    const metric = metrics.find((m) => m.id === picked);
    mutateRi((draft) => (metric === undefined ? withTypedMeasureAdded(draft) : withRcMeasureAdded(draft, metric)));
    setPage(Math.floor(total / INPUT_PAGE));
  }
  function rename(index: number, name: string): void {
    if (!editable) return;
    if (!measureNameFree(measures, index, name)) {
      setRejected((count) => count + 1);
      return;
    }
    mutateRi((draft) => withMeasureRenamed(draft, index, name));
  }

  return (
    <>
      {total === 0 ? (
        <p className="posmuted">No consequence measures yet.</p>
      ) : (
        <div className="rimeasures__table-wrap">
          <table className="postable ri-rowtable rimeasures__table rimeasures__table--list" aria-label="Consequence measures">
            <thead><tr><th>Measure</th><th>Results from</th><th>Unit</th><th aria-label="Remove" /></tr></thead>
            <tbody>
              {pageRows(measures, page).map((m, offset) => {
                const index = first + offset;
                const typed = measureSourceOf(m, upstream.rc).kind === "TYPED";
                const name = measureLabel(m.name);
                return (
                  <tr key={index}>
                    <td>
                      {typed ? (
                        <WorkbookInput
                          key={`${m.name}:${rejected}`}
                          className="posfield__input"
                          aria-label={`Name of measure ${index + 1}`}
                          value={m.name}
                          disabled={!editable}
                          onChange={(e) => rename(index, e.target.value)}
                        />
                      ) : name}
                    </td>
                    <td>{typed ? TYPED_RESULTS_LABEL : "RC"}</td>
                    <td><MeasureUnit measure={m} label={name} onCommit={(unit) => mutateRi((draft) => withMeasureUnit(draft, index, unit))} /></td>
                    <td className="rimeasures__remove">
                      {editable && <RiSignButton sign="minus" label={`Remove ${name}`} onClick={() => mutateRi((draft) => withMeasureRemoved(draft, index))} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {(editable || paged) && (
        <div className="rimeasures__add">
          {editable && (
            <>
              <label htmlFor={addId}>Measure to add</label>
              <select id={addId} className="posfield__select" value={picked} onChange={(e) => setChoice(e.target.value)}>
                <option value="">Typed measure</option>
                {metrics.map((m) => <option key={m.id} value={m.id}>{m.name} · RC</option>)}
              </select>
              <RiSignButton sign="plus" label="Add measure" onClick={add} />
            </>
          )}
          {paged && (
            <div className="rimeasures__pages">
              <span className="ri-inputs__count">{`${first + 1} to ${Math.min(first + INPUT_PAGE, total)} of ${total} measures`}</span>
              <button type="button" className="posnav__btn posnav__btn--sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <button type="button" className="posnav__btn posnav__btn--sm" disabled={page >= pageCount(total) - 1} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function MeasuresCard({ appType }: { appType: AppTypeId }): JSX.Element {
  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Consequence measures" level={3} /></div>
      {appType === "baseline_risk" ? <RankingMeasures /> : <LicensingMeasures />}
    </div>
  );
}

function FormFoot({ onClose, children }: { onClose: () => void; children?: ReactNode }): JSX.Element {
  return (
    <div className="modal__foot ri-form__foot">
      {children}
      <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary ri-form__done" onClick={onClose}>Done</button>
    </div>
  );
}

function ApplicationScreen({ appType, setAppType, openDrawer }: {
  appType: AppTypeId;
  setAppType: (a: AppTypeId) => void;
  openDrawer: (ctx: RiDrawerContext) => void;
}): JSX.Element {
  return (
    <div className="ri-step ri-step--page">
      <RiSourcesCard />
      <DecisionCard appType={appType} setAppType={setAppType} openDrawer={openDrawer} />
      <MeasuresCard appType={appType} />
    </div>
  );
}

const INPUT_PAGE = 10;

const DOSE_100_MREM_SV = 0.001;

const NO_RELEASE = "No release";

const HAZARD_PIECES = ["Internal flood", "Internal fire", "Seismic", "High winds", "External flood", "Other hazards"];

type FrequencyKey = "mean" | "p05" | "p50" | "p95";

const FREQUENCY_COLUMNS: { key: FrequencyKey; label: string }[] = [
  { key: "mean", label: "Mean" },
  { key: "p05", label: "5th" },
  { key: "p50", label: "50th" },
  { key: "p95", label: "95th" },
];

const RESULT_PERCENTILES = [5, 50, 95];

const BOX_DIGITS: Record<RiNumberFormat, number> = { sci: 9, plain: 12 };

const CELL_DIGITS = 4;

const RESULT_NOUNS: Record<RcMetricQuantity, string> = {
  INDIVIDUAL_DOSE: "Dose",
  INDIVIDUAL_EARLY_FATALITY_RISK: "Risk",
  INDIVIDUAL_LATENT_CANCER_FATALITY_RISK: "Risk",
  POPULATION_DOSE: "Dose",
  LAND_CONTAMINATION_AREA: "Area",
  ECONOMIC_COST: "Cost",
  CUSTOM: "Value",
};

interface InputNames {
  states: Map<string, string>;
  initiators: Map<string, string>;
  functions: Map<string, string>;
}

function inputNumberText(value: number | undefined, format: RiNumberFormat = "sci"): string {
  return value === undefined ? "" : numberInputText(Number(value.toPrecision(BOX_DIGITS[format])), format);
}

function inputCellText(value: number | undefined): string {
  return value === undefined ? "—" : numberInputText(Number(value.toPrecision(CELL_DIGITS)), "sci");
}

function typedNumber(text: string): number | undefined {
  const value = Number(text);
  return text.trim().length === 0 || !Number.isFinite(value) ? undefined : value;
}

function typedList(text: string): string[] {
  return [...new Set(text.split(",").map((item) => item.trim()).filter((item) => item.length > 0))];
}

function percentileOf(stats: RiConsequenceStats, percentile: number): number | undefined {
  return stats.percentiles.find((p) => p.percentile === percentile)?.value;
}

function releaseNamesOf(es: EventSequenceAnalysis | undefined): Map<string, string> {
  const names = new Map<string, string>();
  if (es === undefined) return names;
  for (const definition of withEndStateCatalog(es).endStateDefinitions ?? []) {
    names.set(definition.code, definition.name);
    if (definition.releaseCategoryId !== undefined) names.set(definition.releaseCategoryId, definition.name);
  }
  return names;
}

function useReleaseNames(): Map<string, string> {
  const { upstream } = useRiWorkbook();
  const es = upstream.es;
  return useMemo(() => releaseNamesOf(es), [es]);
}

function releaseText(ids: string[], names: Map<string, string>): string {
  return ids.map((id) => names.get(id) ?? id).join(", ");
}

function namesByUuid(items: readonly { uuid: string; name: string }[]): [string, string][] {
  return items.map((item): [string, string] => [item.uuid, item.name]);
}

function inputNamesOf(upstream: RiUpstream): InputNames {
  const functions = new Map<string, string>();
  for (const tree of upstream.es?.eventTrees ?? []) {
    for (const event of Object.values(tree.functionalEvents)) {
      const code = event.label ?? event.name;
      if (!functions.has(code)) functions.set(code, event.name);
    }
  }
  return {
    states: new Map(namesByUuid(upstream.pos?.plantOperatingStates ?? [])),
    initiators: new Map([...namesByUuid(upstream.ie?.initiators ?? []), ...namesByUuid(upstream.ie?.initiatingEventGroups ?? [])]),
    functions,
  };
}

function useInputNames(): InputNames {
  const { upstream } = useRiWorkbook();
  return useMemo(() => inputNamesOf(upstream), [upstream]);
}

function familyName(family: RiInputFamily): string {
  return family.name.trim().length > 0 ? family.name : family.id;
}

function familySourceText(family: RiInputFamily): string {
  if (family.manual !== undefined) return "Typed";
  if (family.frequencySource === undefined) return "—";
  return family.frequencySource === "ESQ" && family.quantificationIds.length > 1 ? `ESQ, ${family.quantificationIds.length} results` : family.frequencySource;
}

function familyReleaseText(family: RiInputFamily, names: Map<string, string>): string {
  if (family.releaseCategoryIds.length > 0) return releaseText(family.releaseCategoryIds, names);
  return family.endState === EndState.SUCCESSFUL_MITIGATION ? NO_RELEASE : "—";
}

function releaseBoxText(family: Pick<RiInputFamily, "endState" | "releaseCategoryIds">): string {
  return family.endState === EndState.RADIONUCLIDE_RELEASE ? family.releaseCategoryIds.join(", ") : NO_RELEASE;
}

function releasePatch(text: string): Pick<RiInputFamily, "endState" | "releaseCategoryIds"> {
  const ids = typedList(text);
  const none = ids.length === 0 || text.trim().toLowerCase() === NO_RELEASE.toLowerCase();
  return none ? { endState: EndState.SUCCESSFUL_MITIGATION, releaseCategoryIds: [] } : { endState: EndState.RADIONUCLIDE_RELEASE, releaseCategoryIds: ids };
}

function failedFunctions(sequence: RiInputSequence): string[] {
  return sequence.topEvents.filter((event) => event.state === "FAILURE").map((event) => event.event);
}

function withFailedFunctions(sequence: RiInputSequence, functions: string[]): RiInputSequence["topEvents"] {
  const failed: RiInputSequence["topEvents"] = functions.map((event) => ({ event, state: "FAILURE" }));
  return [...sequence.topEvents.filter((event) => event.state !== "FAILURE"), ...failed];
}

function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / INPUT_PAGE));
}

function pageRows<T>(rows: T[], page: number): T[] {
  return rows.slice(page * INPUT_PAGE, (page + 1) * INPUT_PAGE);
}

function chanceAbove100Mrem(c: RiInputConsequence): number | undefined {
  const factor = remPerUnit(c.unit);
  if (factor === undefined) return undefined;
  return c.statistics.exceedances.find((x) => Math.abs(x.threshold * factor - DOSE_100_MREM_SV * 100) <= 1e-9)?.probability;
}

function targetLevelIn(factor: number): number {
  return Number(((DOSE_100_MREM_SV * 100) / factor).toPrecision(12));
}

function targetLevelText(unit: string): string {
  const factor = remPerUnit(unit);
  return factor === undefined ? "" : `${String(targetLevelIn(factor))} ${unit}`;
}

function resultGroupLabel(measure: ConsequenceMeasure | undefined, unit: string): string {
  const noun = remPerUnit(unit) !== undefined ? RESULT_NOUNS.INDIVIDUAL_DOSE : measure?.quantity === undefined ? RESULT_NOUNS.CUSTOM : RESULT_NOUNS[measure.quantity];
  if (unit.length === 0) return noun;
  return unit.startsWith("per ") ? `${noun} ${unit}` : `${noun} in ${unit}`;
}

function withResultMean(stats: RiConsequenceStats, value: number | undefined): RiConsequenceStats {
  const { mean: _mean, ...rest } = stats;
  return value === undefined ? rest : { ...rest, mean: value };
}

function withPercentile(stats: RiConsequenceStats, percentile: number, value: number | undefined): RiConsequenceStats {
  const others = stats.percentiles.filter((p) => p.percentile !== percentile);
  const percentiles = value === undefined ? others : [...others, { percentile, value }].sort((a, b) => a.percentile - b.percentile);
  return { ...stats, percentiles };
}

function withChanceAbove100Mrem(stats: RiConsequenceStats, unit: string, value: number | undefined): RiConsequenceStats {
  const factor = remPerUnit(unit);
  if (factor === undefined) return stats;
  const threshold = targetLevelIn(factor);
  const others = stats.exceedances.filter((x) => Math.abs(x.threshold * factor - DOSE_100_MREM_SV * 100) > 1e-9);
  return { ...stats, exceedances: value === undefined ? others : [...others, { threshold, probability: value }] };
}

function InputTextBox({ label, value, disabled, grow = false, accepts, onCommit }: {
  label: string;
  value: string;
  disabled: boolean;
  grow?: boolean;
  accepts?: (value: string) => boolean;
  onCommit: (value: string) => void;
}): JSX.Element {
  const [rejected, setRejected] = useState(0);
  function commit(text: string): void {
    const next = text.split("\n").join(" ").trim();
    if (next === value || (accepts !== undefined && !accepts(next))) {
      setRejected((count) => count + 1);
      return;
    }
    onCommit(next);
  }
  return grow
    ? <WorkbookTextarea key={rejected} className="posfield__textarea" rows={1} fitContent aria-label={label} value={value} disabled={disabled} onChange={(e) => commit(e.target.value)} />
    : <WorkbookInput key={rejected} className="posfield__input" aria-label={label} value={value} disabled={disabled} onChange={(e) => commit(e.target.value)} />;
}

function InputNumberBox({ label, value, disabled, format = "sci", upper, onCommit }: {
  label: string;
  value: number | undefined;
  disabled: boolean;
  format?: RiNumberFormat;
  upper?: number;
  onCommit: (value: number | undefined) => void;
}): JSX.Element {
  const [rejected, setRejected] = useState(0);
  const shown = inputNumberText(value, format);
  return (
    <WorkbookInput
      key={rejected}
      className="posfield__input"
      type="number"
      step="any"
      aria-label={label}
      value={shown}
      disabled={disabled}
      onChange={(e) => {
        const next = typedNumber(e.target.value);
        if (inputNumberText(next, format) === shown || (next !== undefined && (next < 0 || (upper !== undefined && next > upper)))) {
          setRejected((count) => count + 1);
          return;
        }
        onCommit(next);
      }}
    />
  );
}

function InputPager({ total, page, noun, onPage, children }: {
  total: number;
  page: number;
  noun: string;
  onPage: (page: number) => void;
  children?: ReactNode;
}): JSX.Element {
  const first = page * INPUT_PAGE;
  return (
    <div className="ri-inputs__pager">
      {children}
      <span className="ri-inputs__count">{total === 0 ? `0 ${noun}` : `${first + 1} to ${Math.min(first + INPUT_PAGE, total)} of ${total} ${noun}`}</span>
      <button type="button" className="posnav__btn posnav__btn--sm" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button>
      <button type="button" className="posnav__btn posnav__btn--sm" disabled={page >= pageCount(total) - 1} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

function InputProblems({ problems }: { problems: RiInputProblem[] }): JSX.Element {
  return <>{problems.map((problem) => <span key={problem.text} className="ri-inputs__error">{problem.text}</span>)}</>;
}

function SequencesCard({ problems }: { problems: RiInputProblem[] }): JSX.Element {
  const { ri, editable, mutateRi } = useRiWorkbook();
  const names = useInputNames();
  const [savedFamily, setFamily] = useWorkbookView("inputs.sequences.family", "", TEXT_VIEW);
  const [savedPage, setPage] = useWorkbookView("inputs.sequences.page", 0, COUNT_VIEW);
  const [asked, setAsked] = useState(false);
  const inputs = ri.inputs;
  const linked = applicationContextOf(ri).linkedWorkbooks.ES !== undefined;
  const chain = riChain(inputs);
  const entry = chain.byFamily.get(savedFamily) ?? chain.families[0];
  const members = entry?.members ?? [];
  const rows = linked ? [...members].sort((a, b) => b.share - a.share) : members;
  const total = rows.length;
  const page = Math.min(savedPage, pageCount(total) - 1);
  const first = page * INPUT_PAGE;
  const flags = entry === undefined ? [] : problems.filter((p) => p.card === "sequences" && p.key === entry.family.id);
  const adds = editable && !linked;

  function add(): void {
    if (entry === undefined) {
      setAsked(true);
      return;
    }
    const familyId = entry.family.id;
    mutateRi((d) => withTypedSequenceAdded(d, familyId));
    setPage(Math.floor(total / INPUT_PAGE));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Sequences" level={3} /></div>
      {entry !== undefined && (
        <div className="ri-inputs__fields">
          <label className="ri-inputs__field">
            <span>Family</span>
            <select className="posfield__select" value={entry.family.id} onChange={(e) => { setFamily(e.target.value); setPage(0); }}>
              {chain.families.map((f) => <option key={f.family.id} value={f.family.id}>{familyName(f.family)}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="ri-inputs__wrap">
        <table className={`postable ri-rowtable ri-inputs__table ri-inputs__table--sequences${linked ? "" : " ri-inputs__table--edit"}`} aria-label="Sequences">
          <thead>
            <tr>
              <th>Operating state</th>
              <th>Initiating event</th>
              <th>Sequence</th>
              <th>Failed functions</th>
              <th>{linked ? "Share of family" : "Share of family (%)"}</th>
              {!linked && <th aria-label="Remove" />}
            </tr>
          </thead>
          <tbody>
            {pageRows(rows, page).map((member, offset) => {
              const sequence = member.sequence;
              const id = sequence.id;
              const failed = failedFunctions(sequence);
              if (linked) {
                return (
                  <tr key={id}>
                    <td>{names.states.get(sequence.plantOperatingStateId) ?? sequence.plantOperatingStateId}</td>
                    <td>{names.initiators.get(sequence.initiatingEventId) ?? sequence.initiatingEventId}</td>
                    <td className="ri-inputs__code">{id}</td>
                    <td>{failed.length === 0 ? "None" : failed.map((code) => names.functions.get(code) ?? code).join(", ")}</td>
                    <td>{shareText(member.share)}</td>
                  </tr>
                );
              }
              const share = sequence.familyShare;
              return (
                <tr key={first + offset}>
                  <td>
                    <InputTextBox grow label={`Operating state of ${id}`} value={sequence.plantOperatingStateId} disabled={!editable} onCommit={(plantOperatingStateId) => mutateRi((d) => withSequencePatched(d, id, { plantOperatingStateId }))} />
                  </td>
                  <td>
                    <InputTextBox grow label={`Initiating event of ${id}`} value={sequence.initiatingEventId} disabled={!editable} onCommit={(initiatingEventId) => mutateRi((d) => withSequencePatched(d, id, { initiatingEventId }))} />
                  </td>
                  <td>
                    <InputTextBox label={`Code of ${id}`} value={id} disabled={!editable} accepts={(next) => sequenceCodeFree(inputs, id, next)} onCommit={(next) => mutateRi((d) => withSequenceRenamed(d, id, next))} />
                  </td>
                  <td>
                    <InputTextBox
                      grow
                      label={`Failed functions of ${id}`}
                      value={failed.join(", ")}
                      disabled={!editable}
                      accepts={(next) => typedList(next).join(", ") !== failed.join(", ")}
                      onCommit={(next) => mutateRi((d) => withSequencePatched(d, id, { topEvents: withFailedFunctions(sequence, typedList(next)) }))}
                    />
                  </td>
                  <td>
                    <InputNumberBox
                      label={`Share of family of ${id}`}
                      value={share === undefined ? undefined : share * 100}
                      format="plain"
                      disabled={!editable}
                      onCommit={(percent) => mutateRi((d) => withSequenceShare(d, id, percent === undefined ? undefined : percent / 100))}
                    />
                  </td>
                  <td className="ri-inputs__end">
                    {editable && <RiSignButton sign="minus" label={`Remove ${id}`} onClick={() => mutateRi((d) => withSequenceRemoved(d, id))} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <InputProblems problems={flags} />
      {asked && entry === undefined && <span className="ri-inputs__error">Add a family first.</span>}
      {(adds || total > INPUT_PAGE) && (
        <InputPager total={total} page={page} noun="sequences" onPage={setPage}>
          {adds && <RiSignButton sign="plus" label="Add sequence" onClick={add} />}
        </InputPager>
      )}
    </div>
  );
}

function FamiliesCard({ problems }: { problems: RiInputProblem[] }): JSX.Element {
  const { ri, editable, mutateRi } = useRiWorkbook();
  const names = useReleaseNames();
  const [savedPage, setPage] = useWorkbookView("inputs.families.page", 0, COUNT_VIEW);
  const families = ri.inputs?.families ?? [];
  const linked = applicationContextOf(ri).linkedWorkbooks.ES !== undefined;
  const total = families.length;
  const page = Math.min(savedPage, pageCount(total) - 1);
  const adds = editable && !linked;

  function add(): void {
    mutateRi(withTypedFamilyAdded);
    setPage(Math.floor(total / INPUT_PAGE));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Families" level={3} /></div>
      <div className="ri-inputs__wrap">
        <table className={`postable ri-rowtable ri-inputs__table ri-inputs__table--families${linked ? "" : " ri-inputs__table--edit"}`} aria-label="Families">
          <thead>
            <tr>
              <th rowSpan={2}>Family</th>
              <th colSpan={4} className="ri-inputs__group">Frequency per plant-year</th>
              <th rowSpan={2}>Release category</th>
              {linked ? <th rowSpan={2}>From</th> : <th rowSpan={2} aria-label="Remove" />}
            </tr>
            <tr className="ri-inputs__sub">
              {FREQUENCY_COLUMNS.map((column) => <th key={column.key}>{column.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {pageRows(families, page).map((family) => {
              const id = family.id;
              const label = familyName(family);
              const flags = problems.filter((p) => p.card === "families" && p.key === id);
              const frequency = family.frequency;
              if (linked) {
                return (
                  <tr key={id}>
                    <td>
                      {label}
                      <InputProblems problems={flags} />
                    </td>
                    {FREQUENCY_COLUMNS.map((column) => <td key={column.key} className="ri-inputs__number">{inputCellText(frequency?.[column.key])}</td>)}
                    <td>{familyReleaseText(family, names)}</td>
                    <td>{familySourceText(family)}</td>
                  </tr>
                );
              }
              return (
                <tr key={id}>
                  <td>
                    <InputTextBox grow label={`Name of ${label}`} value={family.name} disabled={!editable} onCommit={(name) => mutateRi((d) => withFamilyPatched(d, id, { name }))} />
                    <InputProblems problems={flags} />
                  </td>
                  {FREQUENCY_COLUMNS.map((column) => (
                    <td key={column.key}>
                      <InputNumberBox
                        label={`${column.label} frequency of ${label}`}
                        value={frequency?.[column.key]}
                        disabled={!editable || (column.key !== "mean" && frequency === undefined)}
                        onCommit={(value) => mutateRi((d) => withFamilyFrequency(d, id, column.key, value))}
                      />
                    </td>
                  ))}
                  <td>
                    <InputTextBox
                      grow
                      label={`Release category of ${label}`}
                      value={releaseBoxText(family)}
                      disabled={!editable}
                      accepts={(next) => releaseBoxText(releasePatch(next)) !== releaseBoxText(family)}
                      onCommit={(next) => mutateRi((d) => withFamilyPatched(d, id, releasePatch(next)))}
                    />
                  </td>
                  <td className="ri-inputs__end">
                    {editable && <RiSignButton sign="minus" label={`Remove ${label}`} onClick={() => mutateRi((d) => withFamilyRemoved(d, id))} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(adds || total > INPUT_PAGE) && (
        <InputPager total={total} page={page} noun="families" onPage={setPage}>
          {adds && <RiSignButton sign="plus" label="Add family" onClick={add} />}
        </InputPager>
      )}
    </div>
  );
}

function ConsequencesCard({ problems }: { problems: RiInputProblem[] }): JSX.Element {
  const { ri, editable, mutateRi, upstream } = useRiWorkbook();
  const names = useReleaseNames();
  const [savedMeasure, setMeasure] = useWorkbookView("inputs.consequences.measure", "", TEXT_VIEW);
  const [savedPage, setPage] = useWorkbookView("inputs.consequences.page", 0, COUNT_VIEW);
  const inputs = ri.inputs;
  const measures = measuresInUse(ri);
  const picked = Math.max(0, measures.findIndex((m) => m.name === savedMeasure));
  const measure = measures[picked];
  const measureName = measure?.name;
  const categories = chainCategories(inputs);
  const total = categories.length;
  const page = Math.min(savedPage, pageCount(total) - 1);
  const waits = applicationContextOf(ri).linkedWorkbooks.RC !== undefined && upstream.rc === undefined;
  const typed = measure !== undefined && !waits && measureSourceOf(measure, upstream.rc).kind === "TYPED";
  const unit = measure === undefined ? "" : measureUnitOf(ri, measure, upstream.rc).unit;
  const level = targetLevelText(unit);
  const chance = appTypeFromMef(ri) === "fixed_risk_target" && measure?.role === "EAB_DOSE" && remPerUnit(unit) !== undefined;

  function store(category: string, edit: (stats: RiConsequenceStats, unit: string) => RiConsequenceStats): void {
    if (measureName === undefined) return;
    mutateRi((d) => withTypedResult(d, category, measureName, unit, edit));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Consequences" level={3} /></div>
      {measure !== undefined && (
        <div className="ri-inputs__fields">
          <label className="ri-inputs__field">
            <span>Measure</span>
            <select className="posfield__select" value={picked} onChange={(e) => { setMeasure(measures[Number(e.target.value)]?.name ?? ""); setPage(0); }}>
              {measures.map((m, index) => <option key={index} value={index}>{measureLabel(m.name)}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="ri-inputs__wrap">
        <table className={`postable ri-rowtable ri-inputs__table ri-inputs__table--results${chance ? " ri-inputs__table--chance" : ""}${typed ? " ri-inputs__table--edit" : ""}`} aria-label="Consequences">
          <thead>
            <tr>
              <th rowSpan={2}>Release category</th>
              <th colSpan={4} className="ri-inputs__group">{resultGroupLabel(measure, unit)}</th>
              {chance && <th rowSpan={2}>{`Chance above ${level}`}</th>}
            </tr>
            <tr className="ri-inputs__sub">
              <th>Mean</th>
              {RESULT_PERCENTILES.map((percentile) => <th key={percentile}>{rcOrdinal(percentile)}</th>)}
            </tr>
          </thead>
          <tbody>
            {pageRows(categories, page).map((category) => {
              const result = chainResult(inputs, category, measureName);
              const stats = result === undefined ? undefined : statsInUnit(result.statistics, result.unit, unit);
              const label = names.get(category) ?? category;
              const flags = measureName === undefined ? [] : problems.filter((p) => p.card === "consequences" && p.key === resultKey(measureName, category));
              const above = result === undefined ? undefined : chanceAbove100Mrem(result);
              if (!typed) {
                return (
                  <tr key={category}>
                    <td>
                      {label}
                      <InputProblems problems={flags} />
                    </td>
                    <td className="ri-inputs__number">{inputCellText(stats?.mean)}</td>
                    {RESULT_PERCENTILES.map((percentile) => <td key={percentile} className="ri-inputs__number">{inputCellText(stats === undefined ? undefined : percentileOf(stats, percentile))}</td>)}
                    {chance && <td className="ri-inputs__number">{inputCellText(above)}</td>}
                  </tr>
                );
              }
              return (
                <tr key={category}>
                  <td className="ri-inputs__plain">
                    {label}
                    <InputProblems problems={flags} />
                  </td>
                  <td>
                    <InputNumberBox label={`Mean of ${label}`} value={stats?.mean} disabled={!editable} onCommit={(value) => store(category, (current) => withResultMean(current, value))} />
                  </td>
                  {RESULT_PERCENTILES.map((percentile) => (
                    <td key={percentile}>
                      <InputNumberBox
                        label={`${rcOrdinal(percentile)} percentile of ${label}`}
                        value={stats === undefined ? undefined : percentileOf(stats, percentile)}
                        disabled={!editable}
                        onCommit={(value) => store(category, (current) => withPercentile(current, percentile, value))}
                      />
                    </td>
                  ))}
                  {chance && (
                    <td>
                      <InputNumberBox
                        label={`Chance above ${level} of ${label}`}
                        value={above}
                        upper={1}
                        disabled={!editable}
                        onCommit={(value) => store(category, (current, rowUnit) => withChanceAbove100Mrem(current, rowUnit, value))}
                      />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {total > INPUT_PAGE && <InputPager total={total} page={page} noun="release categories" onPage={setPage} />}
    </div>
  );
}

function HazardsCard(): JSX.Element {
  return (
    <div className="poscard ri-inputs__soon">
      <div className="poscard__head ri-inputs__soon-head">
        <WorkbookSectionHeading title="Hazards" level={3} />
        <span className="ri-inputs__soon-tag">{COMING_SOON}</span>
      </div>
      <div className="ri-inputs__soon-list">
        {HAZARD_PIECES.map((piece) => <span key={piece}>{piece}</span>)}
      </div>
    </div>
  );
}

const CONTRIBUTOR_CATEGORY: Record<string, string> = {
  EQUIPMENT_FAILURE: "Component failure",
  BASIC_EVENT: "Component failure",
  CCF: "Common-cause failure",
  HUMAN_FAILURE_EVENT: "Human error",
  MAINTENANCE_UNAVAILABILITY: "Maintenance unavailability",
  INITIATING_EVENT: "Initiating event",
  OTHER: "Other",
  BARRIER_FAILURE_MODE: "Barrier failure mode",
};

const TYPED_CATEGORIES = ["EQUIPMENT_FAILURE", "CCF", "HUMAN_FAILURE_EVENT", "MAINTENANCE_UNAVAILABILITY"];

const IMPORTANCE_KIND: Record<string, string> = {
  CCF_GROUP: "Common-cause group",
  SYSTEM: "System",
  HUMAN_FAILURE_EVENT: "Human error",
  BASIC_EVENT: "Basic event",
  COMPONENT: "Component",
  INITIATING_EVENT: "Initiating event",
};

const ALL_FAMILIES = "All families";

const COMING_SOON = "Coming soon";

function categoryText(type: string): string {
  return CONTRIBUTOR_CATEGORY[type] ?? type;
}

function typedCategory(type: string): string {
  return type === "BASIC_EVENT" ? "EQUIPMENT_FAILURE" : type;
}

function importanceNumber(value: number | undefined): string {
  return value === undefined ? "—" : String(Number(value.toPrecision(3)));
}

function BasicEventsCard(): JSX.Element {
  const { ri, editable, mutateRi } = useRiWorkbook();
  const [savedFamily, setFamily] = useWorkbookView("inputs.basicEvents.family", "", TEXT_VIEW);
  const [savedPage, setPage] = useWorkbookView("inputs.basicEvents.page", 0, COUNT_VIEW);
  const [asked, setAsked] = useState(false);
  const inputs = ri.inputs;
  const linked = applicationContextOf(ri).linkedWorkbooks.ESQ !== undefined;
  const families = inputs?.families ?? [];
  const records = inputs?.contributors ?? [];
  const family = families.find((f) => f.id === savedFamily) ?? families.find((f) => records.some((record) => record.familyId === f.id)) ?? families[0];
  const familyId = family?.id;
  const events = useMemo(() => (linked && familyId !== undefined ? familyBasicEvents(inputs, familyId) : []), [linked, inputs, familyId]);
  const typed = linked ? [] : records.flatMap((record, index) => (record.familyId === familyId ? [{ record, index }] : []));
  const total = linked ? events.length : typed.length;
  const page = Math.min(savedPage, pageCount(total) - 1);
  const first = page * INPUT_PAGE;
  const adds = editable && !linked;

  function add(): void {
    if (familyId === undefined) {
      setAsked(true);
      return;
    }
    setFamily(familyId);
    mutateRi((d) => withBasicEventAdded(d, familyId));
    setPage(Math.floor(total / INPUT_PAGE));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Basic events" level={3} /></div>
      {family !== undefined && (
        <div className="ri-inputs__fields">
          <label className="ri-inputs__field">
            <span>Family</span>
            <select className="posfield__select" value={family.id} onChange={(e) => { setFamily(e.target.value); setPage(0); }}>
              {families.map((f) => <option key={f.id} value={f.id}>{familyName(f)}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="ri-inputs__wrap">
        <table className={`postable ri-rowtable ri-inputs__table ri-inputs__table--events${linked ? "" : " ri-inputs__table--edit"}`} aria-label="Basic events">
          <thead>
            <tr>
              <th>Basic event</th>
              <th>Category</th>
              <th>{linked ? "Share of family" : "Share of family (%)"}</th>
              {!linked && <th aria-label="Remove" />}
            </tr>
          </thead>
          <tbody>
            {linked
              ? pageRows(events, page).map((event) => (
                <tr key={event.name}>
                  <td>{event.name}</td>
                  <td>{categoryText(event.type)}</td>
                  <td>{shareText(event.share)}</td>
                </tr>
              ))
              : pageRows(typed, page).map(({ record, index }, offset) => {
                const label = record.name.trim().length > 0 ? record.name : `basic event ${first + offset + 1}`;
                const type = typedCategory(record.type);
                return (
                  <tr key={first + offset}>
                    <td>
                      <InputTextBox grow label={`Name of ${label}`} value={record.name} disabled={!editable} onCommit={(name) => mutateRi((d) => withBasicEventPatched(d, index, { name }))} />
                    </td>
                    <td>
                      <select
                        className="posfield__select"
                        aria-label={`Category of ${label}`}
                        value={type}
                        disabled={!editable}
                        onChange={(e) => {
                          const next = e.target.value;
                          mutateRi((d) => withBasicEventPatched(d, index, { type: next }));
                        }}
                      >
                        {TYPED_CATEGORIES.map((option) => <option key={option} value={option}>{categoryText(option)}</option>)}
                        {!TYPED_CATEGORIES.includes(type) && <option value={type}>{categoryText(type)}</option>}
                      </select>
                    </td>
                    <td>
                      <InputNumberBox
                        label={`Share of family of ${label}`}
                        value={record.fraction > 0 ? record.fraction * 100 : undefined}
                        format="plain"
                        upper={100}
                        disabled={!editable}
                        onCommit={(percent) => mutateRi((d) => withBasicEventPatched(d, index, { fraction: percent === undefined ? 0 : percent / 100 }))}
                      />
                    </td>
                    <td className="ri-inputs__end">
                      {editable && (
                        <RiSignButton
                          sign="minus"
                          label={`Remove ${label}`}
                          onClick={() => {
                            setFamily(record.familyId);
                            mutateRi((d) => withBasicEventRemoved(d, index));
                          }}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {asked && family === undefined && <span className="ri-inputs__error">Add a family first.</span>}
      {(adds || total > INPUT_PAGE) && (
        <InputPager total={total} page={page} noun="basic events" onPage={setPage}>
          {adds && <RiSignButton sign="plus" label="Add basic event" onClick={add} />}
        </InputPager>
      )}
    </div>
  );
}

function ImportanceCard(): JSX.Element {
  const { ri, editable, mutateRi } = useRiWorkbook();
  const [savedPage, setPage] = useWorkbookView("inputs.importance.page", 0, COUNT_VIEW);
  const inputs = ri.inputs;
  const linked = applicationContextOf(ri).linkedWorkbooks.ESQ !== undefined;
  const families = inputs?.families ?? [];
  const rows = inputs?.importance ?? [];
  const total = rows.length;
  const page = Math.min(savedPage, pageCount(total) - 1);
  const first = page * INPUT_PAGE;
  const adds = editable && !linked;

  function add(): void {
    mutateRi(withImportanceAdded);
    setPage(Math.floor(total / INPUT_PAGE));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Importance" level={3} /></div>
      <div className="ri-inputs__wrap">
        <table className={`postable ri-rowtable ri-inputs__table ri-inputs__table--importance${linked ? "" : " ri-inputs__table--edit"}`} aria-label="Importance">
          <thead>
            <tr>
              <th>Item</th>
              <th>Kind</th>
              <th>Family</th>
              <th>Fussell-Vesely</th>
              <th>RAW</th>
              {!linked && <th aria-label="Remove" />}
            </tr>
          </thead>
          <tbody>
            {pageRows(rows, page).map((entry, offset) => {
              const index = first + offset;
              const family = importanceFamilyOf(inputs, entry);
              const reference = entry.scope === "OVERALL" || family !== undefined ? undefined : entry.familyRef ?? entry.sequenceRef;
              const stray = reference === undefined || reference.length === 0 ? undefined : reference;
              if (linked) {
                return (
                  <tr key={index}>
                    <td>{entry.entity}</td>
                    <td>{IMPORTANCE_KIND[entry.entityType] ?? entry.entityType}</td>
                    <td>{family === undefined ? stray ?? ALL_FAMILIES : familyName(family)}</td>
                    <td>{importanceNumber(entry.fussellVesely)}</td>
                    <td>{importanceNumber(entry.riskAchievementWorth)}</td>
                  </tr>
                );
              }
              const label = entry.entity.trim().length > 0 ? entry.entity : `item ${index + 1}`;
              const kind = entry.entityType;
              return (
                <tr key={index}>
                  <td>
                    <InputTextBox grow label={`Name of ${label}`} value={entry.entity} disabled={!editable} onCommit={(entity) => mutateRi((d) => withImportanceEdited(d, index, (row) => ({ ...row, entity })))} />
                  </td>
                  <td>
                    <select
                      className="posfield__select"
                      aria-label={`Kind of ${label}`}
                      value={kind}
                      disabled={!editable}
                      onChange={(e) => {
                        const next = e.target.value;
                        mutateRi((d) => withImportanceEdited(d, index, (row) => ({ ...row, entityType: next })));
                      }}
                    >
                      {Object.entries(IMPORTANCE_KIND).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                      {IMPORTANCE_KIND[kind] === undefined && <option value={kind}>{kind}</option>}
                    </select>
                  </td>
                  <td>
                    <select
                      className="posfield__select"
                      aria-label={`Family of ${label}`}
                      value={family?.id ?? stray ?? ""}
                      disabled={!editable}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (next === stray) return;
                        mutateRi((d) => withImportanceEdited(d, index, (row) => importanceInFamily(row, next.length === 0 ? undefined : next)));
                      }}
                    >
                      <option value="">{ALL_FAMILIES}</option>
                      {families.map((f) => <option key={f.id} value={f.id}>{familyName(f)}</option>)}
                      {stray !== undefined && <option value={stray}>{stray}</option>}
                    </select>
                  </td>
                  <td>
                    <InputNumberBox
                      label={`Fussell-Vesely of ${label}`}
                      value={entry.fussellVesely}
                      format="plain"
                      upper={1}
                      disabled={!editable}
                      onCommit={(value) => mutateRi((d) => withImportanceEdited(d, index, (row) => importanceWithValue(row, "fussellVesely", value)))}
                    />
                  </td>
                  <td>
                    <InputNumberBox
                      label={`RAW of ${label}`}
                      value={entry.riskAchievementWorth}
                      format="plain"
                      disabled={!editable}
                      onCommit={(value) => mutateRi((d) => withImportanceEdited(d, index, (row) => importanceWithValue(row, "riskAchievementWorth", value)))}
                    />
                  </td>
                  <td className="ri-inputs__end">
                    {editable && <RiSignButton sign="minus" label={`Remove ${label}`} onClick={() => mutateRi((d) => withImportanceRemoved(d, index))} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(adds || total > INPUT_PAGE) && (
        <InputPager total={total} page={page} noun="items" onPage={setPage}>
          {adds && <RiSignButton sign="plus" label="Add item" onClick={add} />}
        </InputPager>
      )}
    </div>
  );
}

function InputsScreen(): JSX.Element {
  const { ri } = useRiWorkbook();
  const problems = riInputProblems(ri);
  return (
    <div className="ri-step ri-step--page">
      <SequencesCard problems={problems} />
      <FamiliesCard problems={problems} />
      <BasicEventsCard />
      {appTypeFromMef(ri) === "baseline_risk" && <ImportanceCard />}
      <ConsequencesCard problems={problems} />
      <HazardsCard />
    </div>
  );
}

const DECADE_TOLERANCE = 1e-9;

const TICK_LABEL_WIDTH = 46;

const TICK_LABEL_HEIGHT = 14;

const POINT_LABEL_OFFSET = 16;

const FREQUENCY_AXIS = "Frequency per plant-year";

const BELOW_DOSE_FLOOR = "Below the dose floor";

interface FamilyDoseAxis {
  label: string;
  remPerUnit: number;
}

interface FamilyPlotPoint {
  row: RiFcFamily;
  x: number;
  y: number;
  dose: number;
  frequency: number;
}

interface FamilyLabelRow {
  id: string;
  name: string;
  value: string;
  range: string | undefined;
}

interface PlotBounds {
  x0: number;
  x1: number;
  yTop: number;
  yBot: number;
  width: number;
  height: number;
}

interface PlotSize {
  width: number;
  height: number;
}

function polylineFrom(line: FcPoint[], dose: number): FcPoint[] {
  const out: FcPoint[] = [];
  line.forEach((p, i) => {
    if (p.dose < dose) return;
    const prev = line[i - 1];
    if (out.length === 0 && prev !== undefined && prev.dose < dose && p.dose > prev.dose) {
      const t = (log10(dose) - log10(prev.dose)) / (log10(p.dose) - log10(prev.dose));
      out.push({ dose, freq: Math.pow(10, log10(prev.freq) + t * (log10(p.freq) - log10(prev.freq))) });
    }
    out.push(p);
  });
  return out;
}

function decadeBelow(value: number): number {
  return Math.floor(log10(value) + DECADE_TOLERANCE);
}

function decadeAbove(value: number): number {
  return Math.ceil(log10(value) - DECADE_TOLERANCE);
}

function decadesBetween(low: number, high: number): number[] {
  const out: number[] = [];
  for (let exponent = low; exponent <= high; exponent += 1) out.push(exponent);
  return out;
}

function tickStep(decades: number, labelSize: number, length: number): number {
  return Math.max(1, Math.ceil((decades * labelSize) / length));
}

function statisticText(statistic: RiStatistic): string {
  return RI_STATISTIC_SHORT[statistic].toLowerCase();
}

function significanceStatisticText(criteria: RiResolvedAbsoluteCriteria): string {
  const frequency = criteria.lbeFrequencyStatistic.value;
  const dose = criteria.lbeDoseStatistic.value;
  return frequency === dose ? statisticText(frequency) : `${statisticText(frequency)} frequency and ${statisticText(dose)} dose`;
}

function significanceGroupText(criteria: RiResolvedAbsoluteCriteria): string {
  return `Risk significance, ${significanceStatisticText(criteria)}`;
}

function plotRangeText(value: number, low: number | undefined, high: number | undefined): string | undefined {
  if (low === undefined || high === undefined || !(low > 0) || !(high > 0)) return undefined;
  const up = high - value;
  const down = value - low;
  const upText = sciText(Math.abs(up));
  const downText = sciText(Math.abs(down));
  if (up >= 0 && down >= 0 && upText === downText) return `±${upText}`;
  return `${up < 0 ? "-" : "+"}${upText} / ${down < 0 ? "+" : "-"}${downText}`;
}

function pointLabelTop(point: FamilyPlotPoint, above: boolean, height: number, bounds: PlotBounds): number {
  const wanted = above ? point.y - POINT_LABEL_OFFSET - height : point.y + POINT_LABEL_OFFSET;
  return Math.max(bounds.yTop, Math.min(wanted, bounds.yBot - height));
}

function familyCategoryText(view: RiFamilyCategory): string {
  if (view.category === undefined) return view.below ? "Below BDBE" : "—";
  const also = view.also.length === 0 ? "" : `, also ${view.also.join(", ")}`;
  return `${view.category}${also}${view.highConsequence === true ? ", high consequence" : ""}`;
}

function verdictText(value: boolean | undefined): string {
  if (value === undefined) return "—";
  return value ? "Yes" : "No";
}

function targetShareText(row: RiFcFamily): string {
  if (!row.tested) return "—";
  return row.release ? shareText(row.targetShare) : NO_RELEASE;
}

function significanceShareText(row: RiFcFamily): string {
  if (!row.tested) return "—";
  if (!row.release) return NO_RELEASE;
  return row.belowFloor ? BELOW_DOSE_FLOOR : shareText(row.significanceShare);
}

function familyRank(row: RiFcFamily): number {
  if (row.significanceShare !== undefined) return 0;
  if (row.targetShare !== undefined) return 1;
  return row.tested ? 2 : 3;
}

function familiesInOrder(rows: RiFcFamily[]): RiFcFamily[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const rank = familyRank(a.row) - familyRank(b.row);
      if (rank !== 0) return rank;
      const share = (b.row.significanceShare ?? b.row.targetShare ?? 0) - (a.row.significanceShare ?? a.row.targetShare ?? 0);
      return share !== 0 ? share : a.index - b.index;
    })
    .map((entry) => entry.row);
}

function familyDoseAxis(ri: RiskIntegration, rc: RiUpstream["rc"]): FamilyDoseAxis {
  const measure = measuresInUse(ri).find((m) => m.role === "EAB_DOSE");
  const unit = measure === undefined ? "" : measureUnitOf(ri, measure, rc).unit;
  const factor = remPerUnit(unit);
  const name = measure !== undefined && measure.name.trim().length > 0 ? measure.name : RESULT_NOUNS.INDIVIDUAL_DOSE;
  return factor === undefined ? { label: `${name} (rem)`, remPerUnit: 1 } : { label: `${name} (${unit})`, remPerUnit: factor };
}

function usePlotSize(): [RefObject<HTMLDivElement>, PlotSize | undefined] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<PlotSize>();
  useLayoutEffect(() => {
    const node = ref.current;
    if (node === null) return undefined;
    function measure(box: HTMLDivElement): void {
      const rect = box.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      setSize((current) => (current !== undefined && current.width === width && current.height === height ? current : { width, height }));
    }
    measure(node);
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => measure(node));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

function FamiliesTable({ rows, criteria, page, selectedId, onSelect }: {
  rows: RiFcFamily[];
  criteria: RiResolvedAbsoluteCriteria;
  page: number;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}): JSX.Element {
  return (
    <div className="ri-inputs__wrap">
      <table className="postable ri-rowtable ri-inputs__table ri-families__table" aria-label="Category and F-C target">
        <colgroup>
          <col />
          <col className="ri-families__col--category" />
          <col className="ri-families__col--share" />
          <col className="ri-families__col--within" />
          <col className="ri-families__col--share" />
          <col className="ri-families__col--significant" />
        </colgroup>
        <thead>
          <tr>
            <th rowSpan={2}>Family</th>
            <th rowSpan={2}>Category</th>
            <th colSpan={2} className="ri-inputs__group">{`F-C target, ${statisticText(criteria.fcStatistic.value)}`}</th>
            <th colSpan={2} className="ri-inputs__group">{significanceGroupText(criteria)}</th>
          </tr>
          <tr className="ri-inputs__sub">
            <th>Share of target</th>
            <th>Within target</th>
            <th>Share of target</th>
            <th>Risk-significant</th>
          </tr>
        </thead>
        <tbody>
          {pageRows(rows, page).map((row) => {
            const id = row.view.family.id;
            const selected = id === selectedId;
            return (
              <tr
                key={id}
                className={selected ? "ri-families__selected" : undefined}
                aria-current={selected ? "true" : undefined}
                tabIndex={0}
                onClick={() => onSelect(id)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  onSelect(id);
                }}
              >
                <td>{familyName(row.view.family)}</td>
                <td>{familyCategoryText(row.view)}</td>
                <td>{targetShareText(row)}</td>
                <td className={row.withinTarget === false ? "ri-families__no" : undefined}>{verdictText(row.withinTarget)}</td>
                <td>{significanceShareText(row)}</td>
                <td className={row.significant === true ? "ri-families__yes" : undefined}>{verdictText(row.significant)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FamilyPointLabel({ point, bounds, name, rows }: {
  point: FamilyPlotPoint;
  bounds: PlotBounds;
  name: string;
  rows: FamilyLabelRow[];
}): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const next = box.current?.offsetHeight;
    setHeight((current) => (current === next ? current : next));
  });
  const toRight = point.x <= (bounds.x0 + bounds.x1) / 2;
  const above = point.y > (bounds.yTop + bounds.yBot) / 2;
  const top = height === undefined ? undefined : pointLabelTop(point, above, height, bounds);
  return (
    <div
      ref={box}
      className="ri-families__label"
      style={{
        left: toRight ? point.x + POINT_LABEL_OFFSET : undefined,
        right: toRight ? undefined : bounds.width - point.x + POINT_LABEL_OFFSET,
        top: top ?? (above ? undefined : point.y + POINT_LABEL_OFFSET),
        bottom: top === undefined && above ? bounds.height - point.y + POINT_LABEL_OFFSET : undefined,
        maxWidth: toRight ? bounds.x1 - point.x - POINT_LABEL_OFFSET : point.x - POINT_LABEL_OFFSET - bounds.x0,
      }}
    >
      <div className="ri-families__label-name">{name}</div>
      {rows.map((item) => (
        <div key={item.id} className="ri-families__label-row">
          <span className="ri-families__label-term">{item.name}</span>
          <span className="ri-families__label-value">
            <span>{item.value}</span>
            {item.range !== undefined && <span className="ri-families__label-range">{item.range}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

function FamiliesPlot({ size, rows, criteria, axis, selectedId, labelId, onSelect, onClear }: {
  size: PlotSize;
  rows: RiFcFamily[];
  criteria: RiResolvedAbsoluteCriteria;
  axis: FamilyDoseAxis;
  selectedId: string | undefined;
  labelId: string | undefined;
  onSelect: (id: string) => void;
  onClear: () => void;
}): JSX.Element | null {
  const baseId = useId().split(":").join("");
  const clipId = `ri-families-clip-${baseId}`;
  const hatchId = `ri-families-hatch-${baseId}`;
  const inUnit = (rem: number): number => Number((rem / axis.remPerUnit).toPrecision(12));
  const anchors: FcPoint[] = targetAnchors(criteria).map((p) => ({ dose: inUnit(p.doseRem), freq: p.frequencyPerPlantYear }));
  const share = criteria.lbeTargetPercent.value / 100;
  const floor = inUnit(criteria.lbeDoseFloorMrem.value / 1000);
  const bands = [
    { label: "AOO", lower: criteria.aooLowerPerPlantYear.value },
    { label: "DBE", lower: criteria.dbeLowerPerPlantYear.value },
    { label: "BDBE", lower: criteria.bdbeLowerPerPlantYear.value },
  ].filter((b) => b.lower > 0);
  const plotted = rows.filter((r) => r.release && r.freqMean !== undefined && r.freqMean > 0 && r.doseMean !== undefined && r.doseMean > 0);
  const positive = (v: number | undefined): v is number => v !== undefined && v > 0;
  const doses = plotted.flatMap((r) => [r.doseLow, r.doseMean, r.doseHigh]).filter(positive).map(inUnit);
  const freqs = plotted.flatMap((r) => [r.freqLow, r.freqMean, r.freqHigh]).filter(positive);
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  const xLoExp = Math.min(...[...(first === undefined ? [] : [first.dose]), ...(floor > 0 ? [floor] : []), ...doses].map(decadeBelow));
  const xHiExp = Math.max(xLoExp + 1, ...(last === undefined ? [] : [decadeAbove(last.dose) + 1]), ...doses.map(decadeAbove));
  const yLoExp = Math.min(...[...(last === undefined ? [] : [last.freq]), ...bands.map((b) => b.lower), ...freqs].map(decadeBelow));
  const yHiExp = Math.max(yLoExp + 1, ...(first === undefined ? [] : [decadeAbove(first.freq) + 1]), ...freqs.map(decadeAbove));
  if (!Number.isFinite(xLoExp) || !Number.isFinite(yLoExp)) return null;

  const W = size.width;
  const H = size.height;
  const x0 = 62;
  const x1 = W - 14;
  const yTop = 12;
  const yBot = H - 48;
  const xMin = Math.pow(10, xLoExp);
  const xMax = Math.pow(10, xHiExp);
  const yMin = Math.pow(10, yLoExp);
  const yMax = Math.pow(10, yHiExp);
  const mx = (d: number): number => scaleLog(d, xMin, xMax, x0, x1);
  const my = (f: number): number => scaleLog(f, yMin, yMax, yBot, yTop);
  const points = (list: FcPoint[]): string => list.map((p) => `${mx(p.dose).toFixed(1)},${my(p.freq).toFixed(1)}`).join(" ");

  let target: FcPoint[] = [];
  let lowered: FcPoint[] = [];
  let zone: FcPoint[] = [];
  if (first !== undefined && last !== undefined) {
    const isoRisk = first.freq * first.dose;
    const headDose = isoRisk / yMax;
    const anchorLine: FcPoint[] = [...anchors, { dose: xMax, freq: last.freq }];
    const head: FcPoint = headDose >= xMin ? { dose: headDose, freq: yMax } : { dose: xMin, freq: isoRisk / xMin };
    target = [head, ...anchorLine];
    lowered = target.map((p) => ({ dose: p.dose, freq: p.freq * share }));
    const zoneStart = floor > 0 ? floor : xMin;
    const zoneUpper = zoneStart < first.dose ? [{ dose: zoneStart, freq: isoRisk / zoneStart }, ...anchorLine] : polylineFrom(anchorLine, zoneStart);
    zone = [...zoneUpper, ...zoneUpper.map((p) => ({ dose: p.dose, freq: p.freq * share })).reverse()];
  }

  const xDecades = decadesBetween(xLoExp, xHiExp);
  const yDecades = decadesBetween(yLoExp, yHiExp);
  const xStep = tickStep(xHiExp - xLoExp, TICK_LABEL_WIDTH, x1 - x0);
  const yStep = tickStep(yHiExp - yLoExp, TICK_LABEL_HEIGHT, yBot - yTop);
  const boundLines = bands.map((b) => ({
    label: b.label,
    y: my(b.lower),
    xEnd: target.length === 0 ? x1 : mx(Math.min(xMax, Math.max(xMin, doseOnTarget(target, b.lower, xMax)))),
  }));
  const extraTicks = yStep > 1 ? [] : bands.map((b) => b.lower).filter((v) => {
    const e = log10(v);
    if (Math.abs(e - Math.round(e)) < DECADE_TOLERANCE) return false;
    return Math.abs(my(v) - my(Math.pow(10, Math.floor(e)))) >= TICK_LABEL_HEIGHT - 2 && Math.abs(my(v) - my(Math.pow(10, Math.ceil(e)))) >= TICK_LABEL_HEIGHT - 2;
  });

  const plotPoints: FamilyPlotPoint[] = [];
  for (const row of plotted) {
    if (row.freqMean === undefined || row.doseMean === undefined) continue;
    plotPoints.push({ row, x: mx(inUnit(row.doseMean)), y: my(row.freqMean), dose: inUnit(row.doseMean), frequency: row.freqMean });
  }
  const isSelected = (p: FamilyPlotPoint): boolean => p.row.view.family.id === selectedId;
  const ordered = [
    ...plotPoints.filter((p) => p.row.significant !== true && !isSelected(p)),
    ...plotPoints.filter((p) => p.row.significant === true && !isSelected(p)),
    ...plotPoints.filter(isSelected),
  ];
  const labelled = labelId === undefined ? undefined : plotPoints.find((p) => p.row.view.family.id === labelId);
  const inUnitIfSet = (rem: number | undefined): number | undefined => (rem === undefined ? undefined : inUnit(rem));
  const labelRows: FamilyLabelRow[] = labelled === undefined ? [] : [
    { id: "dose", name: axis.label, value: sciText(labelled.dose), range: plotRangeText(labelled.dose, inUnitIfSet(labelled.row.doseLow), inUnitIfSet(labelled.row.doseHigh)) },
    { id: "frequency", name: FREQUENCY_AXIS, value: sciText(labelled.frequency), range: plotRangeText(labelled.frequency, labelled.row.freqLow, labelled.row.freqHigh) },
    { id: "target", name: `Share of target, ${statisticText(criteria.fcStatistic.value)}`, value: targetShareText(labelled.row), range: undefined },
    { id: "significance", name: `Share of target, ${significanceStatisticText(criteria)}`, value: significanceShareText(labelled.row), range: undefined },
  ];

  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Frequency-consequence chart" onClick={onClear}>
        <defs>
          <clipPath id={clipId}><rect x={x0} y={yTop} width={x1 - x0} height={yBot - yTop} /></clipPath>
          <pattern id={hatchId} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line className="rifc__hatch" x1={0} y1={0} x2={0} y2={7} />
          </pattern>
        </defs>
        {xDecades.map((p) => (<line key={`gx${p}`} className="rifc__grid" x1={mx(Math.pow(10, p))} y1={yTop} x2={mx(Math.pow(10, p))} y2={yBot} />))}
        {yDecades.map((p) => (<line key={`gy${p}`} className="rifc__grid" x1={x0} y1={my(Math.pow(10, p))} x2={x1} y2={my(Math.pow(10, p))} />))}
        {boundLines.map((b) => (<line key={`band${b.label}`} className="rifc__fc-band" x1={x0} y1={b.y} x2={b.xEnd} y2={b.y} />))}
        {boundLines.map((b) => (<text key={`bandlab${b.label}`} className="ri-families__band" x={x0 + 8} y={b.y - 6}>{b.label}</text>))}
        <g clipPath={`url(#${clipId})`}>
          {zone.length > 0 && <polygon className="rifc__zone" points={points(zone)} fill={`url(#${hatchId})`} />}
          {lowered.length > 0 && <polyline className="rifc__fc-share" points={points(lowered)} />}
          {target.length > 0 && <polyline className="rifc__fc-target" points={points(target)} />}
          {floor > 0 && <line className="rifc__fc-floor" x1={mx(floor)} y1={yTop} x2={mx(floor)} y2={yBot} />}
        </g>
        <line className="rifc__axis" x1={x0} y1={yTop} x2={x0} y2={yBot} />
        <line className="rifc__axis" x1={x0} y1={yBot} x2={x1} y2={yBot} />
        {xDecades.filter((p) => (p - xLoExp) % xStep === 0).map((p) => (<text key={`tx${p}`} className="ri-families__tick" x={mx(Math.pow(10, p))} y={yBot + 17} textAnchor="middle">{expTick(p)}</text>))}
        {yDecades.filter((p) => (p - yLoExp) % yStep === 0).map((p) => (<text key={`ty${p}`} className="ri-families__tick" x={x0 - 7} y={my(Math.pow(10, p)) + 4} textAnchor="end">{expTick(p)}</text>))}
        {extraTicks.map((v) => (<text key={`tyx${v}`} className="ri-families__tick" x={x0 - 7} y={my(v) + 4} textAnchor="end">{sciText(v)}</text>))}
        <text className="ri-families__axis" x={(x0 + x1) / 2} y={H - 8} textAnchor="middle">{axis.label}</text>
        <text className="ri-families__axis" x={-((yTop + yBot) / 2)} y={13} textAnchor="middle" transform="rotate(-90 0 0)">{FREQUENCY_AXIS}</text>
        {ordered.map((p) => {
          const r = p.row;
          const id = r.view.family.id;
          const tone = r.significant === true ? " rifc__bar--significant" : "";
          const freqBar = positive(r.freqLow) && positive(r.freqHigh) ? { low: my(r.freqLow), high: my(r.freqHigh) } : undefined;
          const doseBar = positive(r.doseLow) && positive(r.doseHigh) ? { low: mx(inUnit(r.doseLow)), high: mx(inUnit(r.doseHigh)) } : undefined;
          return (
            <g
              key={id}
              className="ri-families__point"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(id);
              }}
            >
              <title>{familyName(r.view.family)}</title>
              {isSelected(p) && <circle className="ri-families__ring-mark" cx={p.x} cy={p.y} r={10} />}
              {freqBar !== undefined && (
                <>
                  <line className={`rifc__bar${tone}`} x1={p.x} y1={freqBar.low} x2={p.x} y2={freqBar.high} />
                  <line className={`rifc__bar${tone}`} x1={p.x - 4} y1={freqBar.low} x2={p.x + 4} y2={freqBar.low} />
                  <line className={`rifc__bar${tone}`} x1={p.x - 4} y1={freqBar.high} x2={p.x + 4} y2={freqBar.high} />
                </>
              )}
              {doseBar !== undefined && (
                <>
                  <line className={`rifc__bar${tone}`} x1={doseBar.low} y1={p.y} x2={doseBar.high} y2={p.y} />
                  <line className={`rifc__bar${tone}`} x1={doseBar.low} y1={p.y - 4} x2={doseBar.low} y2={p.y + 4} />
                  <line className={`rifc__bar${tone}`} x1={doseBar.high} y1={p.y - 4} x2={doseBar.high} y2={p.y + 4} />
                </>
              )}
              <circle className="ri-families__hit" cx={p.x} cy={p.y} r={9} />
              <circle className={`rifc__family${r.significant === true ? " rifc__family--significant" : ""}`} cx={p.x} cy={p.y} r={4.5} />
            </g>
          );
        })}
      </svg>
      {labelled !== undefined && (
        <FamilyPointLabel point={labelled} bounds={{ x0, x1, yTop, yBot, width: W, height: H }} name={familyName(labelled.row.view.family)} rows={labelRows} />
      )}
    </>
  );
}

function FamiliesChart({ rows, criteria, axis, selectedId, labelId, onSelect, onClear }: {
  rows: RiFcFamily[];
  criteria: RiResolvedAbsoluteCriteria;
  axis: FamilyDoseAxis;
  selectedId: string | undefined;
  labelId: string | undefined;
  onSelect: (id: string) => void;
  onClear: () => void;
}): JSX.Element {
  const [holder, size] = usePlotSize();
  return (
    <>
      <div className="ri-families__legend">
        <div className="rifc__legend-item"><span className="rifc__legend-line" />F-C target</div>
        <div className="rifc__legend-item"><span className="rifc__legend-line rifc__legend-line--share" />{criteria.lbeTargetPercent.value}% of the target</div>
        <div className="rifc__legend-item"><span className="rifc__legend-line rifc__legend-line--floor" />Dose floor</div>
        <div className="rifc__legend-item"><span className="rifc__legend-zone" />Risk-significant zone</div>
        <div className="rifc__legend-item"><span className="rifc__legend-dot rifc__legend-dot--family" />Family: mean, 5th to 95th</div>
        <div className="rifc__legend-item"><span className="rifc__legend-dot rifc__legend-dot--significant" />Risk-significant family</div>
        <div className="rifc__legend-item"><span className="ri-families__ring" />Selected family</div>
      </div>
      <div className="ri-families__chart" ref={holder}>
        {size !== undefined && size.width > 0 && size.height > 0 && <FamiliesPlot size={size} rows={rows} criteria={criteria} axis={axis} selectedId={selectedId} labelId={labelId} onSelect={onSelect} onClear={onClear} />}
      </div>
    </>
  );
}

function FamiliesScreen(): JSX.Element {
  const { ri, upstream } = useRiWorkbook();
  const [savedFamily, setFamily] = useWorkbookView("families.family", "", TEXT_VIEW);
  const [savedPage, setPage] = useWorkbookView("families.page", 0, COUNT_VIEW);
  const [savedLabel, setLabel] = useWorkbookView("families.label", "", TEXT_VIEW);
  const criteria = criteriaSetOf(ri).absolute;
  const rows = useMemo(() => familiesInOrder(fcFamilies(ri)), [ri]);
  const total = rows.length;
  const page = Math.min(savedPage, pageCount(total) - 1);
  const selectedId = (rows.find((row) => row.view.family.id === savedFamily) ?? rows[0])?.view.family.id;
  const labelId = savedLabel.length > 0 && savedLabel === selectedId ? savedLabel : undefined;
  const axis = familyDoseAxis(ri, upstream.rc);

  function selectPoint(id: string): void {
    setFamily(id);
    setLabel(id);
    setPage(Math.floor(Math.max(0, rows.findIndex((row) => row.view.family.id === id)) / INPUT_PAGE));
  }

  function selectRow(id: string): void {
    setFamily(id);
    setLabel("");
  }

  return (
    <div className="ri-step ri-families">
      <div className="ri-families__grid">
        <div className="poscard">
          <div className="poscard__head"><WorkbookSectionHeading title="Category and F-C target" level={3} /></div>
          <FamiliesTable rows={rows} criteria={criteria} page={page} selectedId={selectedId} onSelect={selectRow} />
          {total > INPUT_PAGE && <InputPager total={total} page={page} noun="families" onPage={setPage} />}
        </div>
        <div className="poscard">
          <div className="poscard__head"><WorkbookSectionHeading title="Frequency-consequence chart" level={3} /></div>
          <FamiliesChart rows={rows} criteria={criteria} axis={axis} selectedId={selectedId} labelId={labelId} onSelect={selectPoint} onClear={() => setLabel("")} />
        </div>
      </div>
    </div>
  );
}

const EXCEEDANCE_AXIS = "Frequency of exceeding per plant-year";

const CURVE_DECADES = 9;

const LIMIT_MARK = 11;

interface CurveScale {
  shown: RiCurvePoint[];
  xLoExp: number;
  xHiExp: number;
  yLoExp: number;
  yHiExp: number;
}

function totalText(value: number): string {
  return value === 0 ? "0" : sciText(value);
}

function totalName(total: RiPlantTotal): string {
  const level = total.metric.targetId === "DOSE_100_MREM_EXCEEDANCE" ? targetLevelText(total.unit) : "";
  return level.length > 0 ? `Frequency of exceeding ${level}` : measureLabel(total.metric.label);
}

function totalAxisLabel(total: RiPlantTotal | undefined): string {
  if (total === undefined || total.measure === undefined) return "";
  const name = measureLabel(total.measure.name);
  return total.unit.length > 0 ? `${name} (${total.unit})` : name;
}

function curveLimit(total: RiPlantTotal): RiCurvePoint | undefined {
  const factor = remPerUnit(total.unit);
  const limit = total.metric.limit;
  if (total.metric.targetId !== "DOSE_100_MREM_EXCEEDANCE" || factor === undefined || limit === undefined || !(limit > 0)) return undefined;
  return { value: targetLevelIn(factor), frequency: limit };
}

function curveScale(points: RiCurvePoint[], limit: RiCurvePoint | undefined): CurveScale | undefined {
  const top = Math.max(...points.map((p) => p.frequency), limit?.frequency ?? 0);
  const shown = points.filter((p) => p.frequency >= top * Math.pow(10, -CURVE_DECADES));
  if (shown.length === 0) return undefined;
  const marks = limit === undefined ? shown : [...shown, limit];
  const xLoExp = Math.min(...marks.map((p) => decadeBelow(p.value)));
  const xHiExp = Math.max(xLoExp + 1, ...marks.map((p) => decadeAbove(p.value)));
  const yLoExp = Math.min(...marks.map((p) => decadeBelow(p.frequency)));
  const yHiExp = Math.max(yLoExp + 1, ...shown.map((p) => decadeAbove(p.frequency)), ...(limit === undefined ? [] : [decadeAbove(limit.frequency) + 1]));
  return { shown, xLoExp, xHiExp, yLoExp, yHiExp };
}

function TotalsTable({ totals, ranking, statistic, page, selectedId, onSelect }: {
  totals: RiPlantTotal[];
  ranking: boolean;
  statistic: RiStatistic;
  page: number;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}): JSX.Element {
  return (
    <div className="ri-inputs__wrap">
      <table className="postable ri-rowtable ri-inputs__table ri-families__table" aria-label="Plant totals">
        <colgroup>
          <col />
          {FREQUENCY_COLUMNS.map((column) => <col key={column.key} className="ri-totals__col--number" />)}
          {ranking ? <col className="ri-totals__col--unit" /> : (
            <>
              <col className="ri-totals__col--share" />
              <col className="ri-totals__col--within" />
            </>
          )}
        </colgroup>
        <thead>
          {ranking ? (
            <tr>
              <th>Total</th>
              {FREQUENCY_COLUMNS.map((column) => <th key={column.key}>{column.label}</th>)}
              <th>Unit</th>
            </tr>
          ) : (
            <>
              <tr>
                <th rowSpan={2}>Total</th>
                <th colSpan={FREQUENCY_COLUMNS.length} className="ri-inputs__group">Value per plant-year</th>
                <th colSpan={2} className="ri-inputs__group">{`Limit, ${statisticText(statistic)}`}</th>
              </tr>
              <tr className="ri-inputs__sub">
                {FREQUENCY_COLUMNS.map((column) => <th key={column.key}>{column.label}</th>)}
                <th>Share of limit</th>
                <th>Within limit</th>
              </tr>
            </>
          )}
        </thead>
        <tbody>
          {pageRows(totals, page).map((total) => {
            const id = total.id;
            const selected = id === selectedId;
            return (
              <tr
                key={id}
                className={selected ? "ri-families__selected" : undefined}
                aria-current={selected ? "true" : undefined}
                tabIndex={0}
                onClick={() => onSelect(id)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  onSelect(id);
                }}
              >
                <td>{totalName(total)}</td>
                {FREQUENCY_COLUMNS.map((column) => <td key={column.key}>{total.values === undefined ? "—" : totalText(total.values[column.key])}</td>)}
                {ranking ? <td>{total.totalUnit}</td> : (
                  <>
                    <td>{total.limitShare === undefined ? "—" : shareText(total.limitShare)}</td>
                    <td className={total.withinLimit === false ? "ri-families__no" : undefined}>{verdictText(total.withinLimit)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TotalsPlot({ size, scale, limit, label }: {
  size: PlotSize;
  scale: CurveScale | undefined;
  limit: RiCurvePoint | undefined;
  label: string;
}): JSX.Element {
  const W = size.width;
  const H = size.height;
  const x0 = 62;
  const x1 = W - 14;
  const yTop = 12;
  const yBot = H - 48;
  const xDecades = scale === undefined ? [] : decadesBetween(scale.xLoExp, scale.xHiExp);
  const yDecades = scale === undefined ? [] : decadesBetween(scale.yLoExp, scale.yHiExp);
  const xLoExp = xDecades[0] ?? 0;
  const yLoExp = yDecades[0] ?? 0;
  const xSpan = Math.max(1, xDecades.length - 1);
  const ySpan = Math.max(1, yDecades.length - 1);
  const xStep = tickStep(xSpan, TICK_LABEL_WIDTH, x1 - x0);
  const yStep = tickStep(ySpan, TICK_LABEL_HEIGHT, yBot - yTop);
  const mx = (value: number): number => x0 + ((log10(value) - xLoExp) / xSpan) * (x1 - x0);
  const my = (frequency: number): number => yBot + ((log10(frequency) - yLoExp) / ySpan) * (yTop - yBot);
  const mark = scale === undefined || limit === undefined ? undefined : { x: mx(limit.value), y: my(limit.frequency) };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Exceedance curve">
      {xDecades.map((p) => (<line key={`gx${p}`} className="rifc__grid" x1={mx(Math.pow(10, p))} y1={yTop} x2={mx(Math.pow(10, p))} y2={yBot} />))}
      {yDecades.map((p) => (<line key={`gy${p}`} className="rifc__grid" x1={x0} y1={my(Math.pow(10, p))} x2={x1} y2={my(Math.pow(10, p))} />))}
      {scale !== undefined && <polyline className="rifc__curve" points={scale.shown.map((p) => `${mx(p.value).toFixed(1)},${my(p.frequency).toFixed(1)}`).join(" ")} />}
      <line className="rifc__axis" x1={x0} y1={yTop} x2={x0} y2={yBot} />
      <line className="rifc__axis" x1={x0} y1={yBot} x2={x1} y2={yBot} />
      {xDecades.filter((p) => (p - xLoExp) % xStep === 0).map((p) => (<text key={`tx${p}`} className="ri-families__tick" x={mx(Math.pow(10, p))} y={yBot + 17} textAnchor="middle">{expTick(p)}</text>))}
      {yDecades.filter((p) => (p - yLoExp) % yStep === 0).map((p) => (<text key={`ty${p}`} className="ri-families__tick" x={x0 - 7} y={my(Math.pow(10, p)) + 4} textAnchor="end">{expTick(p)}</text>))}
      {mark !== undefined && <rect className="rifc__target-pt" x={mark.x - LIMIT_MARK / 2} y={mark.y - LIMIT_MARK / 2} width={LIMIT_MARK} height={LIMIT_MARK} transform={`rotate(45 ${mark.x} ${mark.y})`} />}
      <text className="ri-families__axis" x={(x0 + x1) / 2} y={H - 8} textAnchor="middle">{label}</text>
      <text className="ri-families__axis" x={-((yTop + yBot) / 2)} y={13} textAnchor="middle" transform="rotate(-90 0 0)">{EXCEEDANCE_AXIS}</text>
    </svg>
  );
}

function TotalsChart({ total }: { total: RiPlantTotal | undefined }): JSX.Element {
  const { ri, upstream } = useRiWorkbook();
  const [holder, size] = usePlotSize();
  const measure = total?.measure;
  const points = useMemo(() => (measure === undefined ? [] : exceedanceCurve(ri, measure, upstream.rc)), [ri, measure, upstream.rc]);
  const limit = total === undefined ? undefined : curveLimit(total);
  const scale = curveScale(points, limit);
  return (
    <>
      <div className="ri-families__legend">
        <div className="rifc__legend-item"><span className="rifc__legend-line rifc__legend-line--curve" />Exceedance frequency, mean</div>
        {scale !== undefined && limit !== undefined && <div className="rifc__legend-item"><span className="rifc__legend-limit" />Limit</div>}
      </div>
      <div className="ri-families__chart" ref={holder}>
        {size !== undefined && size.width > 0 && size.height > 0 && <TotalsPlot size={size} scale={scale} limit={limit} label={totalAxisLabel(total)} />}
      </div>
    </>
  );
}

function TotalsScreen(): JSX.Element {
  const { ri, upstream } = useRiWorkbook();
  const [savedTotal, setTotal] = useWorkbookView("totals.total", "", TEXT_VIEW);
  const [savedPage, setPage] = useWorkbookView("totals.page", 0, COUNT_VIEW);
  const totals = useMemo(() => plantTotals(ri, upstream.rc), [ri, upstream.rc]);
  const count = totals.length;
  const page = Math.min(savedPage, pageCount(count) - 1);
  const selected = totals.find((total) => total.id === savedTotal) ?? totals[0];
  return (
    <div className="ri-step ri-families">
      <div className="ri-families__grid">
        <div className="poscard">
          <div className="poscard__head"><WorkbookSectionHeading title="Plant totals" level={3} /></div>
          <TotalsTable
            totals={totals}
            ranking={appTypeFromMef(ri) === "baseline_risk"}
            statistic={criteriaSetOf(ri).absolute.cumulativeStatistic.value}
            page={page}
            selectedId={selected?.id}
            onSelect={setTotal}
          />
          {count > INPUT_PAGE && <InputPager total={count} page={page} noun="totals" onPage={setPage} />}
        </div>
        <div className="poscard">
          <div className="poscard__head"><WorkbookSectionHeading title="Exceedance curve" level={3} /></div>
          <TotalsChart total={selected} />
        </div>
      </div>
    </div>
  );
}

interface CauseSpec {
  id: RiBreakdownId;
  label: string;
  part: string;
}

interface CauseGroup {
  title: string;
  causes: CauseSpec[];
}

const STATE_CAUSE: CauseSpec = { id: "state", label: "Operating states", part: "Operating state" };

const HAZARD_CAUSE = "Hazard groups";

const CAUSE_GROUPS: CauseGroup[] = [
  {
    title: "Parts that add to the total",
    causes: [
      STATE_CAUSE,
      { id: "initiating", label: "Initiating events", part: "Initiating event" },
      { id: "sequence", label: "Sequences", part: "Sequence" },
      { id: "family", label: "Families", part: "Family" },
      { id: "category", label: "Release categories", part: "Release category" },
      { id: "source", label: "Reactors and sources", part: "Reactor and source" },
    ],
  },
  {
    title: "Parts that overlap",
    causes: [
      { id: "function", label: "Failed functions", part: "Failed function" },
      { id: "basicEvent", label: "Basic events", part: "Basic event" },
      { id: "eventCategory", label: "Basic event categories", part: "Basic event category" },
      { id: "equipment", label: "Component failures", part: "Component failure" },
      { id: "ccf", label: "Common-cause failures", part: "Common-cause failure" },
      { id: "human", label: "Human errors", part: "Human error" },
      { id: "maintenance", label: "Maintenance unavailability", part: "Maintenance unavailability" },
    ],
  },
];

const CAUSE_SPECS: CauseSpec[] = CAUSE_GROUPS.flatMap((group) => group.causes);

const PER_PLANT_YEAR = "per plant-year";

function unbrokenRate(text: string): string {
  return text.split(PER_PLANT_YEAR).join("per\u00a0plant-year");
}

function causeValueHead(total: RiPlantTotal | undefined, ranking: boolean, noun = "Value"): string {
  if (!ranking || total === undefined || total.totalUnit === PER_PLANT_YEAR) return unbrokenRate(`${noun} ${PER_PLANT_YEAR}`);
  return unbrokenRate(`${noun}, ${total.totalUnit}`);
}

function CausesTable({ causes, selectedId, onSelect }: {
  causes: RiCause[];
  selectedId: RiBreakdownId;
  onSelect: (id: RiBreakdownId) => void;
}): JSX.Element {
  return (
    <div className="ri-inputs__wrap">
      <table className="postable ri-rowtable ri-inputs__table ri-families__table ri-causes__table" aria-label="Causes">
        <colgroup>
          <col />
          <col className="ri-causes__col--parts" />
          <col className="ri-causes__col--significant" />
        </colgroup>
        <thead>
          <tr>
            <th>Cause</th>
            <th>Parts</th>
            <th>Risk-significant</th>
          </tr>
        </thead>
        <tbody>
          {CAUSE_GROUPS.map((group) => (
            <Fragment key={group.title}>
              <tr className="ri-causes__group"><th colSpan={3} scope="colgroup">{group.title}</th></tr>
              {group.causes.map((spec) => {
                const id = spec.id;
                const cause = causes.find((c) => c.id === id);
                const selected = id === selectedId;
                return (
                  <Fragment key={id}>
                    <tr
                      className={selected ? "ri-families__selected" : undefined}
                      aria-current={selected ? "true" : undefined}
                      tabIndex={0}
                      onClick={() => onSelect(id)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        onSelect(id);
                      }}
                    >
                      <td>{spec.label}</td>
                      <td>{cause === undefined ? "—" : cause.parts.length}</td>
                      <td>{cause === undefined || !cause.tested ? "—" : cause.parts.filter((part) => part.significant === true).length}</td>
                    </tr>
                    {spec === STATE_CAUSE && (
                      <tr className="ri-causes__soon">
                        <td><span className="ri-causes__dim">{HAZARD_CAUSE}</span></td>
                        <td colSpan={2}><span className="ri-causes__tag">{COMING_SOON}</span></td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PartsTable({ spec, parts, page, ranking, valueHead, statistic, nameOf }: {
  spec: CauseSpec;
  parts: RiCausePart[];
  page: number;
  ranking: boolean;
  valueHead: string;
  statistic: RiStatistic;
  nameOf: (key: string) => string;
}): JSX.Element {
  return (
    <div className="ri-inputs__wrap">
      <table className={`postable ri-rowtable ri-inputs__table ri-causes__parts${ranking ? " ri-causes__parts--ranking" : ""}`} aria-label="Parts">
        <colgroup>
          <col />
          <col className="ri-causes__col--value" />
          <col className="ri-causes__col--share" />
          {!ranking && <col className="ri-causes__col--share" />}
          <col className="ri-causes__col--flag" />
        </colgroup>
        <thead>
          {ranking ? (
            <tr>
              <th>{spec.part}</th>
              <th>{valueHead}</th>
              <th>Share of total</th>
              <th>Risk-significant</th>
            </tr>
          ) : (
            <>
              <tr>
                <th rowSpan={2}>{spec.part}</th>
                <th rowSpan={2}>{valueHead}</th>
                <th rowSpan={2}>Share of total</th>
                <th colSpan={2} className="ri-inputs__group">{`Risk significance, ${statisticText(statistic)}`}</th>
              </tr>
              <tr className="ri-inputs__sub">
                <th>Share of limit</th>
                <th>Risk-significant</th>
              </tr>
            </>
          )}
        </thead>
        <tbody>
          {pageRows(parts, page).map((part) => {
            const name = nameOf(part.key);
            return (
              <tr key={part.key}>
                <td className={spec.id === "sequence" ? "ri-inputs__code" : undefined}>{name.length > 0 ? name : "—"}</td>
                <td>{totalText(part.value)}</td>
                <td>{shareText(part.share)}</td>
                {!ranking && <td>{shareText(part.limitShare)}</td>}
                <td className={part.significant === true ? "ri-causes__yes" : undefined}>{verdictText(part.significant)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function useCauseNames(): (cause: RiBreakdownId, key: string) => string {
  const { ri } = useRiWorkbook();
  const names = useInputNames();
  const releases = useReleaseNames();
  const families = useMemo(() => new Map((ri.inputs?.families ?? []).map((family): [string, string] => [family.id, familyName(family)])), [ri.inputs]);
  return useCallback((cause: RiBreakdownId, key: string): string => {
    switch (cause) {
      case "state": return names.states.get(key) ?? key;
      case "initiating": return names.initiators.get(key) ?? key;
      case "family": return families.get(key) ?? key;
      case "category": return releases.get(key) ?? key;
      case "function": return names.functions.get(key) ?? key;
      default: return key;
    }
  }, [names, releases, families]);
}

function CausesScreen(): JSX.Element {
  const { ri, upstream } = useRiWorkbook();
  const causeName = useCauseNames();
  const [savedTotal, setTotal] = useWorkbookView("totals.total", "", TEXT_VIEW);
  const [savedCause, setCause] = useWorkbookView("causes.cause", "", TEXT_VIEW);
  const [savedPage, setPage] = useWorkbookView("causes.page", 0, COUNT_VIEW);
  const totals = useMemo(() => plantTotals(ri, upstream.rc), [ri, upstream.rc]);
  const total = totals.find((entry) => entry.id === savedTotal) ?? totals[0];
  const causes = useMemo(() => (total === undefined ? [] : causesOf(ri, total)), [ri, total]);
  const spec = CAUSE_SPECS.find((entry) => entry.id === savedCause) ?? STATE_CAUSE;
  const ranking = appTypeFromMef(ri) === "baseline_risk";
  const id = spec.id;
  const parts = causes.find((cause) => cause.id === id)?.parts ?? [];
  const count = parts.length;
  const page = Math.min(savedPage, pageCount(count) - 1);

  return (
    <div className="ri-step ri-causes">
      <div className="ri-causes__grid">
        <div className="poscard">
          <div className="poscard__head"><WorkbookSectionHeading title="Causes" level={3} /></div>
          {total !== undefined && (
            <div className="ri-inputs__fields">
              <label className="ri-inputs__field">
                <span>Total</span>
                <select className="posfield__select" value={total.id} onChange={(e) => { setTotal(e.target.value); setPage(0); }}>
                  {totals.map((entry) => <option key={entry.id} value={entry.id}>{totalName(entry)}</option>)}
                </select>
              </label>
            </div>
          )}
          <CausesTable causes={causes} selectedId={id} onSelect={(next) => { setCause(next); setPage(0); }} />
        </div>
        <div className="poscard">
          <div className="poscard__head"><WorkbookSectionHeading title="Parts" level={3} /></div>
          <PartsTable
            spec={spec}
            parts={parts}
            page={page}
            ranking={ranking}
            valueHead={causeValueHead(total, ranking)}
            statistic={criteriaSetOf(ri).absolute.sscCumulativeStatistic.value}
            nameOf={(key) => causeName(id, key)}
          />
          {count > INPUT_PAGE && <InputPager total={count} page={page} noun="parts" onPage={setPage} />}
        </div>
      </div>
    </div>
  );
}

const HAZARD_OPTION = `${HAZARD_CAUSE}, ${COMING_SOON.toLowerCase()}`;

const UNCERTAINTY_START: RiUncertaintyCauseId = "family";

const FACTOR_START = 2;

const FACTOR_VIEW = jsonView<number>(z.number().finite().positive());

const CHANGE_FLOOR_PERCENT = 0.005;

const RANGE_STEPS = [1, 2, 5];

const LINEAR_INTERVALS = 4;

const TICK_GAP = 8;

interface RangeTick {
  id: number;
  position: number;
  text: string;
  decade: boolean;
}

interface RangeAxis {
  log: boolean;
  ticks: RangeTick[];
  positionOf: (value: number) => number;
}

function rangeStepAt(index: number): number {
  const count = RANGE_STEPS.length;
  return ((index % count) + count) % count;
}

function rangeMark(index: number): number {
  return (RANGE_STEPS.find((_, at) => at === rangeStepAt(index)) ?? 1) * Math.pow(10, Math.floor(index / RANGE_STEPS.length));
}

function logAxis(values: number[]): RangeAxis | undefined {
  const positive = values.filter((value) => Number.isFinite(value) && value > 0);
  if (positive.length === 0) return undefined;
  const lowest = Math.min(...positive);
  const highest = Math.max(...positive);
  let first = Math.floor(Math.log10(lowest)) * RANGE_STEPS.length;
  while (rangeMark(first) > lowest) first -= 1;
  while (rangeMark(first + 1) <= lowest) first += 1;
  let last = first + 1;
  while (rangeMark(last) < highest) last += 1;
  const from = Math.log10(rangeMark(first));
  const span = Math.log10(rangeMark(last)) - from;
  const positionOf = (value: number): number => ((Math.log10(value) - from) / span) * 100;
  const ticks: RangeTick[] = [];
  for (let index = first; index <= last; index += 1) {
    const mark = rangeMark(index);
    ticks.push({ id: index, position: positionOf(mark), text: sciText(mark), decade: rangeStepAt(index) === 0 });
  }
  return { log: true, ticks, positionOf };
}

function linearAxis(highest: number): RangeAxis | undefined {
  if (!Number.isFinite(highest) || !(highest > 0)) return undefined;
  const least = highest / LINEAR_INTERVALS;
  const power = Math.pow(10, Math.floor(Math.log10(least)));
  const step = [...RANGE_STEPS, 10].map((multiple) => multiple * power).find((candidate) => candidate >= least) ?? 10 * power;
  const intervals = Math.ceil(highest / step);
  const top = intervals * step;
  const ticks: RangeTick[] = [];
  for (let index = 0; index <= intervals; index += 1) {
    ticks.push({ id: index, position: (index / intervals) * 100, text: index === 0 ? "0" : sciText(index * step), decade: true });
  }
  return { log: false, ticks, positionOf: (value) => (value / top) * 100 };
}

function rangePosition(axis: RangeAxis, value: number): number {
  const position = axis.positionOf(value);
  return position > 0 ? Math.min(100, position) : 0;
}

interface TickBox {
  tick: RangeTick;
  left: number;
  right: number;
}

function tickGap(boxes: TickBox[]): number {
  let least = Number.POSITIVE_INFINITY;
  let last: TickBox | undefined;
  for (const box of boxes) {
    if (last !== undefined) least = Math.min(least, box.left - last.right);
    last = box;
  }
  return least;
}

function shownTickIds(holder: HTMLElement, axis: RangeAxis): Set<number> {
  const boxes = axis.ticks.flatMap((tick, index): TickBox[] => {
    const label = holder.children.item(index);
    if (label === null) return [];
    const rect = label.getBoundingClientRect();
    return [{ tick, left: rect.left, right: rect.right }];
  });
  let kept = boxes;
  if (axis.log && tickGap(kept) < TICK_GAP) {
    const decades = kept.filter((box) => box.tick.decade);
    kept = decades.length > 1 ? decades : boxes.filter((_, at) => at === 0 || at === boxes.length - 1);
  }
  for (let every = 2; kept.length > 2 && tickGap(kept) < TICK_GAP; every += 1) {
    const step = every;
    kept = kept.filter((_, at) => at % step === 0);
  }
  return new Set(kept.map((box) => box.tick.id));
}

function sameTickIds(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

function useShownTicks(axis: RangeAxis | undefined): [RefObject<HTMLDivElement>, ReadonlySet<number> | undefined] {
  const ref = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<{ axis: RangeAxis; ids: ReadonlySet<number> }>();
  useLayoutEffect(() => {
    const holder = ref.current;
    if (holder === null || axis === undefined) return undefined;
    let live = true;
    function measure(box: HTMLDivElement, drawn: RangeAxis): void {
      const ids = shownTickIds(box, drawn);
      setHeld((current) => (current !== undefined && current.axis === drawn && sameTickIds(current.ids, ids) ? current : { axis: drawn, ids }));
    }
    measure(holder, axis);
    void document.fonts.ready.then(() => {
      if (live) measure(holder, axis);
    });
    if (typeof ResizeObserver === "undefined") return () => { live = false; };
    const observer = new ResizeObserver(() => measure(holder, axis));
    observer.observe(holder);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [axis]);
  return [ref, held !== undefined && held.axis === axis ? held.ids : undefined];
}

function RangeAxisHead({ axis, shown, holder }: {
  axis: RangeAxis | undefined;
  shown: ReadonlySet<number> | undefined;
  holder: RefObject<HTMLDivElement>;
}): JSX.Element {
  return (
    <th className="ri-range__axis">
      <div className="ri-range__ticks" ref={holder}>
        {axis?.ticks.map((tick) => (
          <span key={tick.id} className={shown === undefined || shown.has(tick.id) ? undefined : "ri-range__tick--off"} style={{ left: `${tick.position}%` }}>{tick.text}</span>
        ))}
      </div>
    </th>
  );
}

function RangeBar({ axis, shown, from, to, base }: {
  axis: RangeAxis | undefined;
  shown: ReadonlySet<number> | undefined;
  from: number;
  to: number;
  base: number;
}): JSX.Element {
  if (axis === undefined) return <td className="ri-range__cell" />;
  const low = rangePosition(axis, Math.min(from, to));
  const high = rangePosition(axis, Math.max(from, to));
  return (
    <td className="ri-range__cell">
      <div className="ri-range__track">
        {axis.ticks.map((tick) => (shown === undefined || shown.has(tick.id)) && <span key={tick.id} className="ri-range__grid" style={{ left: `${tick.position}%` }} />)}
        <span className="ri-range__bar" style={{ left: `${low}%`, width: `${high - low}%` }} />
        <span className="ri-range__base" style={{ left: `${rangePosition(axis, base)}%` }} />
      </div>
    </td>
  );
}

function RangeLegend({ bar }: { bar: string }): JSX.Element {
  return (
    <div className="ri-families__legend">
      <div className="rifc__legend-item"><span className="ri-range__swatch" />{bar}</div>
      <div className="rifc__legend-item"><span className="ri-range__basemark" />Base total</div>
    </div>
  );
}

function TotalPicker({ totals, total, onTotal }: {
  totals: RiPlantTotal[];
  total: RiPlantTotal;
  onTotal: (id: string) => void;
}): JSX.Element {
  return (
    <label className="ri-inputs__field">
      <span>Total</span>
      <select className="posfield__select" value={total.id} onChange={(e) => onTotal(e.target.value)}>
        {totals.map((entry) => <option key={entry.id} value={entry.id}>{totalName(entry)}</option>)}
      </select>
    </label>
  );
}

function FactorBox({ value, onCommit }: { value: number; onCommit: (value: number) => void }): JSX.Element {
  const [rejected, setRejected] = useState(0);
  return (
    <WorkbookInput
      key={rejected}
      className="posfield__input ri-range__factor"
      type="number"
      step="any"
      value={String(value)}
      onChange={(e) => {
        const next = typedNumber(e.target.value);
        if (next === undefined || !(next > 0) || next === value) {
          setRejected((count) => count + 1);
          return;
        }
        onCommit(next);
      }}
    />
  );
}

function ratioText(ratio: number): string {
  return String(Number(ratio.toPrecision(3)));
}

function changeText(change: number): string {
  const percent = Number((Math.abs(change) * 100).toPrecision(3));
  if (percent < CHANGE_FLOOR_PERCENT) return "0%";
  return `${change > 0 ? "+" : "−"}${percent}%`;
}

function partNameClass(cause: RiBreakdownId): string | undefined {
  return cause === "sequence" ? "ri-inputs__code" : undefined;
}

function UncertaintyCard({ picker, listed, cause, onCause, page, onPage, base, valueHead, nameOf }: {
  picker: ReactNode;
  listed: RiUncertaintyCause[];
  cause: RiUncertaintyCause;
  onCause: (id: string) => void;
  page: number;
  onPage: (page: number) => void;
  base: number;
  valueHead: string;
  nameOf: (cause: RiBreakdownId, key: string) => string;
}): JSX.Element {
  const rows = cause.rows;
  const axis = useMemo(() => logAxis([base, ...rows.flatMap((row) => [row.low, row.high])]), [base, rows]);
  const [holder, shown] = useShownTicks(axis);
  const count = rows.length;
  const shownPage = Math.min(page, pageCount(count) - 1);
  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Uncertainty by cause" level={3} /></div>
      <div className="ri-range__top">
        <div className="ri-inputs__fields">
          {picker}
          <label className="ri-inputs__field">
            <span>Cause</span>
            <select className="posfield__select" value={cause.id} onChange={(e) => onCause(e.target.value)}>
              <option disabled>{HAZARD_OPTION}</option>
              {listed.map((entry) => <option key={entry.id} value={entry.id}>{CAUSE_SPECS.find((spec) => spec.id === entry.id)?.label ?? entry.id}</option>)}
            </select>
          </label>
        </div>
        <RangeLegend bar="Part from 5th to 95th" />
      </div>
      <div className="ri-inputs__wrap">
        <table className="postable ri-rowtable ri-inputs__table ri-range ri-range--uncertainty" aria-label="Uncertainty by cause">
          <colgroup>
            <col />
            <col className="ri-range__col--input" />
            <col className="ri-range__col--value" />
            <col className="ri-range__col--value" />
            <col className="ri-range__col--ratio" />
            <col className="ri-range__col--axis" />
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2}>{CAUSE_SPECS.find((spec) => spec.id === cause.id)?.part ?? cause.id}</th>
              <th rowSpan={2}>Input</th>
              <th colSpan={4} className="ri-inputs__group">{valueHead}</th>
            </tr>
            <tr className="ri-inputs__sub">
              <th>Part at 5th</th>
              <th>Part at 95th</th>
              <th>Ratio</th>
              <RangeAxisHead axis={axis} shown={shown} holder={holder} />
            </tr>
          </thead>
          <tbody>
            {pageRows(rows, shownPage).map((row) => {
              const name = nameOf(cause.id, row.key);
              return (
                <tr key={`${row.key}:${row.input}`}>
                  <td className={partNameClass(cause.id)}>{name.length > 0 ? name : "—"}</td>
                  <td>{row.input}</td>
                  <td>{totalText(row.low)}</td>
                  <td>{totalText(row.high)}</td>
                  <td>{ratioText(row.ratio)}</td>
                  <RangeBar axis={axis} shown={shown} from={row.low} to={row.high} base={base} />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {count > INPUT_PAGE && <InputPager total={count} page={shownPage} noun="parts" onPage={onPage} />}
    </div>
  );
}

function SensitivityCard({ picker, specs, spec, onCause, factor, onFactor, rows, page, onPage, base, valueHead, nameOf }: {
  picker: ReactNode;
  specs: CauseSpec[];
  spec: CauseSpec;
  onCause: (id: string) => void;
  factor: number;
  onFactor: (factor: number) => void;
  rows: RiSensitivityRow[];
  page: number;
  onPage: (page: number) => void;
  base: number | undefined;
  valueHead: string;
  nameOf: (cause: RiBreakdownId, key: string) => string;
}): JSX.Element {
  const scales = causeScales(spec.id);
  const axis = useMemo(() => (base === undefined ? undefined : linearAxis(Math.max(base, ...rows.map((row) => row.scaled ?? 0)))), [base, rows]);
  const [holder, shown] = useShownTicks(axis);
  const count = rows.length;
  const shownPage = Math.min(page, pageCount(count) - 1);
  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Sensitivity by cause" level={3} /></div>
      <div className="ri-range__top">
        <div className="ri-inputs__fields">
          {picker}
          <label className="ri-inputs__field">
            <span>Cause</span>
            <select className="posfield__select" value={spec.id} onChange={(e) => onCause(e.target.value)}>
              {CAUSE_GROUPS.map((group) => {
                const hazard = group.causes.includes(STATE_CAUSE);
                const options = group.causes.filter((entry) => specs.includes(entry));
                if (options.length === 0 && !hazard) return null;
                return (
                  <optgroup key={group.title} label={group.title}>
                    {options.filter((entry) => entry === STATE_CAUSE).map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                    {hazard && <option disabled>{HAZARD_OPTION}</option>}
                    {options.filter((entry) => entry !== STATE_CAUSE).map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                  </optgroup>
                );
              })}
            </select>
          </label>
          {scales && (
            <label className="ri-inputs__field">
              <span>Factor</span>
              <FactorBox value={factor} onCommit={onFactor} />
            </label>
          )}
        </div>
        <RangeLegend bar={scales ? `Part from zero to ${factor} times` : "Part from zero to its value"} />
      </div>
      <div className="ri-inputs__wrap">
        <table className={`postable ri-rowtable ri-inputs__table ri-range ${scales ? "ri-range--scaled" : "ri-range--zero"}`} aria-label="Sensitivity by cause">
          <colgroup>
            <col />
            <col className="ri-range__col--value" />
            {scales && <col className="ri-range__col--value" />}
            <col className="ri-range__col--axis" />
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2}>{spec.part}</th>
              <th colSpan={scales ? 3 : 2} className="ri-inputs__group">{valueHead}</th>
            </tr>
            <tr className="ri-inputs__sub">
              <th>Part at zero</th>
              {scales && <th>{`Part times ${factor}`}</th>}
              <RangeAxisHead axis={axis} shown={shown} holder={holder} />
            </tr>
          </thead>
          <tbody>
            {pageRows(base === undefined ? [] : rows, shownPage).map((row) => {
              const name = nameOf(spec.id, row.key);
              const origin = base ?? row.zero;
              const end = row.scaled ?? origin;
              return (
                <tr key={row.key}>
                  <td className={partNameClass(spec.id)}>{name.length > 0 ? name : "—"}</td>
                  <td>{totalText(row.zero)}</td>
                  {scales && <td>{totalText(end)}</td>}
                  <RangeBar axis={axis} shown={shown} from={row.zero} to={end} base={origin} />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {count > INPUT_PAGE && <InputPager total={count} page={shownPage} noun="parts" onPage={onPage} />}
    </div>
  );
}

function CasesCard({ rows, page, onPage, base, ranking, valueHead }: {
  rows: RiCaseRow[];
  page: number;
  onPage: (page: number) => void;
  base: number;
  ranking: boolean;
  valueHead: string;
}): JSX.Element {
  const axis = useMemo(() => logAxis([base, ...rows.map((row) => row.value)]), [base, rows]);
  const [holder, shown] = useShownTicks(axis);
  const count = rows.length;
  const shownPage = Math.min(page, pageCount(count) - 1);
  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Cases from ESQ" level={3} /></div>
      <div className="ri-range__top ri-range__top--plain">
        <RangeLegend bar="Base total to case total" />
      </div>
      <div className="ri-inputs__wrap">
        <table className={`postable ri-rowtable ri-inputs__table ri-range ${ranking ? "ri-range--cases-ranking" : "ri-range--cases"}`} aria-label="Cases from ESQ">
          <colgroup>
            <col />
            <col className="ri-range__col--value" />
            <col className="ri-range__col--change" />
            <col className="ri-range__col--axis" />
            {!ranking && <col className="ri-range__col--share" />}
            {!ranking && <col className="ri-range__col--verdict" />}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2}>Case</th>
              <th colSpan={3} className="ri-inputs__group">{valueHead}</th>
              {!ranking && <th colSpan={2} className="ri-inputs__group">{`Limit, ${statisticText("MEAN")}`}</th>}
            </tr>
            <tr className="ri-inputs__sub">
              <th>Value</th>
              <th>Change</th>
              <RangeAxisHead axis={axis} shown={shown} holder={holder} />
              {!ranking && <th>Share of limit</th>}
              {!ranking && <th>Within limit</th>}
            </tr>
          </thead>
          <tbody>
            {pageRows(rows, shownPage).map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{totalText(row.value)}</td>
                <td>{changeText(row.change)}</td>
                <RangeBar axis={axis} shown={shown} from={base} to={row.value} base={base} />
                {!ranking && <td>{shareText(row.limitShare)}</td>}
                {!ranking && <td className={row.withinLimit === false ? "ri-range__no" : undefined}>{verdictText(row.withinLimit)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {count > INPUT_PAGE && <InputPager total={count} page={shownPage} noun="cases" onPage={onPage} />}
    </div>
  );
}

interface SampledReading {
  sampled: RiSampledFrequencies | undefined;
  pending: boolean;
}

const SAMPLED_READS = new WeakMap<EventSequenceQuantification, Promise<RiSampledFrequencies | undefined>>();

function readSampledFrequencies(esqId: string, runId: string, esq: EventSequenceQuantification): Promise<RiSampledFrequencies | undefined> {
  const started = SAMPLED_READS.get(esq);
  if (started !== undefined) return started;
  const reading = loadLinkedEsqUncertainty(esqId, runId)
    .then((result) => (result === undefined ? undefined : sampledFrequencies(result)))
    .catch(() => {
      SAMPLED_READS.delete(esq);
      return undefined;
    });
  SAMPLED_READS.set(esq, reading);
  return reading;
}

function useSampledFrequencies(): SampledReading {
  const { ri, upstream } = useRiWorkbook();
  const esqId = applicationContextOf(ri).linkedWorkbooks.ESQ;
  const esq = upstream.esq;
  const runId = esq?.uncertaintyWork?.run?.runId;
  const [held, setHeld] = useState<{ esq: EventSequenceQuantification; sampled: RiSampledFrequencies | undefined }>();
  useEffect(() => {
    if (esqId === undefined || esq === undefined || runId === undefined) return undefined;
    let live = true;
    void readSampledFrequencies(esqId, runId, esq).then((sampled) => {
      if (live) setHeld({ esq, sampled });
    });
    return () => {
      live = false;
    };
  }, [esqId, esq, runId]);
  const wanted = esqId !== undefined && esq !== undefined && runId !== undefined;
  const read = held !== undefined && held.esq === esq;
  return { sampled: read ? held.sampled : undefined, pending: wanted && !read };
}

function UncertaintyStepScreen(): JSX.Element {
  const { ri, upstream } = useRiWorkbook();
  const nameOf = useCauseNames();
  const reading = useSampledFrequencies();
  const [savedTotal, setTotal] = useWorkbookView("totals.total", "", TEXT_VIEW);
  const [savedUncertainty, setUncertainty] = useWorkbookView<string>("uncertainty.cause", UNCERTAINTY_START, TEXT_VIEW);
  const [uncertaintyPage, setUncertaintyPage] = useWorkbookView("uncertainty.page", 0, COUNT_VIEW);
  const [savedSensitivity, setSensitivity] = useWorkbookView("uncertainty.sensitivity.cause", "", TEXT_VIEW);
  const [sensitivityPage, setSensitivityPage] = useWorkbookView("uncertainty.sensitivity.page", 0, COUNT_VIEW);
  const [factor, setFactor] = useWorkbookView("uncertainty.sensitivity.factor", FACTOR_START, FACTOR_VIEW);
  const [casesPage, setCasesPage] = useWorkbookView("uncertainty.cases.page", 0, COUNT_VIEW);
  const totals = useMemo(() => plantTotals(ri, upstream.rc), [ri, upstream.rc]);
  const total = totals.find((entry) => entry.id === savedTotal) ?? totals[0];
  const sampled = reading.sampled;
  const uncertainty = useMemo(() => (total === undefined ? [] : uncertaintyCauses(ri, total, sampled)), [ri, total, sampled]);
  const sensitivity = useMemo(() => (total === undefined ? [] : sensitivityCauses(ri, total)), [ri, total]);
  const cases = useMemo(() => (total === undefined ? [] : caseRows(total, upstream.esq)), [total, upstream.esq]);
  const ranking = appTypeFromMef(ri) === "baseline_risk";
  const base = total?.values?.mean;
  const valueHead = causeValueHead(total, ranking, "Total");
  const listed = uncertainty.filter((cause) => cause.rows.length > 0 || (reading.pending && cause.id === savedUncertainty));
  const uncertaintyCause = listed.find((cause) => cause.id === savedUncertainty) ?? listed.find((cause) => cause.id === UNCERTAINTY_START) ?? listed[0];
  const specs = CAUSE_SPECS.filter((entry) => entry.id !== "eventCategory" && (sensitivity.length === 0 || sensitivity.some((cause) => cause.id === entry.id)));
  const spec = specs.find((entry) => entry.id === savedSensitivity) ?? specs[0] ?? STATE_CAUSE;
  const sensitivityCause = sensitivity.find((cause) => cause.id === spec.id);
  const sensitivityList = useMemo(
    () => (total === undefined || sensitivityCause === undefined ? [] : sensitivityRows(total, sensitivityCause, factor)),
    [total, sensitivityCause, factor],
  );

  function chooseTotal(id: string): void {
    setTotal(id);
    setUncertaintyPage(0);
    setSensitivityPage(0);
    setCasesPage(0);
  }

  const picker = total === undefined ? null : <TotalPicker totals={totals} total={total} onTotal={chooseTotal} />;
  return (
    <div className="ri-step ri-step--page">
      {uncertaintyCause !== undefined && base !== undefined && (
        <UncertaintyCard
          picker={picker}
          listed={listed}
          cause={uncertaintyCause}
          onCause={(id) => { setUncertainty(id); setUncertaintyPage(0); }}
          page={uncertaintyPage}
          onPage={setUncertaintyPage}
          base={base}
          valueHead={valueHead}
          nameOf={nameOf}
        />
      )}
      <SensitivityCard
        picker={uncertaintyCause !== undefined && base !== undefined ? null : picker}
        specs={specs}
        spec={spec}
        onCause={(id) => { setSensitivity(id); setSensitivityPage(0); }}
        factor={factor}
        onFactor={setFactor}
        rows={sensitivityList}
        page={sensitivityPage}
        onPage={setSensitivityPage}
        base={base}
        valueHead={valueHead}
        nameOf={nameOf}
      />
      {cases.length > 0 && base !== undefined && (
        <CasesCard rows={cases} page={casesPage} onPage={setCasesPage} base={base} ranking={ranking} valueHead={valueHead} />
      )}
    </div>
  );
}

export {
  ApplicationScreen,
  CausesScreen,
  UncertaintyStepScreen,
  FamiliesScreen,
  TotalsScreen,
  InputsScreen,
  CriteriaDrawer,
  type RiDrawerContext,
};
