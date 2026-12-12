import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { JSX } from "react";
import { type RcEvaluationSubElement } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { RCIcon } from "./rcIcons";
import { useRcWorkbook } from "./rcWorkbookContext";
import {
  RC_METHODS,
  SITE_OPTIONS,
  type SiteBasis,
} from "./rcViewData";
import { siteFromMef } from "./rcSelectors";
import { RcRiMeasuresCard, RcSourcesCard } from "./rcInterfaces";
import { RcSourceTermsCard } from "./rcMsSourceTerm";
import { RcProtectiveOperational } from "./rcProtectiveOperational";
import { RcMeteorologyPanel } from "./rcMeteorology";
import { RC_SCOPE_ASPECTS } from "./rcScope";
import { RcMetricsCard } from "./rcMetrics";
import { RC_METRIC_DEFAULT_EXCLUSION, rcAspectDecision } from "interfaces-shared-types/rc-workbooks/metrics";

interface RcDrawerContext {
  kind: string;
  id: string;
}

function MethodChips({ ids, label }: { ids: string[]; label?: string }): JSX.Element | null {
  const ms = ids.map((id) => RC_METHODS[id]).filter((m): m is (typeof RC_METHODS)[string] => m !== undefined);
  if (ms.length === 0) return null;
  return (
    <div className="hrmethods">
      {label !== undefined && <span className="hrmethods__label">{label}</span>}
      {ms.map((m) => (
        <span key={m.id} className="hrmethod-chip" aria-label={`${m.name} · ${m.ref}`}>{m.abbr}</span>
      ))}
    </div>
  );
}

// ─── 01 — Scope (RCRE) ─────────────────────────────────────────────────────
function ScopeScreen({ openDrawer }: { openDrawer: (ctx: RcDrawerContext) => void }): JSX.Element {
  const { rc, editable, mutateRc } = useRcWorkbook();

  function updateScopeDecision(subElement: RcEvaluationSubElement, included: boolean | undefined): void {
    if (!editable) return;
    mutateRc((draft) => ({
      ...draft,
      scope: {
        ...draft.scope,
        evaluationDecisions: [
          ...(draft.scope.evaluationDecisions ?? []).filter((decision) => decision.subElement !== subElement),
          ...(included === undefined ? [] : [{ subElement, included }]),
        ],
      },
    }));
  }
  function updateExclusionReason(subElement: RcEvaluationSubElement, exclusionReason: string): void {
    if (!editable) return;
    mutateRc((draft) => ({
      ...draft,
      scope: {
        ...draft.scope,
        evaluationDecisions: [
          ...(draft.scope.evaluationDecisions ?? []).filter((decision) => decision.subElement !== subElement),
          { subElement, included: false, exclusionReason },
        ],
      },
    }));
  }
  function chooseInclusion(subElement: RcEvaluationSubElement, value: string): void {
    if (value === "excluded" && rcAspectDecision({ metrics: rc.scope.metrics }, subElement).defaulted) updateExclusionReason(subElement, RC_METRIC_DEFAULT_EXCLUSION);
    else updateScopeDecision(subElement, value === "" ? undefined : value === "included");
  }
  const aspects = RC_SCOPE_ASPECTS.filter((aspect) => !rcAspectDecision(rc.scope, aspect.subElement).required);

  return (
    <>
      <RcSourcesCard />

      <RcSourceTermsCard openDrawer={openDrawer} />

      <RcMetricsCard openDrawer={openDrawer} />

      <RcRiMeasuresCard openDrawer={openDrawer} />

      {aspects.length > 0 && <div className="poscard rc-handoff__wide-card">
        <div className="poscard__head"><WorkbookSectionHeading title="Evaluation by aspect" level={3} /></div>
        <table className="postable rcscope__table" aria-label="Evaluation by aspect">
          <thead><tr><th>Aspect</th><th>Included?</th><th>Reason for exclusion</th></tr></thead>
          <tbody>{aspects.map((aspect) => {
            const decision = rcAspectDecision(rc.scope, aspect.subElement);
            const reasonMissing = decision.included === false && !decision.exclusionReason?.trim();
            const hasDefault = rcAspectDecision({ metrics: rc.scope.metrics }, aspect.subElement).defaulted;
            return <tr key={aspect.subElement}>
              <td><strong>{aspect.label}</strong></td>
              <td><select className="posfield__select" aria-label={`${aspect.label} inclusion`} value={decision.included === undefined ? "" : decision.included ? "included" : "excluded"} disabled={!editable} onChange={(event) => chooseInclusion(aspect.subElement, event.target.value)}>
                {!hasDefault && <option value="">Not set</option>}<option value="included">Included</option><option value="excluded">Excluded</option>
              </select></td>
              <td>{decision.included === false ? <><WorkbookInput className="posfield__input" aria-label={`${aspect.label} exclusion reason`} aria-invalid={reasonMissing} value={decision.exclusionReason ?? ""} disabled={!editable} onChange={(event) => updateExclusionReason(aspect.subElement, event.target.value)} />{reasonMissing && <span className="rcscope__error" role="alert">Reason required</span>}</> : "—"}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </>
  );
}

function SiteForkCard({ openDrawer }: { openDrawer: (ctx: RcDrawerContext) => void }): JSX.Element {
  const { rc, editable, mutateRc } = useRcWorkbook();
  const site = siteFromMef(rc);

  function onSiteChange(next: SiteBasis): void {
    if (!editable) return;
    mutateRc((draft) => {
      const current = draft.releaseCategoryToConsequence;
      if (next === "bounding_site") {
        const existing = current.siteInformation.isBounding ? current.siteInformation.boundingSite : undefined;
        return {
          ...draft,
          releaseCategoryToConsequence: {
            ...current,
            siteInformation: {
              isBounding: true,
              boundingSite: existing ?? {
                description: "A bounding generic inland site.",
                characteristics: { siteBoundaryDistance: 400, populationCentreDistance: 6, terrain: "Flat inland terrain." },
                boundingJustification: "Justified to bound every candidate site in the PRA scope.",
              },
            },
          },
        };
      }
      return {
        ...draft,
        releaseCategoryToConsequence: {
          ...current,
          siteInformation: { isBounding: false, siteReference: current.siteInformation.isBounding ? "SITE-1" : current.siteInformation.siteReference },
        },
      };
    });
  }

  return (
    <div className="poscard rc-handoff__compact-card">
      <div className="poscard__head"><WorkbookSectionHeading title="Site fork" level={3} /></div>
      <div className="rcsite">
        {SITE_OPTIONS.map((o) => {
          const Icon = RCIcon[o.icon] ?? RCIcon.Pin;
          const active = o.id === site;
          return (
            <button key={o.id} type="button" className={`rcsite__opt${active ? " rcsite__opt--active" : ""}`} disabled={!editable} onClick={() => onSiteChange(o.id)}>
              <div className="rcsite__opt-head">
                <span className="rcsite__opt-icon"><Icon /></span>
                <div>
                  <div className="rcsite__opt-name">{o.name}</div>
                  <div className="rcsite__opt-tag">{o.tag}</div>
                </div>
              </div>
              <p className="rcsite__opt-desc">{o.desc}</p>
            </button>
          );
        })}
      </div>
      {rc.releaseCategoryToConsequence.siteInformation.isBounding && editable && (
        <button type="button" className="posnav__btn posnav__btn--sm rcsite__edit" onClick={() => openDrawer({ kind: "site", id: "site" })}>
          <RCIcon.Settings /> Edit bounding site
        </button>
      )}
    </div>
  );
}

// ─── 02 — Protective Actions & Site (RCPA) ─────────────────────────────────
function ProtectiveScreen({ openDrawer, initialSiteTab }: { openDrawer: (ctx: RcDrawerContext) => void; initialSiteTab?: "location" | "receptors" }): JSX.Element {
  return (
    <>
      <SiteForkCard openDrawer={openDrawer} />
      <RcProtectiveOperational openDrawer={openDrawer} initialSiteTab={initialSiteTab} />
    </>
  );
}

// ─── 03 — Meteorology (RCME) ───────────────────────────────────────────────
function WeatherScreen({ openDrawer, onReviewSite }: { openDrawer: (ctx: RcDrawerContext) => void; onReviewSite?: () => void }): JSX.Element {
  return <RcMeteorologyPanel onReviewSite={onReviewSite} onEditBasis={() => openDrawer({ kind: "metbasis", id: "meteorology" })} onEditQuality={() => openDrawer({ kind: "metquality", id: "meteorology" })} />;
}

export { ScopeScreen, ProtectiveScreen, WeatherScreen, MethodChips, type RcDrawerContext };
