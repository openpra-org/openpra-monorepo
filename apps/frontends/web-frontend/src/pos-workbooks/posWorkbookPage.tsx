import { JSX, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useWorkbookSharing } from "../workbooks/useWorkbookSharing";
import { WorkbookAccessRedirect } from "../workbooks/workbookAccessRedirect";
import { WorkbookSharingProvider } from "../workbooks/workbookSharing";
import { WorkbookViewMemory } from "../workbooks/workbookViewMemory";
import { useWorkbookLiveUpdates } from "../workbooks/useWorkbookLiveUpdates";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { getProject } from "../projects/projectApi";
import {
  getPosWorkbook,
  postPosComment,
  patchPosComment,
  submitPosForReview,
  requestPosRevision,
  startPosRevision,
  getPosExampleOptions,
  loadPosExample,
  unloadPosExample,
  listPosDocuments,
  uploadPosDocument,
  deletePosDocument,
  getPosDocumentDownload,
  posDocumentContentPath,
  type PosWorkbookRoleName,
  type PosDocumentEntry,
  type PosExampleOption,
} from "./posWorkbookApi";
import { PosWorkbench } from "./posDemoPage";
import { PosWorkbookProvider, type PosWorkbookData } from "./posWorkbookContext";
import { loadPosDaOutages } from "./posDaLinks";
import { withStateHours } from "./posOutageTypes";
import { type PosReviewActions } from "./posReviewComments";
import { usePosSigners } from "./posSigners";
import { LoadExampleModal, UnloadExampleModal } from "../workbooks/exampleWorkbookModal";
import { type PosPersona } from "./posViewData";
import { useMefPatch, type Mutator } from "./useMefPatch";
import { useAuth } from "../auth/AuthContext";
import { WorkbookApprovalTable } from "../workbooks/workbookApprovalTable";
import { WorkbookSignCard } from "../workbooks/workbookSignCard";
import { WorkbookRoster } from "../workbooks/workbookRoster";
import { WorkbookRolesModal } from "../workbooks/workbookRolesModal";

function PosWorkbookPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const actingUsername = user?.username ?? "";
  const [approvalRefresh, setApprovalRefresh] = useState<number>(0);
  const [data, setData] = useState<PosWorkbookData | null>(null);
  const [myRoles, setMyRoles] = useState<PosWorkbookRoleName[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [loadExOpen, setLoadExOpen] = useState(false);
  const [unloadExOpen, setUnloadExOpen] = useState(false);
  const [exampleOptions, setExampleOptions] = useState<PosExampleOption[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [hasPreviousMef, setHasPreviousMef] = useState(false);
  const [documents, setDocuments] = useState<PosDocumentEntry[]>([]);
  const [projectName, setProjectName] = useState<string>("");
  const workbookName = data?.pos.name ?? "";
  const workbookVersion = data?.pos.version ?? "1";

  useEffect(() => {
    if (id === undefined) return;
    let cancelled = false;
    Promise.all([
      getPosWorkbook(id),
      listPosDocuments(id).catch(() => [] as PosDocumentEntry[]),
    ])
      .then(async ([workbook, docs]) => {
        if (cancelled) return;
        setData({ pos: workbook.mef, projectId: workbook.projectId });
        setMyRoles(workbook.myRoles);
        setHasPreviousMef(workbook.hasPreviousMef);
        setDocuments(docs);
        try {
          const project = await getProject(workbook.projectId);
          if (!cancelled) setProjectName(project.name);
        } catch {
          if (!cancelled) setProjectName("");
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError((err as { message?: string }).message ?? "Could not load this POS workbook");
      });
    return () => { cancelled = true; };
  }, [id]);

  const loaded = data !== null;
  const linkedDa = data?.pos.linkedWorkbooks?.DA;
  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    void loadPosDaOutages(linkedDa).then((daOutages) => {
      if (!cancelled) setData((prev) => (prev === null ? prev : { ...prev, daOutages }));
    });
    return () => { cancelled = true; };
  }, [loaded, linkedDa]);

  useEffect(() => {
    let cancelled = false;
    getPosExampleOptions()
      .then((opts) => { if (!cancelled) setExampleOptions(opts); })
      .catch(() => { /* selector falls back to the default example */ });
    return () => { cancelled = true; };
  }, []);

  const updatePos = useCallback((pos: PlantOperatingStatesAnalysis): void => {
    setData((prev) => (prev === null ? prev : { ...prev, pos }));
  }, []);

  const onPatchError = useCallback((message: string): void => {
    console.error("MEF patch failed:", message);
  }, []);

  const { patch } = useMefPatch(
    id ?? "",
    data?.pos ?? null,
    updatePos,
    onPatchError,
  );
  const daOutages = data?.daOutages;
  const mefPatch = useCallback(
    (mutator: Mutator): Promise<void> => patch((draft) => withStateHours(mutator(draft), daOutages ?? [])),
    [patch, daOutages],
  );

  const refreshDocuments = useCallback(async (): Promise<void> => {
    if (id === undefined) return;
    const docs = await listPosDocuments(id);
    setDocuments(docs);
  }, [id]);

  const sharing = useWorkbookSharing(id, myRoles);
  const refreshFromServer = useCallback(async (): Promise<void> => {
    if (id === undefined) return;
    const workbook = await getPosWorkbook(id);
    updatePos(workbook.mef);
    setMyRoles(workbook.myRoles);
  }, [id, updatePos]);
  const refreshApproval = useCallback((): void => setApprovalRefresh((count) => count + 1), []);
  const refreshReview = useCallback((): Promise<void> => {
    refreshApproval();
    return refreshFromServer();
  }, [refreshApproval, refreshFromServer]);
  useWorkbookLiveUpdates(id, refreshReview);

  const availablePersonas = useMemo<PosPersona[]>(() => {
    const out: PosPersona[] = [];
    if (sharing.preparerView) out.push("preparer");
    if (myRoles.includes("reviewer")) out.push("reviewer");
    if (myRoles.includes("approver")) out.push("approver");
    return out;
  }, [myRoles, sharing.preparerView]);

  const [persona, setPersona] = useState<PosPersona>("preparer");

  useEffect(() => {
    if (availablePersonas.length === 0) return;
    if (!availablePersonas.includes(persona)) setPersona(availablePersonas[0]);
  }, [availablePersonas, persona]);

  const signers = usePosSigners(id, approvalRefresh);
  const reviewSaves = useRef<Promise<void>>(Promise.resolve());
  const saveReview = useCallback((save: () => Promise<PlantOperatingStatesAnalysis>): Promise<void> => {
    const saved = reviewSaves.current.then(save).then(updatePos);
    reviewSaves.current = saved.catch(() => undefined);
    return saved;
  }, [updatePos]);

  const actions = useMemo<PosReviewActions | undefined>(() => {
    if (id === undefined) return undefined;
    return {
      postComment: ({ text, severity, requirement }) => saveReview(() => postPosComment(id, { text, severity, associatedSr: requirement })),
      resolveComment: (commentId, resolved) => saveReview(() => patchPosComment(id, commentId, { resolved })),
      saveResolution: (commentId, resolution) => saveReview(() => patchPosComment(id, commentId, { resolution })),
      submitForReview: () => saveReview(() => submitPosForReview(id)).then(refreshApproval),
      requestRevision: () => saveReview(() => requestPosRevision(id, "")).then(refreshApproval),
      startRevision: () => saveReview(() => startPosRevision(id)).then(refreshApproval),
    };
  }, [id, saveReview, refreshApproval]);

  const documentsBundle = useMemo(() => {
    if (id === undefined) return undefined;
    const wfState = data?.pos.workflowState ?? "DRAFT";
    const canUpload = (myRoles.includes("preparer") || myRoles.includes("co_preparer")) && (wfState === "DRAFT" || wfState === "REVISION_REQUIRED");
    return {
      list: documents,
      canUpload,
      contentPath: (documentId: string): string => posDocumentContentPath(id, documentId),
      onUpload: async (file: File): Promise<void> => {
        await uploadPosDocument(id, file);
        await refreshDocuments();
      },
      onDelete: async (documentId: string): Promise<void> => {
        await deletePosDocument(id, documentId);
        await refreshDocuments();
      },
      onDownload: async (documentId: string): Promise<void> => {
        const { url } = await getPosDocumentDownload(id, documentId);
        window.open(url, "_blank", "noopener");
      },
    };
  }, [id, documents, myRoles, data?.pos.workflowState, refreshDocuments]);

  if (error !== null) {
    return <div className="posw"><main className="posmain"><p className="pws-status pws-status--error">{error}</p></main></div>;
  }
  if (data === null || id === undefined || actions === undefined || !sharing.loaded) {
    return <div className="posw"><main className="posmain"><p className="pws-status">Loading workbook…</p></main></div>;
  }

  if (availablePersonas.length === 0) return <WorkbookAccessRedirect projectId={data.projectId ?? null} />;

  const workflowState = data.pos.workflowState;
  const canLoadExample = (myRoles.includes("preparer") || myRoles.includes("co_preparer")) && (workflowState === "DRAFT" || workflowState === "REVISION_REQUIRED");
  const canUnloadExample = canLoadExample && hasPreviousMef;

  return (
    <WorkbookSharingProvider workbookId={id} workbookName={workbookName} sharing={sharing}>
    <PosWorkbookProvider data={data}>
      <WorkbookViewMemory scope={`pos.${id}`}>
      <PosWorkbench
        key={reloadKey}
        data={data}
        persona={persona}
        setPersona={setPersona}
        showPersonaPicker={availablePersonas.length > 1}
        availablePersonas={availablePersonas}
        onOpenRoles={() => setRolesOpen(true)}
        onLoadExample={canLoadExample ? () => setLoadExOpen(true) : undefined}
        onUnloadExample={canUnloadExample ? () => setUnloadExOpen(true) : undefined}
        actions={actions}
        actingUsername={actingUsername}
        signers={signers}
        documents={documentsBundle}
        headerMeta={{
          projectName,
          workbookName,
          workbookVersion,
        }}
        mefPatch={mefPatch}
        mefPatchDebounced={mefPatch}
        renderApprovalTable={() => (
          <WorkbookApprovalTable workbookId={id} refreshSignal={approvalRefresh} />
        )}
        renderSignCard={() => (
          <WorkbookSignCard
            workbookId={id}
            actingUsername={actingUsername}
            currentPersona={persona}
            myOpenComments={data.pos.internalReviewComments.comments.filter((c) => c.authorId === actingUsername && !c.resolved).length}
            refreshSignal={approvalRefresh}
            onSigned={() => void refreshReview().catch((error: Error) => onPatchError(error.message))}
          />
        )}
        renderRoster={() => (
          <WorkbookRoster workbookId={id} refreshSignal={approvalRefresh} />
        )}
      />
      </WorkbookViewMemory>
      {rolesOpen && (
        <WorkbookRolesModal
          workbookId={id}
          onClose={() => setRolesOpen(false)}
          onChanged={(res) => {
            setMyRoles(res.myRoles);
            refreshApproval();
          }}
        />
      )}
      {loadExOpen && (
        <LoadExampleModal replacesLinks
          exampleName="POS"
          exampleOptions={exampleOptions}
          onCancel={() => setLoadExOpen(false)}
          onConfirm={async (exampleId) => {
            const res = await loadPosExample(id, exampleId);
            updatePos(res.mef);
            setReloadKey((k) => k + 1);
            setHasPreviousMef(res.hasPreviousMef);
            await refreshDocuments();
            setLoadExOpen(false);
          }}
        />
      )}
      {unloadExOpen && (
        <UnloadExampleModal
          onCancel={() => setUnloadExOpen(false)}
          onConfirm={async () => {
            const res = await unloadPosExample(id);
            updatePos(res.mef);
            setReloadKey((k) => k + 1);
            setHasPreviousMef(res.hasPreviousMef);
            setUnloadExOpen(false);
          }}
        />
      )}
    </PosWorkbookProvider>
    </WorkbookSharingProvider>
  );
}

export { PosWorkbookPage };
