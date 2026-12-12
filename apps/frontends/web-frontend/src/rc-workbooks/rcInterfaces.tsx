import { Fragment, JSX, useEffect, useRef, useState } from "react";
import type { RadiologicalConsequenceAnalysis, RcLinkedWorkbooks } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { HANDOFF_ELEMENT_CODES, importedSections } from "interfaces-mef-types/technical-element-handoff";
import { blankRcMetric, nextRcMetricId, rcMetricMatchesMeasure } from "interfaces-shared-types/rc-workbooks/metrics";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { useRcWorkbook } from "./rcWorkbookContext";
import { RC_LINK_CODES, RC_LINK_ROUTES, loadRcLinkReplacement, rcExampleLinkLabel, type RcLinkCode, type RcMutation } from "./rcLinks";
import type { RcDrawerContext } from "./rcScreens";

interface PendingLink {
  code: RcLinkCode;
  workbookId: string;
  replaced: string;
  replace: RcMutation;
}

function withLinkedWorkbook(rc: RadiologicalConsequenceAnalysis, code: RcLinkCode, id: string): RadiologicalConsequenceAnalysis {
  const current: RcLinkedWorkbooks = rc.linkedWorkbooks ?? {};
  const next: RcLinkedWorkbooks = {};
  RC_LINK_CODES.forEach((candidate) => {
    const value = candidate === code ? id : current[candidate];
    if (value !== undefined && value.length > 0) next[candidate] = value;
  });
  return { ...rc, linkedWorkbooks: next };
}

function RcSourcesCard(): JSX.Element {
  const { rc, editable, mutateRc, links, setSourceTermDraft } = useRcWorkbook();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<RcLinkCode | null>(null);
  const [pending, setPending] = useState<PendingLink | null>(null);
  const latestMutate = useRef(mutateRc);

  useEffect(() => {
    latestMutate.current = mutateRc;
  }, [mutateRc]);

  function applyLink(code: RcLinkCode, id: string, replace: RcMutation): void {
    latestMutate.current((draft) => withLinkedWorkbook(replace(draft), code, id));
  }

  function onLink(code: RcLinkCode, id: string): void {
    if (!editable) return;
    setFailed(null);
    setPending(null);
    if (id.length === 0) {
      applyLink(code, id, (draft) => draft);
      return;
    }
    setBusy(true);
    loadRcLinkReplacement(code, id, rc)
      .then((replacement) => {
        if (replacement.replaced === undefined) applyLink(code, id, replacement.replace);
        else setPending({ code, workbookId: id, replaced: replacement.replaced, replace: replacement.replace });
      })
      .catch(() => setFailed(code))
      .finally(() => setBusy(false));
  }

  function confirmPending(): void {
    if (pending === null) return;
    setPending(null);
    if (pending.code === "MS") rc.releaseCategoryToConsequence.releaseCategoryInputs.forEach((category) => setSourceTermDraft(category.releaseCategory, undefined));
    applyLink(pending.code, pending.workbookId, pending.replace);
  }

  return (
    <div className="poscard rc-handoff__wide-card">
      <div className="poscard__head"><WorkbookSectionHeading title="Sources" level={3} /></div>
      <table className="postable rc-sources" aria-label="Sources">
        <thead>
          <tr><th>Element</th><th>Workbook</th><th>RC reads</th><th><span className="rc-sources__sr-only">Open</span></th></tr>
        </thead>
        <tbody>
          {RC_LINK_CODES.map((code) => {
            const options = links.options[code];
            const linkedId = rc.linkedWorkbooks?.[code];
            const linkedOption = options.find((workbook) => workbook.id === linkedId);
            const exampleLabel = linkedId === undefined ? undefined : rcExampleLinkLabel(linkedId);
            const nothingToLink = options.length === 0 && linkedId === undefined;
            const unavailable = failed === code || (links.unavailable ?? []).includes(code);
            const waiting = pending !== null && pending.code === code ? pending : null;
            return (
              <Fragment key={code}>
                <tr>
                  <td className="rc-sources__code">{HANDOFF_ELEMENT_CODES[code]}</td>
                  <td>
                    <select
                      className="posfield__select"
                      aria-label={`${code} workbook`}
                      value={waiting !== null ? waiting.workbookId : linkedId ?? ""}
                      disabled={!editable || nothingToLink || busy}
                      onChange={(event) => onLink(code, event.target.value)}
                    >
                      <option value="">{nothingToLink ? `No ${code} workbooks in this project` : "Not linked"}</option>
                      {exampleLabel !== undefined && linkedId !== undefined && <option value={linkedId}>{exampleLabel}</option>}
                      {options.map((workbook) => <option key={workbook.id} value={workbook.id}>{workbook.name}</option>)}
                      {linkedId !== undefined && linkedOption === undefined && exampleLabel === undefined && <option value={linkedId}>{`${code} workbook not in this project`}</option>}
                    </select>
                    {unavailable && <span className="rc-sources__error" role="alert">Linked workbook unavailable</span>}
                  </td>
                  <td className="rc-sources__reads">
                    {importedSections("RC", code).map((section) => <span key={section.key} className="wbhandoff__chip posmono">{section.name}</span>)}
                  </td>
                  <td className="rc-sources__open">
                    {linkedOption !== undefined && <a className="posnav__btn posnav__btn--sm" href={`${RC_LINK_ROUTES[code]}/${linkedOption.id}`} target="_blank" rel="noopener noreferrer">Open</a>}
                  </td>
                </tr>
                {waiting !== null && (
                  <tr className="rc-sources__confirm">
                    <td colSpan={4}>
                      <div className="rc-link-confirm" role="group" aria-label="Confirm the link">
                        <span>Linking replaces {waiting.replaced}.</span>
                        <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" disabled={busy} onClick={confirmPending}>Link {options.find((workbook) => workbook.id === waiting.workbookId)?.name ?? code}</button>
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

function RcRiMeasuresCard({ openDrawer }: { openDrawer: (ctx: RcDrawerContext) => void }): JSX.Element | null {
  const { rc, editable, mutateRc, links, linked } = useRcWorkbook();
  const metrics = rc.scope.metrics ?? [];
  const measures = (linked.ri === undefined ? [] : links.riMeasures ?? []).filter((measure) => !metrics.some((metric) => rcMetricMatchesMeasure(metric.name, measure)));
  if (measures.length === 0) return null;

  function rename(metricId: string, name: string): void {
    mutateRc((draft) => ({ ...draft, scope: { ...draft.scope, metrics: (draft.scope.metrics ?? []).map((metric) => metric.id === metricId ? { ...metric, name } : metric) } }));
  }
  function addMetric(name: string): void {
    const id = nextRcMetricId(metrics);
    mutateRc((draft) => ({ ...draft, scope: { ...draft.scope, metrics: [...(draft.scope.metrics ?? []), { id, ...blankRcMetric, name }] } }));
    openDrawer({ kind: "metric", id });
  }

  return (
    <div className="poscard rc-handoff__wide-card">
      <div className="poscard__head"><WorkbookSectionHeading title="RI consequence measures" level={3} /></div>
      <table className="postable rc-measures" aria-label="RI consequence measures">
        <thead><tr><th>Measure</th><th>Metric that supplies it</th></tr></thead>
        <tbody>{measures.map((measure) => (
          <tr key={measure}>
            <td><div className="postable__name">{measure}</div></td>
            <td>
              <div className="rc-link-actions">
                <select className="posfield__select" aria-label={`Metric for ${measure}`} value="" disabled={!editable || metrics.length === 0} onChange={(event) => { if (event.target.value) rename(event.target.value, measure); }}>
                  <option value="">No metric</option>
                  {metrics.map((metric) => <option key={metric.id} value={metric.id}>{metric.id} · {metric.name.trim() || "Unnamed metric"}</option>)}
                </select>
                {editable && <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => addMetric(measure)}>Add metric</button>}
              </div>
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export { RcSourcesCard, RcRiMeasuresCard };
