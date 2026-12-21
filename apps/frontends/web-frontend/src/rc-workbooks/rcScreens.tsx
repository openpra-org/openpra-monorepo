import { JSX } from "react";
import { RC_METHODS } from "./rcViewData";
import { RcSourcesCard } from "./rcInterfaces";
import { RcSourceTermsCard } from "./rcMsSourceTerm";
import { RcProtectiveOperational } from "./rcProtectiveOperational";
import { RcMeteorologyPanel } from "./rcMeteorology";
import { RcMetricsCard } from "./rcMetrics";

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
  return (
    <>
      <RcSourcesCard />
      <RcSourceTermsCard openDrawer={openDrawer} />
      <RcMetricsCard />
    </>
  );
}

// ─── 02 — Protective Actions & Site (RCPA) ─────────────────────────────────
function ProtectiveScreen({ openDrawer, initialSiteTab }: { openDrawer: (ctx: RcDrawerContext) => void; initialSiteTab?: "location" | "receptors" }): JSX.Element {
  return <RcProtectiveOperational openDrawer={openDrawer} initialSiteTab={initialSiteTab} />;
}

// ─── 03 — Meteorology (RCME) ───────────────────────────────────────────────
function WeatherScreen({ openDrawer, onReviewSite }: { openDrawer: (ctx: RcDrawerContext) => void; onReviewSite?: () => void }): JSX.Element {
  return <RcMeteorologyPanel onReviewSite={onReviewSite} onEditBasis={() => openDrawer({ kind: "metbasis", id: "meteorology" })} onEditQuality={() => openDrawer({ kind: "metquality", id: "meteorology" })} />;
}

export { ScopeScreen, ProtectiveScreen, WeatherScreen, MethodChips, type RcDrawerContext };
