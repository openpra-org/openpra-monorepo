import type { RcCaseOutputFile } from "interfaces-mef-types/rc/case-records";
import React, { createContext, useContext, useMemo, useState, useEffect, useCallback } from "react";
import { type RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { type PRAConfigurationControl } from "interfaces-mef-types/cross-cutting/pra-configuration-control";
import { type NewlyDevelopedMethod } from "interfaces-mef-types/cross-cutting/newly-developed-methods";
import type { RcStepLinks } from "interfaces-shared-types/rc-workbooks/step-checks";
import type { RcLinkedData } from "interfaces-shared-types/rc-workbooks/linked-data";
import { NO_RC_LINKED_DATA, NO_RC_LINKS, rcStepLinks, type RcLinks } from "./rcLinks";
import type { ReleaseCategoryInputs } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { RcSiteReceptors, RcSiteSettings } from "interfaces-mef-types/rc/site-receptors";
import type { RcWeatherInputs, RcWeatherModel, RcWeatherSettings, RcWeatherTrialPage } from "interfaces-mef-types/rc/weather";
import type { RcTransportInputs, RcTransportSettings } from "interfaces-mef-types/rc/transport";
import type { RcConsequenceRun, RcConsequenceRunDetails, RcConsequenceRunFile, RcConsequenceRunFileKind, RcConsequenceRunRequest, RcConsequenceRunTrialPage } from "interfaces-mef-types/rc/consequence-runs";

export interface RcCaseActions {
  removeResult: (resultId: string) => Promise<void>;
  readOutput: (resultId: string) => Promise<RcCaseOutputFile>;
}
export interface RcConsequenceRunActions {
  list: () => Promise<RcConsequenceRun[]>;
  start: (request: RcConsequenceRunRequest) => Promise<RcConsequenceRun>;
  read: (runId: string) => Promise<RcConsequenceRunDetails>;
  readTrials: (runId: string, distanceIndex: number, offset: number) => Promise<RcConsequenceRunTrialPage>;
  readFile: (runId: string, kind: RcConsequenceRunFileKind) => Promise<RcConsequenceRunFile>;
  remove: (runId: string) => Promise<void>;
  record: (runId: string, distanceIndex: number) => Promise<void>;
}

export interface RcTransportActions {
  importFile: (categoryId: string, file: File) => Promise<RcTransportInputs>;
  save: (categoryId: string, settings: RcTransportSettings) => Promise<RcTransportInputs>;
  viewFile: (documentId: string) => Promise<void>;
}

export interface RcWeatherActions {
  importFile: (file: File) => Promise<RcWeatherInputs>;
  save: (settings: RcWeatherSettings, model: RcWeatherModel) => Promise<RcWeatherInputs>;
  readTrials: (offset: number, limit: number) => Promise<RcWeatherTrialPage>;
  viewFile: (documentId: string) => Promise<void>;
}

export interface RcSiteReceptorActions {
  importFile: (file: File) => Promise<RcSiteReceptors>;
  save: (settings: RcSiteSettings, distancesMetres: number[]) => Promise<RcSiteReceptors>;
  readOriginal: (documentId: string) => Promise<string>;
  viewFile: (documentId: string) => Promise<void>;
}

export interface RcSourceTermActions {
  importFile: (categoryId: string, revision: number, file: File) => Promise<ReleaseCategoryInputs>;
  saveValues: (categoryId: string, revision: number, values: RcSourceTermValues) => Promise<ReleaseCategoryInputs>;
  typeOver: (categoryId: string, values: RcSourceTermValues) => Promise<ReleaseCategoryInputs>;
  downloadOriginal: (documentId: string) => Promise<void>;
}
interface SourceTermDraft { baseRevision: number; values: RcSourceTermValues }

interface RcWorkbookData {
  rc: RadiologicalConsequenceAnalysis;
  cc: PRAConfigurationControl;
  nms: NewlyDevelopedMethod[];
}

type RcMutator = (rc: RadiologicalConsequenceAnalysis) => RadiologicalConsequenceAnalysis;

interface RcWorkbookContextValue extends RcWorkbookData {
  caseRecords?: RcCaseActions;
  consequenceRuns?: RcConsequenceRunActions;
  transport?: RcTransportActions;
  weather?: RcWeatherActions;
  siteReceptors?: RcSiteReceptorActions;
  sourceTermDrafts: Record<string, SourceTermDraft | undefined>;
  setSourceTermDraft: (categoryId: string, draft: SourceTermDraft | undefined) => void;
  sourceTerms?: RcSourceTermActions;
  editable: boolean;
  mutateRc: (mutator: RcMutator) => void;
  links: RcLinks;
  linked: RcLinkedData;
  stepLinks: RcStepLinks;
}

const RcWorkbookContext = createContext<RcWorkbookContextValue | null>(null);

function RcWorkbookProvider({ data, editable, mutateRc, links = NO_RC_LINKS, linked = NO_RC_LINKED_DATA, sourceTerms, siteReceptors, weather, transport, caseRecords, consequenceRuns, children }: {
  data: RcWorkbookData;
  editable: boolean;
  mutateRc: (mutator: RcMutator) => void;
  links?: RcLinks;
  linked?: RcLinkedData;
  sourceTerms?: RcSourceTermActions;
  siteReceptors?: RcSiteReceptorActions;
  weather?: RcWeatherActions;
  transport?: RcTransportActions;
  caseRecords?: RcCaseActions;
  consequenceRuns?: RcConsequenceRunActions;
  children: React.ReactNode;
}): JSX.Element {
  const [sourceTermDrafts, setDrafts] = useState<Record<string, SourceTermDraft | undefined>>({});
  const setSourceTermDraft = useCallback((categoryId: string, draft: SourceTermDraft | undefined) => {
    setDrafts((previous) => ({ ...previous, [categoryId]: draft }));
  }, []);
  useEffect(() => {
    if (!Object.values(sourceTermDrafts).some(Boolean)) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sourceTermDrafts]);
  const stepLinks = useMemo(() => rcStepLinks(links, linked), [links, linked]);
  const value = useMemo<RcWorkbookContextValue>(
    () => ({ ...data, caseRecords, consequenceRuns, editable, mutateRc, links, linked, stepLinks, sourceTerms, sourceTermDrafts, setSourceTermDraft, siteReceptors,
      weather, transport }),
    [data, caseRecords, consequenceRuns, editable, mutateRc, links, linked, stepLinks, sourceTerms, sourceTermDrafts, setSourceTermDraft, siteReceptors, weather, transport],
  );
  return <RcWorkbookContext.Provider value={value}>{children}</RcWorkbookContext.Provider>;
}

function useRcWorkbook(): RcWorkbookContextValue {
  const ctx = useContext(RcWorkbookContext);
  if (ctx === null) throw new Error("useRcWorkbook must be used inside RcWorkbookProvider");
  return ctx;
}

export { RcWorkbookProvider, useRcWorkbook, type RcWorkbookData, type RcMutator };
