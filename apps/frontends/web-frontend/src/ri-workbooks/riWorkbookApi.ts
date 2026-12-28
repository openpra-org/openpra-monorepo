import { createWorkbookPatch } from "interfaces-shared-types/workbooks";
import { fetchJson, patchJson, postJson, postMultipart, deleteJson } from "../api/client";
import { type RiskIntegration } from "interfaces-mef-types/ri/risk-integration";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { type InitiatingEventsAnalysis } from "interfaces-mef-types/ie/initiating-event-analysis";
import { type EventSequenceAnalysis } from "interfaces-mef-types/es/event-sequence-analysis";
import { type EventSequenceQuantification } from "interfaces-mef-types/esq/event-sequence-quantification";
import { type RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { type MechanisticSourceTermAnalysis } from "interfaces-mef-types/ms/mechanistic-source-term-analysis";
import { type Workbook } from "interfaces-shared-types";
import { type EsqUncertaintyRunResult } from "interfaces-shared-types/newly-developed-methods/event-tree";
import { rcWithLinkedData } from "interfaces-shared-types/rc-workbooks/linked-data";
import { listWorkbooks } from "../workbooks/workbookApi";
import { getPosWorkbook } from "../pos-workbooks/posWorkbookApi";
import { getIeWorkbook } from "../ie-workbooks/ieWorkbookApi";
import { getEsWorkbook } from "../es-workbooks/esWorkbookApi";
import { getEsqUncertaintyResult, getEsqWorkbook } from "../esq-workbooks/esqWorkbookApi";
import { getRcWorkbook } from "../rc-workbooks/rcWorkbookApi";
import { getMsWorkbook } from "../ms-workbooks/msWorkbookApi";
import { exampleLinkVariant, type RiLinkCode } from "./riViewData";

type RiWorkbookRoleName = "preparer" | "co_preparer" | "reviewer" | "approver";

interface RiWorkbookResponse {
  workbookId: string;
  projectId: string;
  ownerUsername: string;
  mef: RiskIntegration;
  myRoles: RiWorkbookRoleName[];
  hasPreviousMef: boolean;
  updatedAt: string;
}

async function getRiWorkbook(workbookId: string): Promise<RiWorkbookResponse> {
  return fetchJson<RiWorkbookResponse>(`/api/ri-workbooks/${workbookId}`);
}

async function patchRiWorkbook(workbookId: string, current: RiskIntegration, mef: RiskIntegration): Promise<RiWorkbookResponse> {
  return patchJson<RiWorkbookResponse>(`/api/ri-workbooks/${workbookId}`, { operations: createWorkbookPatch(current, mef) });
}

interface RiExampleOption {
  id: string;
  label: string;
}

async function getRiExamples(): Promise<RiExampleOption[]> {
  return fetchJson<RiExampleOption[]>("/api/example-workbooks/ri-examples");
}

async function loadRiExample(workbookId: string, exampleId?: string): Promise<RiWorkbookResponse> {
  return postJson<RiWorkbookResponse>(`/api/ri-workbooks/${workbookId}/load-example`, exampleId !== undefined ? { example: exampleId } : {});
}

async function unloadRiExample(workbookId: string): Promise<RiWorkbookResponse> {
  return postJson<RiWorkbookResponse>(`/api/ri-workbooks/${workbookId}/unload-example`, {});
}

async function listLinkOptions(projectId: string, code: RiLinkCode): Promise<Workbook[]> {
  try {
    return (await listWorkbooks(projectId, code)).workbooks;
  } catch {
    return [];
  }
}

async function listRiLinkOptions(projectId: string): Promise<Record<RiLinkCode, Workbook[]>> {
  const [POS, ES, ESQ, MS, RC] = await Promise.all([
    listLinkOptions(projectId, "POS"),
    listLinkOptions(projectId, "ES"),
    listLinkOptions(projectId, "ESQ"),
    listLinkOptions(projectId, "MS"),
    listLinkOptions(projectId, "RC"),
  ]);
  return { POS, ES, ESQ, MS, RC };
}

async function loadLinkedPos(id: string): Promise<PlantOperatingStatesAnalysis> {
  const variant = exampleLinkVariant(id);
  if (variant !== undefined) return (await fetchJson<{ pos: { mef: PlantOperatingStatesAnalysis } }>(`/api/example-workbooks/pos-bundle?example=${variant}`)).pos.mef;
  return (await getPosWorkbook(id)).mef;
}

async function loadLinkedIe(id: string): Promise<InitiatingEventsAnalysis> {
  const variant = exampleLinkVariant(id);
  if (variant !== undefined) return (await fetchJson<{ ie: { mef: InitiatingEventsAnalysis } }>(`/api/example-workbooks/ie-bundle?example=${variant}`)).ie.mef;
  return (await getIeWorkbook(id)).mef;
}

async function loadLinkedEs(id: string): Promise<EventSequenceAnalysis> {
  const variant = exampleLinkVariant(id);
  if (variant !== undefined) return (await fetchJson<{ es: { mef: EventSequenceAnalysis } }>(`/api/example-workbooks/es-bundle?example=${variant}`)).es.mef;
  return (await getEsWorkbook(id)).mef;
}

async function loadLinkedEsq(id: string): Promise<EventSequenceQuantification> {
  const variant = exampleLinkVariant(id);
  if (variant !== undefined) return (await fetchJson<{ esq: { mef: EventSequenceQuantification } }>(`/api/example-workbooks/esq-bundle?example=${variant}`)).esq.mef;
  return (await getEsqWorkbook(id)).mef;
}

async function loadLinkedEsqUncertainty(id: string, runId: string): Promise<EsqUncertaintyRunResult | undefined> {
  if (exampleLinkVariant(id) !== undefined) return undefined;
  return getEsqUncertaintyResult(id, runId);
}

async function loadLinkedMs(id: string): Promise<MechanisticSourceTermAnalysis> {
  const variant = exampleLinkVariant(id);
  if (variant !== undefined) return (await fetchJson<{ ms: { mef: MechanisticSourceTermAnalysis } }>(`/api/example-workbooks/ms-bundle?example=${variant}`)).ms.mef;
  return (await getMsWorkbook(id)).mef;
}

async function loadLinkedRi(id: string): Promise<RiskIntegration> {
  const variant = exampleLinkVariant(id);
  if (variant !== undefined) return (await fetchJson<{ ri: { mef: RiskIntegration } }>(`/api/example-workbooks/ri-bundle?example=${variant}`)).ri.mef;
  return (await getRiWorkbook(id)).mef;
}

async function loadLinkedPart<T>(id: string | undefined, load: (id: string) => Promise<T>): Promise<{ workbookId: string; analysis: T } | undefined> {
  if (id === undefined || id.length === 0) return undefined;
  try {
    return { workbookId: id, analysis: await load(id) };
  } catch {
    return undefined;
  }
}

async function loadLinkedRc(id: string): Promise<RadiologicalConsequenceAnalysis> {
  const variant = exampleLinkVariant(id);
  const saved = variant !== undefined
    ? (await fetchJson<{ rc: { mef: RadiologicalConsequenceAnalysis } }>(`/api/example-workbooks/rc-bundle?example=${variant}`)).rc.mef
    : (await getRcWorkbook(id)).mef;
  const [es, ms, ri] = await Promise.all([
    loadLinkedPart(saved.linkedWorkbooks?.ES, loadLinkedEs),
    loadLinkedPart(saved.linkedWorkbooks?.MS, loadLinkedMs),
    loadLinkedPart(saved.linkedWorkbooks?.RI, loadLinkedRi),
  ]);
  return rcWithLinkedData(saved, { ...(es === undefined ? {} : { es }), ...(ms === undefined ? {} : { ms }), ...(ri === undefined ? {} : { ri }) });
}

interface RiDocumentEntry {
  documentId: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
}

async function listRiDocuments(workbookId: string): Promise<RiDocumentEntry[]> {
  return fetchJson<RiDocumentEntry[]>(`/api/ri-workbooks/${workbookId}/documents`);
}

async function uploadRiDocument(workbookId: string, file: File): Promise<RiDocumentEntry> {
  const form = new FormData();
  form.append("file", file);
  return postMultipart<RiDocumentEntry>(`/api/ri-workbooks/${workbookId}/documents`, form);
}

async function deleteRiDocument(workbookId: string, documentId: string): Promise<void> {
  await deleteJson<void>(`/api/ri-workbooks/${workbookId}/documents/${documentId}`);
}

async function getRiDocumentDownload(workbookId: string, documentId: string): Promise<{ url: string; filename: string }> {
  return fetchJson<{ url: string; filename: string }>(`/api/ri-workbooks/${workbookId}/documents/${documentId}/download`);
}

export {
  getRiWorkbook,
  patchRiWorkbook,
  getRiExamples,
  loadRiExample,
  unloadRiExample,
  listRiLinkOptions,
  loadLinkedPos,
  loadLinkedIe,
  loadLinkedEs,
  loadLinkedEsq,
  loadLinkedEsqUncertainty,
  loadLinkedMs,
  loadLinkedRc,
  type RiExampleOption,
  listRiDocuments,
  uploadRiDocument,
  deleteRiDocument,
  getRiDocumentDownload,
  type RiWorkbookResponse,
  type RiWorkbookRoleName,
  type RiDocumentEntry,
};
