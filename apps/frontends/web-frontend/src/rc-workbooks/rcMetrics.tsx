import { useId, useState, type JSX } from "react";
import { z } from "zod";
import type { RcConsequenceMetric } from "interfaces-mef-types/rc/metrics";
import {
  blankRcMetric,
  nextRcMetricId,
  rcMetricNumberList,
  rcMetricOpenRcPresets,
  rcMetricOpenRcReceptors,
  rcMetricReceptorLabels,
  rcMetricWindowUnit,
  rcMetricWindowUnits,
  rcMetricWindowValue,
  type RcMetricWindowUnit,
} from "interfaces-shared-types/rc-workbooks/metrics";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { jsonView, useWorkbookView } from "../workbooks/workbookViewMemory";
import { useRcWorkbook } from "./rcWorkbookContext";
import { RcSignButton } from "./rcSignButton";
import "./css/rcMetrics.css";

const CUSTOM = "custom";
const WINDOW_UNIT_VIEW = jsonView<RcMetricWindowUnit>(z.enum(["hours", "days", "years"]));

function RcMetricRow({ metric }: { metric: RcConsequenceMetric }): JSX.Element {
  const { editable, mutateRc } = useRcWorkbook();
  const [windowUnit, setWindowUnit] = useWorkbookView<RcMetricWindowUnit>(`rc.metrics.windowUnit.${metric.id}`, rcMetricWindowUnit(metric.window?.seconds), WINDOW_UNIT_VIEW);
  const patch = (next: Partial<RcConsequenceMetric>): void => mutateRc((draft) => ({
    ...draft,
    scope: { ...draft.scope, metrics: (draft.scope.metrics ?? []).map((item) => (item.id === metric.id ? { ...item, ...next } : item)) },
  }));
  const remove = (): void => mutateRc((draft) => ({ ...draft, scope: { ...draft.scope, metrics: (draft.scope.metrics ?? []).filter((item) => item.id !== metric.id) } }));
  const unitSeconds = rcMetricWindowUnits.find((item) => item.id === windowUnit)?.seconds ?? 86400;
  const label = metric.name.trim() || "Unnamed metric";
  const receptorKind = metric.receptor.kind;
  const pickReceptor = (value: string): void => {
    const kind = rcMetricOpenRcReceptors.find((item) => item === value);
    if (kind !== undefined) patch({ receptor: { kind } });
  };
  const pickUnit = (value: string): void => {
    const unit = rcMetricWindowUnits.find((item) => item.id === value);
    if (unit !== undefined) setWindowUnit(unit.id);
  };
  return (
    <tr>
      <td data-label="Metric">
        <WorkbookInput className="posfield__input" aria-label="Metric name" value={metric.name} disabled={!editable} aria-invalid={!metric.name.trim() || undefined}
          onChange={(event) => patch({ name: event.target.value })} />
      </td>
      <td data-label="Receptors">
        <select className="posfield__select" aria-label={`Receptors of ${label}`} value={receptorKind} disabled={!editable} onChange={(event) => pickReceptor(event.target.value)}>
          {!rcMetricOpenRcReceptors.some((kind) => kind === receptorKind) && <option value={receptorKind}>{rcMetricReceptorLabels[receptorKind]}</option>}
          {rcMetricOpenRcReceptors.map((kind) => <option key={kind} value={kind}>{rcMetricReceptorLabels[kind]}</option>)}
        </select>
      </td>
      <td data-label="Exposure window">
        <div className="rc-metrics__window">
          <WorkbookInput className="posfield__input" type="number" min={0} step="any" aria-label={`Exposure window of ${label}`} disabled={!editable}
            aria-invalid={metric.window === undefined || undefined}
            value={metric.window ? rcMetricWindowValue(metric.window.seconds, windowUnit) : ""}
            onChange={(event) => {
              if (event.target.value === "") { patch({ window: undefined }); return; }
              const value = Number(event.target.value);
              if (!Number.isFinite(value) || value <= 0) return;
              patch({ window: { seconds: Math.round(value * unitSeconds), start: metric.window?.start ?? "RELEASE_ONSET" } });
            }} />
          <select className="posfield__select" aria-label={`Exposure window unit of ${label}`} value={windowUnit} disabled={!editable} onChange={(event) => pickUnit(event.target.value)}>
            {rcMetricWindowUnits.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </div>
      </td>
      <td data-label="Percentiles">
        <WorkbookInput className="posfield__input" aria-label={`Percentiles of ${label}`} value={metric.statistics.percentiles.join(", ")} disabled={!editable}
          onChange={(event) => patch({ statistics: { ...metric.statistics, percentiles: rcMetricNumberList(event.target.value, (value) => value > 0 && value < 100) } })} />
      </td>
      <td data-label="Thresholds (Sv)">
        <WorkbookInput className="posfield__input" aria-label={`Thresholds of ${label} (Sv)`} value={metric.statistics.exceedanceThresholds.join(", ")} disabled={!editable}
          onChange={(event) => patch({ statistics: { ...metric.statistics, exceedanceThresholds: rcMetricNumberList(event.target.value, (value) => value > 0) } })} />
      </td>
      <td className="rc-metrics__remove">
        {editable && <RcSignButton sign="minus" label={`Remove ${label}`} onClick={remove} />}
      </td>
    </tr>
  );
}

export function RcMetricsCard(): JSX.Element {
  const { rc, editable, mutateRc } = useRcWorkbook();
  const metrics = rc.scope.metrics ?? [];
  const [choice, setChoice] = useState<string>(rcMetricOpenRcPresets[0]?.key ?? CUSTOM);
  const addId = useId();
  const presetTaken = (key: string): boolean => metrics.some((metric) => metric.name === rcMetricOpenRcPresets.find((preset) => preset.key === key)?.metric.name);
  const picked = choice !== CUSTOM && presetTaken(choice) ? rcMetricOpenRcPresets.find((preset) => !presetTaken(preset.key))?.key ?? CUSTOM : choice;
  const add = (): void => {
    const id = nextRcMetricId(metrics);
    const preset = rcMetricOpenRcPresets.find((item) => item.key === picked);
    const metric: RcConsequenceMetric = { id, ...structuredClone(preset?.metric ?? blankRcMetric) };
    mutateRc((draft) => ({ ...draft, scope: { ...draft.scope, metrics: [...(draft.scope.metrics ?? []), metric] } }));
  };
  return (
    <div className="poscard rc-handoff__wide-card rc-metrics">
      <div className="poscard__head"><WorkbookSectionHeading title="Consequence metrics" level={3} /></div>
      {metrics.length > 0 && (
        <div className="rc-metrics__table-wrap">
          <table className="postable rc-metrics__table" aria-label="Consequence metrics">
            <thead><tr><th>Metric</th><th>Receptors</th><th>Exposure window</th><th>Percentiles</th><th>Thresholds (<span>Sv</span>)</th><th aria-label="Remove" /></tr></thead>
            <tbody>{metrics.map((metric) => <RcMetricRow key={metric.id} metric={metric} />)}</tbody>
          </table>
        </div>
      )}
      {editable && (
        <div className="rc-metrics__add">
          <label htmlFor={addId}>Metric to add</label>
          <select id={addId} className="posfield__select" value={picked} onChange={(event) => setChoice(event.target.value)}>
            {rcMetricOpenRcPresets.map((preset) => <option key={preset.key} value={preset.key} disabled={presetTaken(preset.key)}>{preset.label}</option>)}
            <option value={CUSTOM}>Custom metric</option>
          </select>
          <RcSignButton sign="plus" label="Add metric" onClick={add} />
        </div>
      )}
    </div>
  );
}
