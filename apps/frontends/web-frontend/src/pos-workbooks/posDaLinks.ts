import type { DaOutage, DataAnalysis } from "interfaces-mef-types/da/data-analysis";
import type { PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { fetchJson } from "../api/client";
import { getDaWorkbook } from "../da-workbooks/daWorkbookApi";
import { withOutageTypesTyped } from "./posOutageTypes";

const EXAMPLE_PREFIX = "example-da-";

interface PosDaOutage {
  workbookId: string;
  name: string;
  label: string;
  recordIds: string[];
  outagesPerYear: number;
  hoursByState: ReadonlyMap<string, number>;
}

function withRecord(outage: PosDaOutage, record: DaOutage): PosDaOutage {
  const hoursByState = new Map(outage.hoursByState);
  if (record.stateId !== undefined) hoursByState.set(record.stateId, (hoursByState.get(record.stateId) ?? 0) + record.hours);
  return { ...outage, recordIds: [...outage.recordIds, record.id], hoursByState };
}

function daOutages(workbookId: string, records: readonly DaOutage[]): PosDaOutage[] {
  const outages = new Map<string, PosDaOutage>();
  records.forEach((record) => {
    if (record.valueFrom === "POS" || !(record.hours > 0) || !(record.perYear > 0)) return;
    const evolution = record.evolution.trim();
    const name = evolution.length > 0 ? evolution : record.id;
    const key = JSON.stringify([name, record.perYear]);
    const outage = outages.get(key) ?? { workbookId, name, label: name, recordIds: [], outagesPerYear: record.perYear, hoursByState: new Map() };
    outages.set(key, withRecord(outage, record));
  });
  const all = [...outages.values()];
  return all.map((outage) => {
    const sameName = all.filter((other) => other.name === outage.name).length > 1;
    return sameName ? { ...outage, label: `${outage.name}, ${outage.outagesPerYear} per year` } : outage;
  });
}

async function daOutageRecords(workbookId: string): Promise<DaOutage[]> {
  if (!workbookId.startsWith(EXAMPLE_PREFIX)) return (await getDaWorkbook(workbookId)).mef.outages ?? [];
  const example = encodeURIComponent(workbookId.slice(EXAMPLE_PREFIX.length));
  const bundle = await fetchJson<{ da: { mef: DataAnalysis } }>(`/api/example-workbooks/da-bundle?example=${example}`);
  return bundle.da.mef.outages ?? [];
}

async function loadPosDaOutages(workbookId: string | undefined): Promise<PosDaOutage[]> {
  if (workbookId === undefined || workbookId.length === 0) return [];
  try {
    return daOutages(workbookId, await daOutageRecords(workbookId));
  } catch {
    return [];
  }
}

function withDaLink(pos: PlantOperatingStatesAnalysis, workbookId: string): PlantOperatingStatesAnalysis {
  const links = { ...pos.linkedWorkbooks };
  delete links.DA;
  if (workbookId.length === 0) return withOutageTypesTyped({ ...pos, linkedWorkbooks: links });
  return { ...pos, linkedWorkbooks: { ...links, DA: workbookId } };
}

export { EXAMPLE_PREFIX, daOutages, loadPosDaOutages, withDaLink, type PosDaOutage };
