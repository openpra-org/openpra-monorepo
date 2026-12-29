import type { RcCaseRecords } from "interfaces-mef-types/rc/case-records";
import type { RcCaseActions, RcConsequenceRunActions } from "./rcWorkbookContext";
import { removeRcCategoryResult, readRcCaseOutput } from "./rcWorkbookApi";
import { listRcConsequenceRuns, startRcConsequenceRun, readRcConsequenceRun, readRcConsequenceRunTrials, readRcConsequenceRunFile, removeRcConsequenceRun, recordRcConsequenceRun } from "./rcWorkbookApi";
import { WorkbookViewMemory } from "../workbooks/workbookViewMemory";
import { useLinkedWorkbookRefresh } from "../workbooks/useLinkedWorkbookRefresh";
import { JSX, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useWorkbookSharing } from "../workbooks/useWorkbookSharing";
import { WorkbookAccessRedirect } from "../workbooks/workbookAccessRedirect";
import { WorkbookSharingProvider } from "../workbooks/workbookSharing";
import { useWorkbookLiveUpdates } from "../workbooks/useWorkbookLiveUpdates";
import { type RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { ReleaseCategoryInputs } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { withSourceTermSummary } from "interfaces-shared-types/rc-workbooks/source-term-summary";
import { rcWithoutReplacedConsequences, withRcFamilyConsequences } from "interfaces-shared-types/rc-workbooks/family-consequences";
import { rcDerivesFamilyConsequences, rcLinkedDataFor, rcSavedForm, rcSavedSourceRevision, rcShowsSavedCopies, rcWithLinkedData } from "interfaces-shared-types/rc-workbooks/linked-data";
import { rcWithOpenRcMetrics } from "interfaces-shared-types/rc-workbooks/openrc-metrics";
import type { RcSiteReceptors } from "interfaces-mef-types/rc/site-receptors";
import type { RcWeatherInputs } from "interfaces-mef-types/rc/weather";
import type { RcTransportInputs } from "interfaces-mef-types/rc/transport";
import type { RcTransportActions } from "./rcWorkbookContext";
import { importRcTransportFile, saveRcTransport } from "./rcWorkbookApi";
import type { RcWeatherActions } from "./rcWorkbookContext";
import { importRcWeatherFile, saveRcWeather, readRcWeatherTrials } from "./rcWorkbookApi";
import { type PRAConfigurationControl } from "interfaces-mef-types/cross-cutting/pra-configuration-control";
import { type NewlyDevelopedMethod } from "interfaces-mef-types/cross-cutting/newly-developed-methods";
import { fetchJson } from "../api/client";
import { getProject } from "../projects/projectApi";
import { WorkbookRolesModal } from "../workbooks/workbookRolesModal";
import { WorkbookApprovalTable } from "../workbooks/workbookApprovalTable";
import { WorkbookSignCard } from "../workbooks/workbookSignCard";
import { WorkbookRoster } from "../workbooks/workbookRoster";
import { postWorkbookComment, patchWorkbookComment, submitWorkbookForReview, requestWorkbookRevision } from "../workbooks/workbookReviewApi";
import { useAuth } from "../auth/AuthContext";
import {
  getRcWorkbook,
  importRcSiteFile,
  saveRcSiteReceptors,
  readRcSiteOriginal,
  importRcSourceTerm,
  saveRcSourceTerm,
  getRcDocumentDownload,
  getRcExamples,
  loadRcExample,
  unloadRcExample,
  type RcWorkbookRoleName,
  type RcExampleOption,
} from "./rcWorkbookApi";
import { RcWorkbench, type RcWorkbenchActions } from "./rcWorkbench";
import { RcWorkbookProvider, type RcWorkbookData, type RcSourceTermActions, type RcSiteReceptorActions } from "./rcWorkbookContext";
import { useRcMefPatch } from "./useRcMefPatch";
import { LoadExampleModal, UnloadExampleModal } from "../workbooks/exampleWorkbookModal";
import { RcDocumentsCard } from "./rcDocumentsCard";
import { type RcPersona } from "./rcViewData";
import { NO_RC_LINKED_DATA, NO_RC_LINKS, listRcLinkOptions, useRcLinkedWorkbooks, type RcLinks } from "./rcLinks";

const STEP_SR_HINT: Record<string, string | undefined> = {
  scope: "RCRE-A1",
  protective: "RCPA-A1",
  weather: "RCME-A1",
  dispersion: "RCAD-A1",
  quantify: "RCQ-A3",
};

interface RcExampleResponse {
  slug: string;
  kind: string;
  mef: unknown;
  updatedAt: string;
}

interface RcBundleResponse {
  rc: RcExampleResponse;
  configurationControl: RcExampleResponse;
  newlyDevelopedMethods: RcExampleResponse[];
}

function RcWorkbookPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const actingUsername = user?.username ?? "";
  const [data, setData] = useState<RcWorkbookData | null>(null);
  const [myRoles, setMyRoles] = useState<RcWorkbookRoleName[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [loadExOpen, setLoadExOpen] = useState(false);
  const [unloadExOpen, setUnloadExOpen] = useState(false);
  const [hasPreviousMef, setHasPreviousMef] = useState(false);
  const [approvalRefresh, setApprovalRefresh] = useState(0);
  const [projectName, setProjectName] = useState<string>("");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [exampleOptions, setExampleOptions] = useState<RcExampleOption[]>([]);
  const [linkOptions, setLinkOptions] = useState<RcLinks["options"]>(NO_RC_LINKS.options);
  const [dismissedUnavailable, setDismissedUnavailable] = useState<string | null>(null);
  const [recordsAccepted, setRecordsAccepted] = useState(0);
  const workbookName = data?.rc.name ?? "";
  const workbookVersion = data?.rc.version ?? "1";

  useEffect(() => {
    if (id === undefined) return;
    let cancelled = false;
    Promise.all([
      getRcWorkbook(id),
      fetchJson<RcBundleResponse>("/api/example-workbooks/rc-bundle"),
    ])
      .then(async ([workbook, bundle]) => {
        if (cancelled) return;
        const linkChoices = await listRcLinkOptions(workbook.projectId);
        if (cancelled) return;
        setLinkOptions(linkChoices);
        setData({
          rc: workbook.mef,
          cc: bundle.configurationControl.mef as PRAConfigurationControl,
          nms: bundle.newlyDevelopedMethods.map((nm) => nm.mef as NewlyDevelopedMethod),
        });
        setMyRoles(workbook.myRoles);
        setProjectId(workbook.projectId);
        setHasPreviousMef(workbook.hasPreviousMef);
        try {
          const options = await getRcExamples();
          if (!cancelled) setExampleOptions(options);
        } catch {
          if (!cancelled) setExampleOptions([]);
        }
        try {
          const project = await getProject(workbook.projectId);
          if (!cancelled) setProjectName(project.name);
        } catch {
          if (!cancelled) setProjectName("");
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError((err as { message?: string }).message ?? "Could not load this RC workbook");
      });
    return () => { cancelled = true; };
  }, [id]);

  const { links, linked, refresh } = useRcLinkedWorkbooks(data?.rc.linkedWorkbooks, linkOptions);
  useLinkedWorkbookRefresh(refresh);

  const updateRc = useCallback((rc: RadiologicalConsequenceAnalysis): void => {
    setData((prev) => (prev === null ? prev : { ...prev, rc }));
  }, []);

  const handleSaveOk = useCallback((): void => { setSaveError(null); }, []);
  const handleSaveErr = useCallback((message: string): void => { setSaveError(message); }, []);
  const { patch, enqueue } = useRcMefPatch(id ?? "", data?.rc ?? null, handleSaveOk, handleSaveErr);
  const mutateRc = useCallback((mutator: (rc: RadiologicalConsequenceAnalysis) => RadiologicalConsequenceAnalysis): void => {
    const saved = (current: RadiologicalConsequenceAnalysis): RadiologicalConsequenceAnalysis => {
      const read = rcLinkedDataFor(current, linked);
      return rcSavedForm(mutator(rcWithLinkedData(current, read)), read);
    };
    setData((prev) => (prev === null ? prev : { ...prev, rc: saved(prev.rc) }));
    void patch(saved);
  }, [patch, linked]);

  const savedRc = data?.rc;
  const savedRcRef = useRef(savedRc);
  savedRcRef.current = savedRc;
  const latestMutateRc = useRef(mutateRc);
  latestMutateRc.current = mutateRc;
  const read = useMemo(() => (savedRc === undefined ? NO_RC_LINKED_DATA : rcLinkedDataFor(savedRc, linked)), [savedRc, linked]);
  const viewData = useMemo<RcWorkbookData | null>(() => {
    if (data === null || savedRc === undefined) return null;
    const current = rcShowsSavedCopies(savedRc) ? savedRc : rcWithLinkedData(savedRc, read);
    return { ...data, rc: rcWithOpenRcMetrics(current) };
  }, [data, savedRc, read]);
  const unavailableLinks = (links.unavailable ?? []).join(", ");

  useEffect(() => {
    if (recordsAccepted === 0) return;
    latestMutateRc.current((rc) => rc);
  }, [recordsAccepted]);

  const acceptTransport = useCallback((inputs: RcTransportInputs): RcTransportInputs => {
    const held = savedRcRef.current;
    if (held !== undefined) savedRcRef.current = { ...held, atmosphericTransportAndDispersion: { ...held.atmosphericTransportAndDispersion, transportInputs: inputs } };
    setData(previous => previous === null ? previous : { ...previous, rc: { ...previous.rc,
      atmosphericTransportAndDispersion: { ...previous.rc.atmosphericTransportAndDispersion, transportInputs: inputs },
    } });
    return inputs;
  }, []);

  const sourceTerms = useMemo<RcSourceTermActions | undefined>(() => {
    if (!id) return undefined;
    const accept = (category: ReleaseCategoryInputs): ReleaseCategoryInputs => {
      setData((previous) => {
        if (previous === null) return previous;
        const held = previous.rc.releaseCategoryToConsequence.releaseCategoryInputs;
        const next = held.some((c) => c.releaseCategory === category.releaseCategory)
          ? held.map((c) => (c.releaseCategory === category.releaseCategory ? withSourceTermSummary({ ...c, sourceTerm: category.sourceTerm }) : c))
          : [...held, category];
        return { ...previous, rc: { ...previous.rc,
          releaseCategoryToConsequence: { ...previous.rc.releaseCategoryToConsequence, releaseCategoryAndSourceTermReviewed: false, releaseCategoryInputs: next },
        } };
      });
      return category;
    };
    return {
      importFile: (category, revision, file) => enqueue(async () => {
        const imported = await importRcSourceTerm(id, category, revision, file);
        if (imported.transportInputs !== undefined) acceptTransport(imported.transportInputs);
        return accept(imported.category);
      }),
      saveValues: (category, revision, values) => enqueue(async () => accept(await saveRcSourceTerm(id, category, revision, values))),
      typeOver: (category, values) => {
        const held = savedRcRef.current;
        const revision = held === undefined ? 0 : rcSavedSourceRevision(held, category);
        return enqueue(async () => accept(await saveRcSourceTerm(id, category, revision, values)));
      },
      downloadOriginal: async (documentId) => {
        const result = await getRcDocumentDownload(id, documentId);
        window.open(result.url, "_blank", "noopener");
      },
    };
  }, [id, enqueue, acceptTransport]);

  const actions = useMemo<RcWorkbenchActions | undefined>(() => {
    if (id === undefined) return undefined;
    return {
      postComment: async (text, severity, stepId): Promise<void> => {
        const rc = await enqueue(() => postWorkbookComment(id, { text, severity, associatedSr: STEP_SR_HINT[stepId] })) as RadiologicalConsequenceAnalysis;
        updateRc(rc);
      },
      toggleResolve: async (commentId, nextResolved): Promise<void> => {
        const rc = await enqueue(() => patchWorkbookComment(id, commentId, { resolved: nextResolved })) as RadiologicalConsequenceAnalysis;
        updateRc(rc);
      },
      submitForReview: async (): Promise<void> => {
        const rc = await enqueue(() => submitWorkbookForReview(id)) as RadiologicalConsequenceAnalysis;
        updateRc(rc);
      },
      requestRevision: async (note): Promise<void> => {
        const rc = await enqueue(() => requestWorkbookRevision(id, note)) as RadiologicalConsequenceAnalysis;
        updateRc(rc);
      },
    };
  }, [id, updateRc, enqueue]);

  const siteReceptors = useMemo<RcSiteReceptorActions | undefined>(() => {
    if (!id) return undefined;
    const heldRevision = (): number => savedRcRef.current?.protectiveActionParameters.siteAndReceptors?.revision ?? 0;
    const accept = (site: RcSiteReceptors): RcSiteReceptors => {
      const held = savedRcRef.current;
      if (held !== undefined) savedRcRef.current = { ...held, protectiveActionParameters: { ...held.protectiveActionParameters, siteAndReceptors: site } };
      setData(previous => previous === null ? previous : { ...previous, rc: { ...previous.rc,
        protectiveActionParameters: { ...previous.rc.protectiveActionParameters, siteAndReceptors: site },
      } });
      return site;
    };
    return { importFile: file => enqueue(async () => accept(await importRcSiteFile(id, heldRevision(), file))),
      save: (settings, distancesMetres) => enqueue(async () => accept(await saveRcSiteReceptors(id, heldRevision(), settings, distancesMetres))),
      readOriginal: documentId => readRcSiteOriginal(id, documentId),
      viewFile: async (documentId) => {
        const result = await getRcDocumentDownload(id, documentId);
        window.open(result.url, "_blank", "noopener");
      } };
  }, [id, enqueue]);

  const weather = useMemo<RcWeatherActions | undefined>(() => {
    if (!id) return undefined;
    const heldRevision = (): number => savedRcRef.current?.meteorologicalData.weatherInputs?.revision ?? 0;
    const accept = (inputs: RcWeatherInputs): RcWeatherInputs => {
      const held = savedRcRef.current;
      if (held !== undefined) savedRcRef.current = { ...held, meteorologicalData: { ...held.meteorologicalData, weatherInputs: inputs } };
      setData(previous => previous === null ? previous : { ...previous, rc: { ...previous.rc,
        meteorologicalData: { ...previous.rc.meteorologicalData, weatherInputs: inputs },
      } });
      return inputs;
    };
    return { importFile: file => enqueue(async () => accept(await importRcWeatherFile(id, heldRevision(), file))),
      save: (settings, model) => enqueue(async () => accept(await saveRcWeather(id, heldRevision(), settings, model))),
      readTrials: (offset, limit) => readRcWeatherTrials(id, offset, limit),
      viewFile: async (documentId) => {
        const result = await getRcDocumentDownload(id, documentId);
        window.open(result.url, "_blank", "noopener");
      } };
  }, [id, enqueue]);

  const acceptCaseRecords = useCallback((records: RcCaseRecords, runId?: string): void => {
    const recordedNow = runId === undefined ? undefined : records.results.find(result => result.calculation?.runId === runId);
    setData(previous => {
      if (previous === null) return previous;
      const held = recordedNow === undefined ? previous.rc : rcWithoutReplacedConsequences(previous.rc, recordedNow);
      const recorded = { ...held, consequenceQuantification: { ...held.consequenceQuantification, caseRecords: records } };
      return { ...previous, rc: rcDerivesFamilyConsequences(recorded, NO_RC_LINKED_DATA) ? withRcFamilyConsequences(recorded) : recorded };
    });
    setRecordsAccepted(count => count + 1);
  }, []);

  const consequenceRuns = useMemo<RcConsequenceRunActions | undefined>(() => {
    if (!id) return undefined;
    return {
      list: () => listRcConsequenceRuns(id),
      start: request => enqueue(async () => {
        const started = await startRcConsequenceRun(id, request);
        acceptCaseRecords(started.records);
        return started.run;
      }),
      read: runId => readRcConsequenceRun(id, runId),
      readTrials: (runId, distanceIndex, offset) => readRcConsequenceRunTrials(id, runId, distanceIndex, offset),
      readFile: (runId, kind) => readRcConsequenceRunFile(id, runId, kind),
      remove: runId => enqueue(async () => {
        const { records } = await removeRcConsequenceRun(id, runId);
        if (records !== undefined) acceptCaseRecords(records);
      }),
      record: (runId, distanceIndex) => enqueue(async () => acceptCaseRecords(await recordRcConsequenceRun(id, runId, distanceIndex), runId)),
    };
  }, [id, enqueue, acceptCaseRecords]);

  const caseRecords = useMemo<RcCaseActions | undefined>(() => {
    if (!id) return undefined;
    return {
      removeResult: resultId => enqueue(async () => acceptCaseRecords(await removeRcCategoryResult(id, resultId))),
      readOutput: resultId => readRcCaseOutput(id, resultId),
    };
  }, [id, enqueue, acceptCaseRecords]);

  const transport = useMemo<RcTransportActions | undefined>(() => {
    if (!id) return undefined;
    const heldRevision = (): number => savedRcRef.current?.atmosphericTransportAndDispersion.transportInputs?.revision ?? 0;
    return { importFile: (categoryId, file) => enqueue(async () => acceptTransport(await importRcTransportFile(id, heldRevision(), categoryId, file))),
      save: (categoryId, settings) => enqueue(async () => acceptTransport(await saveRcTransport(id, heldRevision(), categoryId, settings))),
      viewFile: async (documentId) => {
        const result = await getRcDocumentDownload(id, documentId);
        window.open(result.url, "_blank", "noopener");
      } };
  }, [id, enqueue, acceptTransport]);

  const sharing = useWorkbookSharing(id, myRoles);
  const refreshFromServer = useCallback(async (): Promise<void> => {
    if (id === undefined) return;
    const workbook = await getRcWorkbook(id);
    updateRc(workbook.mef);
    setMyRoles(workbook.myRoles);
  }, [id, updateRc]);
  useWorkbookLiveUpdates(id, refreshFromServer);

  const availablePersonas = useMemo<RcPersona[]>(() => {
    const out: RcPersona[] = [];
    if (sharing.preparerView) out.push("preparer");
    if (myRoles.includes("reviewer")) out.push("reviewer");
    if (myRoles.includes("approver")) out.push("approver");
    return out;
  }, [myRoles, sharing.preparerView]);

  const [persona, setPersona] = useState<RcPersona>("preparer");
  useEffect(() => {
    if (availablePersonas.length === 0) return;
    if (!availablePersonas.includes(persona)) setPersona(availablePersonas[0]);
  }, [availablePersonas, persona]);

  if (error !== null) {
    return <div className="posw"><main className="posmain"><p className="pws-status pws-status--error">{error}</p></main></div>;
  }
  if (data === null || viewData === null || id === undefined || !sharing.loaded) {
    return <div className="posw"><main className="posmain"><p className="pws-status">Loading workbook…</p></main></div>;
  }

  if (availablePersonas.length === 0) return <WorkbookAccessRedirect projectId={projectId} />;

  const workflowState = data.rc.workflowState;
  const canEdit = myRoles.includes("preparer") || myRoles.includes("co_preparer");
  const editable = sharing.authoring && persona === "preparer" && (workflowState === "DRAFT" || workflowState === "REVISION_REQUIRED");
  const canLoadExample = canEdit && (workflowState === "DRAFT" || workflowState === "REVISION_REQUIRED");
  const canUnloadExample = canLoadExample && hasPreviousMef;

  return (
    <WorkbookSharingProvider workbookId={id} workbookName={workbookName} sharing={sharing}>
    <RcWorkbookProvider key={id} data={viewData} editable={editable} mutateRc={mutateRc} links={links} linked={read} sourceTerms={sourceTerms} siteReceptors={siteReceptors} weather={weather} transport={transport} caseRecords={caseRecords} consequenceRuns={consequenceRuns}>
      <WorkbookViewMemory scope={`rc.${id}`}>
      <RcWorkbench
        data={viewData}
        persona={persona}
        setPersona={setPersona}
        showPersonaPicker={availablePersonas.length > 1}
        availablePersonas={availablePersonas}
        onOpenRoles={() => setRolesOpen(true)}
        onLoadExample={canLoadExample ? () => setLoadExOpen(true) : undefined}
        onUnloadExample={canUnloadExample ? () => setUnloadExOpen(true) : undefined}
        actions={actions}
        headerMeta={{ projectName, workbookName, workbookVersion }}
        renderApprovalTable={() => <WorkbookApprovalTable workbookId={id} refreshSignal={approvalRefresh} />}
        renderSignCard={() => (
          <WorkbookSignCard
            workbookId={id}
            actingUsername={actingUsername}
            currentPersona={persona}
            myOpenComments={data.rc.internalReviewComments.comments.filter((c) => c.authorId === actingUsername && !c.resolved).length}
            refreshSignal={approvalRefresh}
            onSigned={() => setApprovalRefresh((n) => n + 1)}
          />
        )}
        renderRoster={() => <WorkbookRoster workbookId={id} refreshSignal={approvalRefresh} />}
        renderDocuments={() => <RcDocumentsCard workbookId={id} canEdit={sharing.authoring} />}
      />
      </WorkbookViewMemory>
      {unavailableLinks.length > 0 && dismissedUnavailable !== unavailableLinks && (
        <div className="ie-savebar" role="alert">
          <span>Could not load a linked workbook: {unavailableLinks}</span>
          <button type="button" className="ie-savebar__dismiss" onClick={() => setDismissedUnavailable(unavailableLinks)}>Dismiss</button>
        </div>
      )}
      {saveError !== null && (
        <div className="ie-savebar" role="alert">
          <span>Could not save changes: {saveError}</span>
          <button type="button" className="ie-savebar__dismiss" onClick={() => setSaveError(null)}>Dismiss</button>
        </div>
      )}
      {rolesOpen && <WorkbookRolesModal workbookId={id} onClose={() => setRolesOpen(false)} onChanged={(res) => setMyRoles(res.myRoles as RcWorkbookRoleName[])} />}
      {loadExOpen && (
        <LoadExampleModal replacesLinks
          exampleName="RC"
          exampleOptions={exampleOptions}
          choiceLabel="Example"
          exampleNotices={{ "published-rc-inputs": "Numeric inputs in this example come from cited Sandia, NRC, thesis, NNDC and EPA sources. Original files and source references are included. It combines published examples for interface review, not one validated plant accident case. Unspecified settings remain open for the expert; no calculated results are invented." }}
          onCancel={() => setLoadExOpen(false)}
          onConfirm={async (exampleId) => {
            const res = await enqueue(() => loadRcExample(id, exampleId));
            updateRc(res.mef);
            setHasPreviousMef(res.hasPreviousMef);
            setLoadExOpen(false);
          }}
        />
      )}
      {unloadExOpen && (
        <UnloadExampleModal
          onCancel={() => setUnloadExOpen(false)}
          onConfirm={async () => {
            const res = await enqueue(() => unloadRcExample(id));
            updateRc(res.mef);
            setHasPreviousMef(res.hasPreviousMef);
            setUnloadExOpen(false);
          }}
        />
      )}
    </RcWorkbookProvider>
    </WorkbookSharingProvider>
  );
}

export { RcWorkbookPage };
