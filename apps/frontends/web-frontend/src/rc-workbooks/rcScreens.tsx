import { JSX } from "react";
import { RC_METHODS } from "./rcViewData";
import { RcSourcesCard } from "./rcInterfaces";
import { RcSourceTermsCard } from "./rcMsSourceTerm";
import { RcSiteReceptorsPanel } from "./rcSiteReceptors";
import { RcMeteorologyPanel } from "./rcMeteorology";
import { RcMetricsCard } from "./rcMetrics";

interface RcDrawerContext {
  kind: "category";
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

function ProtectiveScreen(): JSX.Element {
  return <RcSiteReceptorsPanel />;
}

function WeatherScreen(): JSX.Element {
  return <RcMeteorologyPanel />;
}

export { ScopeScreen, ProtectiveScreen, WeatherScreen, MethodChips, type RcDrawerContext };
