import { JSX, useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useWorkbookSharing } from "../workbooks/useWorkbookSharing";
import { WorkbookAccessRedirect } from "../workbooks/workbookAccessRedirect";
import { WorkbookSharingProvider } from "../workbooks/workbookSharing";
import { WorkbookViewMemory } from "../workbooks/workbookViewMemory";
import { useWorkbookLiveUpdates } from "../workbooks/useWorkbookLiveUpdates";
import { type RiskIntegration } from "interfaces-mef-types/ri/risk-integration";
import { type PRAConfigurationControl } from "interfaces-mef-types/cross-cutting/pra-configuration-control";
import { type NewlyDevelopedMethod } from "interfaces-mef-types/cross-cutting/newly-developed-methods";
import { type Workbook } from "interfaces-shared-types";
import { fetchJson } from "../api/client";
import { getProject } from "../projects/projectApi";
import { useLinkedWorkbookRefresh } from "../workbooks/useLinkedWorkbookRefresh";
import { WorkbookRolesModal } from "../workbooks/workbookRolesModal";
import { WorkbookApprovalTable } from "../workbooks/workbookApprovalTable";
import { WorkbookSignCard } from "../workbooks/workbookSignCard";
import { WorkbookRoster } from "../workbooks/workbookRoster";
import { postWorkbookComment, patchWorkbookComment, submitWorkbookForReview, requestWorkbookRevision } from "../workbooks/workbookReviewApi";
import { useAuth } from "../auth/AuthContext";
import {
  getRiWorkbook,
  getRiExamples,
  loadRiExample,
  unloadRiExample,
  listRiLinkOptions,
  type RiWorkbookRoleName,
  type RiExampleOption,
} from "./riWorkbookApi";
import { RiWorkbench, type RiWorkbenchActions } from "./riWorkbench";
import { RiWorkbookProvider, EMPTY_UPSTREAM, useRiUpstream, type RiWorkbookData } from "./riWorkbookContext";
import { riShowsSavedCopies, riWithLinkedData, riWithoutLinkedData } from "./riLinkedData";
import { useRiMefPatch } from "./useRiMefPatch";
import { LoadExampleModal, UnloadExampleModal } from "../workbooks/exampleWorkbookModal";
import { RiDocumentsCard } from "./riDocumentsCard";
import { type RiLinkCode, type RiPersona } from "./riViewData";

const STEP_SR_HINT: Record<string, string | undefined> = {
  application: "RI-A1",
  inputs: "RI-B1",
  integrate: "RI-B2",
  aggregate: "RI-B3",
  uncertainty: "RI-C1",
  handoff: "RI-D1",
};

interface RiExampleResponse {
  slug: string;
  kind: string;
  mef: unknown;
  updatedAt: string;
}

interface RiBundleResponse {
  ri: RiExampleResponse;
  configurationControl: RiExampleResponse;
  newlyDevelopedMethods: RiExampleResponse[];
}

function RiWorkbookPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const actingUsername = user?.username ?? "";
  const [data, setData] = useState<RiWorkbookData | null>(null);
  const [myRoles, setMyRoles] = useState<RiWorkbookRoleName[]>([]);
  const [exampleOptions, setExampleOptions] = useState<RiExampleOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [loadExOpen, setLoadExOpen] = useState(false);
  const [unloadExOpen, setUnloadExOpen] = useState(false);
  const [hasPreviousMef, setHasPreviousMef] = useState(false);
  const [approvalRefresh, setApprovalRefresh] = useState(0);
  const [projectName, setProjectName] = useState<string>("");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [linkOptions, setLinkOptions] = useState<Record<RiLinkCode, Workbook[]>>(EMPTY_UPSTREAM.options);
  const [dismissedUnavailable, setDismissedUnavailable] = useState<string | null>(null);
  const workbookName = data?.ri.name ?? "";
  const workbookVersion = data?.ri.version ?? "1";

  useEffect(() => {
    if (id === undefined) return;
    let cancelled = false;
    Promise.all([
      getRiWorkbook(id),
      fetchJson<RiBundleResponse>("/api/example-workbooks/ri-bundle"),
    ])
      .then(async ([workbook, bundle]) => {
        if (cancelled) return;
        const linkChoices = await listRiLinkOptions(workbook.projectId);
        if (cancelled) return;
        setLinkOptions(linkChoices);
        setData({
          ri: workbook.mef,
          cc: bundle.configurationControl.mef as PRAConfigurationControl,
          nms: bundle.newlyDevelopedMethods.map((nm) => nm.mef as NewlyDevelopedMethod),
        });
        setMyRoles(workbook.myRoles);
        setProjectId(workbook.projectId);
        setHasPreviousMef(workbook.hasPreviousMef);
        try {
          const options = await getRiExamples();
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
        setError((err as { message?: string }).message ?? "Could not load this RI workbook");
      });
    return () => { cancelled = true; };
  }, [id]);

  const { upstream, refresh } = useRiUpstream(data?.ri.applicationContext?.linkedWorkbooks, linkOptions);
  useLinkedWorkbookRefresh(refresh);

  const updateRi = useCallback((ri: RiskIntegration): void => {
    setData((prev) => (prev === null ? prev : { ...prev, ri }));
  }, []);

  const handleSaveOk = useCallback((): void => { setSaveError(null); }, []);
  const handleSaveErr = useCallback((message: string): void => { setSaveError(message); }, []);
  const { patch } = useRiMefPatch(id ?? "", data?.ri ?? null, handleSaveOk, handleSaveErr);
  const mutateRi = useCallback((mutator: (ri: RiskIntegration) => RiskIntegration): void => {
    const saved = (current: RiskIntegration): RiskIntegration => riWithoutLinkedData(mutator(riWithLinkedData(current, upstream)), upstream);
    setData((prev) => (prev === null ? prev : { ...prev, ri: saved(prev.ri) }));
    void patch(saved);
  }, [patch, upstream]);

  const savedRi = data?.ri;
  const viewData = useMemo<RiWorkbookData | null>(() => {
    if (data === null || savedRi === undefined) return null;
    return riShowsSavedCopies(savedRi) ? data : { ...data, ri: riWithLinkedData(savedRi, upstream) };
  }, [data, savedRi, upstream]);
  const unavailableLinks = (upstream.unavailable ?? []).join(", ");

  const actions = useMemo<RiWorkbenchActions | undefined>(() => {
    if (id === undefined) return undefined;
    return {
      postComment: async (text, severity, stepId): Promise<void> => {
        const ri = await postWorkbookComment(id, { text, severity, associatedSr: STEP_SR_HINT[stepId] }) as RiskIntegration;
        updateRi(ri);
      },
      toggleResolve: async (commentId, nextResolved): Promise<void> => {
        const ri = await patchWorkbookComment(id, commentId, { resolved: nextResolved }) as RiskIntegration;
        updateRi(ri);
      },
      submitForReview: async (): Promise<void> => {
        const ri = await submitWorkbookForReview(id) as RiskIntegration;
        updateRi(ri);
      },
      requestRevision: async (note): Promise<void> => {
        const ri = await requestWorkbookRevision(id, note) as RiskIntegration;
        updateRi(ri);
      },
    };
  }, [id, updateRi]);

  const sharing = useWorkbookSharing(id, myRoles);
  const refreshFromServer = useCallback(async (): Promise<void> => {
    if (id === undefined) return;
    const workbook = await getRiWorkbook(id);
    updateRi(workbook.mef);
    setMyRoles(workbook.myRoles);
  }, [id, updateRi]);
  useWorkbookLiveUpdates(id, refreshFromServer);

  const availablePersonas = useMemo<RiPersona[]>(() => {
    const out: RiPersona[] = [];
    if (sharing.preparerView) out.push("preparer");
    if (myRoles.includes("reviewer")) out.push("reviewer");
    if (myRoles.includes("approver")) out.push("approver");
    return out;
  }, [myRoles, sharing.preparerView]);

  const [persona, setPersona] = useState<RiPersona>("preparer");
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

  const workflowState = data.ri.workflowState;
  const canEdit = myRoles.includes("preparer") || myRoles.includes("co_preparer");
  const editable = persona === "preparer" && sharing.authoring && (workflowState === "DRAFT" || workflowState === "REVISION_REQUIRED");
  const canLoadExample = canEdit && (workflowState === "DRAFT" || workflowState === "REVISION_REQUIRED");
  const canUnloadExample = canLoadExample && hasPreviousMef;

  return (
    <WorkbookSharingProvider workbookId={id} workbookName={workbookName} sharing={sharing}>
    <RiWorkbookProvider data={viewData} editable={editable} mutateRi={mutateRi} upstream={upstream}>
      <WorkbookViewMemory scope={`ri.${id}`}>
      <RiWorkbench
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
            myOpenComments={data.ri.internalReviewComments.comments.filter((c) => c.authorId === actingUsername && !c.resolved).length}
            refreshSignal={approvalRefresh}
            onSigned={() => setApprovalRefresh((n) => n + 1)}
          />
        )}
        renderRoster={() => <WorkbookRoster workbookId={id} refreshSignal={approvalRefresh} />}
        renderDocuments={() => <RiDocumentsCard workbookId={id} canEdit={sharing.authoring} />}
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
      {rolesOpen && <WorkbookRolesModal workbookId={id} onClose={() => setRolesOpen(false)} onChanged={(res) => setMyRoles(res.myRoles as RiWorkbookRoleName[])} />}
      {loadExOpen && (
        <LoadExampleModal replacesLinks
          exampleName="RI"
          exampleOptions={exampleOptions}
          exampleNotices={{ "published-ri-inputs": "Every frequency and dose in this example comes from the Kemmerer Unit 1 PSAR Rev. 1 and the applicant's RCI response, entered by hand with its source. Where the PSAR gives only plant totals, the workbook records the gap instead of inventing a value." }}
          onCancel={() => setLoadExOpen(false)}
          onConfirm={async (exampleId) => {
            const res = await loadRiExample(id, exampleId);
            updateRi(res.mef);
            setHasPreviousMef(res.hasPreviousMef);
            setLoadExOpen(false);
          }}
        />
      )}
      {unloadExOpen && (
        <UnloadExampleModal
          onCancel={() => setUnloadExOpen(false)}
          onConfirm={async () => {
            const res = await unloadRiExample(id);
            updateRi(res.mef);
            setHasPreviousMef(res.hasPreviousMef);
            setUnloadExOpen(false);
          }}
        />
      )}
    </RiWorkbookProvider>
    </WorkbookSharingProvider>
  );
}

export { RiWorkbookPage };
