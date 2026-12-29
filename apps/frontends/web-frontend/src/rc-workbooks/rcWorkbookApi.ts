import type { RcCaseOutputFile, RcCaseRecords } from "interfaces-mef-types/rc/case-records";
import { createWorkbookPatch } from "interfaces-shared-types/workbooks";
import { fetchJson, patchJson, postJson, postMultipart, deleteJson } from "../api/client";
import { type RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { ReleaseCategoryInputs, RcSourceTermImport } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { RcSiteReceptors, RcSiteSettings } from "interfaces-mef-types/rc/site-receptors";
import type { RcWeatherInputs, RcWeatherModel, RcWeatherSettings, RcWeatherTrialPage } from "interfaces-mef-types/rc/weather";
import type { RcTransportInputs, RcTransportSettings } from "interfaces-mef-types/rc/transport";
import type { RcConsequenceRun, RcConsequenceRunDetails, RcConsequenceRunFile, RcConsequenceRunFileKind, RcConsequenceRunRemoval, RcConsequenceRunRequest, RcConsequenceRunStart, RcConsequenceRunTrialPage } from "interfaces-mef-types/rc/consequence-runs";

export async function importRcTransportFile(id: string, baseRevision: number, categoryId: string, file: File): Promise<RcTransportInputs> {
  const form = new FormData(); form.append("baseRevision", String(baseRevision)); form.append("categoryId", categoryId); form.append("file", file);
  return postMultipart(`/api/rc-workbooks/${encodeURIComponent(id)}/transport/import`, form);
}
export async function saveRcTransport(id: string, baseRevision: number, categoryId: string, settings: RcTransportSettings): Promise<RcTransportInputs> {
  return patchJson(`/api/rc-workbooks/${encodeURIComponent(id)}/transport`, { baseRevision, categoryId, settings });
}

export async function importRcWeatherFile(id: string, baseRevision: number, file: File): Promise<RcWeatherInputs> {
  const form = new FormData(); form.append("baseRevision", String(baseRevision)); form.append("file", file);
  return postMultipart(`/api/rc-workbooks/${encodeURIComponent(id)}/weather/import`, form);
}
export async function saveRcWeather(id: string, baseRevision: number, settings: RcWeatherSettings, model: RcWeatherModel): Promise<RcWeatherInputs> {
  return patchJson(`/api/rc-workbooks/${encodeURIComponent(id)}/weather`, { baseRevision, settings, model });
}
export async function readRcWeatherTrials(id: string, offset: number, limit: number): Promise<RcWeatherTrialPage> {
  return fetchJson(`/api/rc-workbooks/${encodeURIComponent(id)}/weather/trials?offset=${offset}&limit=${limit}`);
}

export async function importRcSiteFile(id: string, baseRevision: number, file: File): Promise<RcSiteReceptors> {
  const form = new FormData(); form.append("baseRevision", String(baseRevision)); form.append("file", file);
  return postMultipart(`/api/rc-workbooks/${encodeURIComponent(id)}/site-receptors/import`, form);
}
export async function saveRcSiteReceptors(id: string, baseRevision: number, settings: RcSiteSettings, distancesMetres: number[]): Promise<RcSiteReceptors> {
  return patchJson(`/api/rc-workbooks/${encodeURIComponent(id)}/site-receptors`, { baseRevision, settings, distancesMetres });
}
export async function readRcSiteOriginal(id: string, documentId: string): Promise<string> {
  const result = await fetchJson<{ text: string }>(`/api/rc-workbooks/${encodeURIComponent(id)}/site-receptors/files/${encodeURIComponent(documentId)}`);
  return result.text;
}

export async function importRcSourceTerm(workbookId: string, categoryId: string, baseRevision: number, file: File): Promise<RcSourceTermImport> {
  const form = new FormData();
  form.append("baseRevision", String(baseRevision));
  form.append("file", file);
  return postMultipart(`/api/rc-workbooks/${encodeURIComponent(workbookId)}/source-terms/${encodeURIComponent(categoryId)}/import`, form);
}

export async function saveRcSourceTerm(workbookId: string, categoryId: string, baseRevision: number, values: RcSourceTermValues): Promise<ReleaseCategoryInputs> {
  return patchJson(`/api/rc-workbooks/${encodeURIComponent(workbookId)}/source-terms/${encodeURIComponent(categoryId)}`, { baseRevision, values });
}

type RcWorkbookRoleName = "preparer" | "co_preparer" | "reviewer" | "approver";

interface RcWorkbookResponse {
  workbookId: string;
  projectId: string;
  ownerUsername: string;
  mef: RadiologicalConsequenceAnalysis;
  myRoles: RcWorkbookRoleName[];
  hasPreviousMef: boolean;
  updatedAt: string;
}

async function getRcWorkbook(workbookId: string): Promise<RcWorkbookResponse> {
  return fetchJson<RcWorkbookResponse>(`/api/rc-workbooks/${workbookId}`);
}

async function patchRcWorkbook(workbookId: string, current: RadiologicalConsequenceAnalysis, mef: RadiologicalConsequenceAnalysis): Promise<RcWorkbookResponse> {
  return patchJson<RcWorkbookResponse>(`/api/rc-workbooks/${workbookId}`, { operations: createWorkbookPatch(current, mef) });
}

interface RcExampleOption {
  id: string;
  label: string;
}

async function getRcExamples(): Promise<RcExampleOption[]> {
  return fetchJson<RcExampleOption[]>("/api/example-workbooks/rc-examples");
}

async function loadRcExample(workbookId: string, exampleId?: string): Promise<RcWorkbookResponse> {
  return postJson<RcWorkbookResponse>(`/api/rc-workbooks/${workbookId}/load-example`, exampleId !== undefined ? { example: exampleId } : {});
}

async function unloadRcExample(workbookId: string): Promise<RcWorkbookResponse> {
  return postJson<RcWorkbookResponse>(`/api/rc-workbooks/${workbookId}/unload-example`, {});
}

interface RcDocumentEntry {
  documentId: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
}

async function listRcDocuments(workbookId: string): Promise<RcDocumentEntry[]> {
  return fetchJson<RcDocumentEntry[]>(`/api/rc-workbooks/${workbookId}/documents`);
}

async function uploadRcDocument(workbookId: string, file: File): Promise<RcDocumentEntry> {
  const form = new FormData();
  form.append("file", file);
  return postMultipart<RcDocumentEntry>(`/api/rc-workbooks/${workbookId}/documents`, form);
}

async function deleteRcDocument(workbookId: string, documentId: string): Promise<void> {
  await deleteJson<void>(`/api/rc-workbooks/${workbookId}/documents/${documentId}`);
}

async function getRcDocumentDownload(workbookId: string, documentId: string): Promise<{ url: string; filename: string }> {
  return fetchJson<{ url: string; filename: string }>(`/api/rc-workbooks/${workbookId}/documents/${documentId}/download`);
}

export {
  getRcWorkbook,
  patchRcWorkbook,
  getRcExamples,
  loadRcExample,
  unloadRcExample,
  listRcDocuments,
  uploadRcDocument,
  deleteRcDocument,
  getRcDocumentDownload,
  type RcWorkbookResponse,
  type RcWorkbookRoleName,
  type RcExampleOption,
  type RcDocumentEntry,
};

const resultUrl = (id: string, resultId: string) => `/api/rc-workbooks/${encodeURIComponent(id)}/case-records/results/${encodeURIComponent(resultId)}`;
export function removeRcCategoryResult(id: string, resultId: string): Promise<RcCaseRecords> { return postJson(`${resultUrl(id, resultId)}/remove`, {}); }
export function readRcCaseOutput(id: string, resultId: string): Promise<RcCaseOutputFile> { return fetchJson(`${resultUrl(id, resultId)}/output`); }

const runUrl = (id: string) => `/api/rc-workbooks/${encodeURIComponent(id)}/consequence-runs`;
export async function listRcConsequenceRuns(id: string): Promise<RcConsequenceRun[]> { return (await fetchJson<{ runs: RcConsequenceRun[] }>(runUrl(id))).runs; }
export function startRcConsequenceRun(id: string, request: RcConsequenceRunRequest): Promise<RcConsequenceRunStart> { return postJson(runUrl(id), request); }
export function readRcConsequenceRun(id: string, runId: string): Promise<RcConsequenceRunDetails> { return fetchJson(`${runUrl(id)}/${encodeURIComponent(runId)}`); }
export function readRcConsequenceRunTrials(id: string, runId: string, distanceIndex: number, offset: number): Promise<RcConsequenceRunTrialPage> {
  return fetchJson(`${runUrl(id)}/${encodeURIComponent(runId)}/trials?${new URLSearchParams({ distance: String(distanceIndex), offset: String(offset) }).toString()}`);
}
export function readRcConsequenceRunFile(id: string, runId: string, kind: RcConsequenceRunFileKind): Promise<RcConsequenceRunFile> {
  return fetchJson(`${runUrl(id)}/${encodeURIComponent(runId)}/files/${kind}`);
}
export function removeRcConsequenceRun(id: string, runId: string): Promise<RcConsequenceRunRemoval> { return postJson(`${runUrl(id)}/${encodeURIComponent(runId)}/remove`, {}); }
export function recordRcConsequenceRun(id: string, runId: string, distanceIndex: number): Promise<RcCaseRecords> {
  return postJson(`${runUrl(id)}/${encodeURIComponent(runId)}/record`, { distanceIndex });
}
