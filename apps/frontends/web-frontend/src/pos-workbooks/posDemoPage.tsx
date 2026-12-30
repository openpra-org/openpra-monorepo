import { JSX, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WorkbookShareButton, useWorkbookSharingContext } from "../workbooks/workbookSharing";
import { useNavigate } from "react-router-dom";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { fetchJson } from "../api/client";
import { POSIcon } from "./posIcons";
import {
  POS_PROJECT,
  CAPABILITY_CATEGORIES,
  PERSONAS,
  ccIdToMef,
  stageToMef,
  workflowStateDisplay,
  type PosPersona,
  type PosStep,
} from "./posViewData";
import { stepsFromMef, commentsView, type Stage } from "./posSelectors";
import {
  SetupScreen,
  StatesScreen,
  DurationsScreen,
  UncertaintyScreen,
  DraftScreen,
} from "./posScreens";
import { PosDocumentsCard, type PosUploads } from "./posDocumentsCard";
import { PosReviewScreen } from "./posReview";
import { PosApprovalScreen } from "./posApproval";
import { PosCommentPanel } from "./posCommentPanel";
import { posConformance } from "./posConformance";
import { PosConformancePanel } from "./posConformancePanel";
import { PosExampleSignCard, usePosExampleReview } from "./posExampleReview";
import { type PosReviewActions } from "./posReviewComments";
import { type PosSigner } from "./posSigners";
import { generatePosReport } from "./posDocx";
import { PosWorkbookProvider, type PosWorkbookData } from "./posWorkbookContext";
import { EXAMPLE_PREFIX, loadPosDaOutages } from "./posDaLinks";
import { type PosPlace } from "./posPlaces";
import { PosSectionHeading } from "./posSectionHeading";
import { type MefPatcher, type Mutator } from "./useMefPatch";
import { usePosPlace } from "./usePosPlace";
import { TEXT_VIEW, WorkbookViewMemory, useWorkbookView } from "../workbooks/workbookViewMemory";
import "../workbooks/css/workbookWorkspace.css";

interface PosExampleResponse {
  slug: string;
  kind: string;
  mef: unknown;
  updatedAt: string;
}

interface PosBundleResponse {
  pos: PosExampleResponse;
}

interface ExampleOption {
  id: string;
  label: string;
}

interface HeaderMeta {
  projectName: string;
  workbookName: string;
  workbookVersion: string;
}

function WorkspaceHeader({
  stage, setStage, onBack, persona, setPersona, workflowState, showPersonaPicker, availablePersonas, onOpenRoles, onLoadExample, onUnloadExample, headerMeta, onToggleRail, onToggleDock, exampleOptions, selectedExample, onSelectExample,
}: {
  stage: Stage;
  setStage: (s: Stage) => void;
  onBack: () => void;
  persona: PosPersona;
  setPersona: (p: PosPersona) => void;
  workflowState: string;
  showPersonaPicker: boolean;
  availablePersonas: PosPersona[];
  onOpenRoles?: () => void;
  onLoadExample?: () => void;
  onUnloadExample?: () => void;
  headerMeta: HeaderMeta;
  onToggleRail?: () => void;
  onToggleDock?: () => void;
  exampleOptions?: ExampleOption[];
  selectedExample?: string;
  onSelectExample?: (id: string) => void;
}): JSX.Element {
  const isReviewer = persona === "reviewer";
  const isApprover = persona === "approver";
  const personaPill = isReviewer
    ? { cls: "poshd__wfstate--external", text: "Reviewer · view + comment only" }
    : isApprover
      ? { cls: "poshd__wfstate--approver", text: "Approver · view + comment + sign" }
      : null;
  const wf = workflowStateDisplay(workflowState);
  return (
    <header className={`poshd${isReviewer ? " poshd--external" : ""}${isApprover ? " poshd--approver" : ""}`}>
      {onToggleRail !== undefined && (
        <button type="button" className="posw__mobile-toggle" onClick={onToggleRail} aria-label="Open steps">
          <POSIcon.Layers /> Steps
        </button>
      )}
      <div className="poshd__crumb">
        <button type="button" onClick={onBack}><POSIcon.ArrowL /></button>
        <button type="button" onClick={onBack}>{headerMeta.projectName}</button>
        <POSIcon.Chevron />
        <span>Plant Operating States Analysis</span>
        <POSIcon.Chevron />
        <span className="poshd__crumb-current">{headerMeta.workbookName}</span>
        {personaPill !== null ? (
          <span className={`poshd__wfstate ${personaPill.cls}`} title={PERSONAS[persona].blurb}>
            <POSIcon.Lock />
            {personaPill.text}
          </span>
        ) : (
          <span className={`poshd__wfstate poshd__wfstate--${wf.tone}`} title={wf.blurb}>
            <span className="poshd__wfstate-dot" />
            {wf.label}
          </span>
        )}
      </div>

      <div className="poshd__spacer" />

      <div className="poshd__actions">
        {exampleOptions !== undefined && exampleOptions.length > 1 && onSelectExample !== undefined && (
          <label className="poshd__perspective" title="Switch the worked example">
            <span className="poshd__perspective-label">Example</span>
            <select
              className="poshd__perspective-select"
              value={selectedExample}
              onChange={(e) => onSelectExample(e.target.value)}
            >
              {exampleOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>
          </label>
        )}
        {showPersonaPicker && availablePersonas.length > 1 && (
          <label className="poshd__perspective" title="Switch perspective">
            <span className="poshd__perspective-label">View as</span>
            <select
              className="poshd__perspective-select"
              value={persona}
              onChange={(e) => setPersona(e.target.value as PosPersona)}
            >
              {availablePersonas.includes("preparer") && <option value="preparer">Preparer</option>}
              {availablePersonas.includes("reviewer") && <option value="reviewer">Reviewer</option>}
              {availablePersonas.includes("approver") && <option value="approver">Approver</option>}
            </select>
          </label>
        )}
        <WorkbookShareButton />
        {onOpenRoles !== undefined && (
          <button type="button" className="posnav__btn posnav__btn--sm" onClick={onOpenRoles} title="Manage roles">
            <POSIcon.Settings /> Roles
          </button>
        )}
        {onLoadExample !== undefined && (
          <button type="button" className="posnav__btn posnav__btn--sm" onClick={onLoadExample} title="Replace contents with the Generic HTGR example workbook">
            <POSIcon.Sparkle /> Load example
          </button>
        )}
        {onUnloadExample !== undefined && (
          <button type="button" className="posnav__btn posnav__btn--sm" onClick={onUnloadExample} title="Restore the workbook contents that existed before the example was loaded">
            <POSIcon.Close /> Unload example
          </button>
        )}
        <span className="poshd__save-pill">
          <span className="poshd__save-pill-dot" />
          Autosaved · v{headerMeta.workbookVersion}
        </span>
        {onToggleDock !== undefined && (
          <button type="button" className="posw__mobile-toggle" onClick={onToggleDock} aria-label="Open conformance">
            <POSIcon.Eye /> Conformance
          </button>
        )}
      </div>
    </header>
  );
}

function StepRail({
  stepId, setStepId, persona, visibleSteps, mobileOpen, onClose,
}: {
  stepId: string;
  setStepId: (id: string) => void;
  persona: PosPersona;
  visibleSteps: PosStep[];
  mobileOpen: boolean;
  onClose: () => void;
}): JSX.Element {
  const idx = Math.max(0, visibleSteps.findIndex((s) => s.id === stepId));
  const pct = ((idx + 1) / visibleSteps.length) * 100;
  const eyebrow = persona === "reviewer" ? "Reviewer view" : persona === "approver" ? "Approver view" : "Workspace progress";
  return (
    <aside className={`posw__rail${mobileOpen ? " posw__rail--mobile-open" : ""}`} aria-label="POS analysis steps">
      <div className="posrail__head">
        <div className="posrail__head-top">
          <span className="posrail__eyebrow">{eyebrow}</span>
          <button type="button" className="posdock__close" onClick={onClose} aria-label="Hide steps" title="Hide steps"><POSIcon.Close /></button>
        </div>
        <div className="posrail__progress">
          <span className="posrail__progress-num">{idx + 1}</span>
          <span className="posrail__progress-total">/ {visibleSteps.length} steps</span>
        </div>
        <div className="posrail__bar"><div className="posrail__bar-fill" style={{ width: `${pct}%` }} /></div>
      </div>
      <ul className="posrail__list">
        {visibleSteps.map((s, i) => {
          const active = s.id === stepId;
          const complete = s.status === "complete";
          const idle = s.status === "idle";
          const warn = s.warn === true && !active;
          const prevNum = i > 0 ? parseInt(visibleSteps[i - 1].num, 10) : null;
          const showJump = prevNum !== null && parseInt(s.num, 10) - prevNum > 1;
          return (
            <li key={s.id}>
              {showJump && (
                <div className="posrail__jump" aria-hidden="true">
                  <span className="posrail__jump-label">Step 05 (Draft) is hidden in this view</span>
                </div>
              )}
              <button
                type="button"
                className={`posrail__step${active ? " posrail__step--active" : ""}${complete ? " posrail__step--complete" : ""}${idle ? " posrail__step--idle" : ""}`}
                onClick={() => setStepId(s.id)}
              >
                <span className="posrail__step-num">{complete ? <POSIcon.Check /> : s.num}</span>
                <span>
                  <span className="posrail__step-label">{s.label}</span>
                </span>
                <span className="posrail__step-warn" style={{ background: warn ? "var(--color-warning)" : "transparent" }} />
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

const DEFAULT_PERSONAS: PosPersona[] = ["preparer", "reviewer", "approver"];

function PosWorkbench({ data, persona, setPersona, showPersonaPicker, availablePersonas = DEFAULT_PERSONAS, onOpenRoles, onLoadExample, onUnloadExample, actions, actingUsername, signers, documents, headerMeta, mefPatch, mefPatchDebounced, renderApprovalTable, renderSignCard, renderRoster, exampleOptions, selectedExample, onSelectExample }: {
  data: PosWorkbookData;
  persona: PosPersona;
  setPersona: (p: PosPersona) => void;
  showPersonaPicker: boolean;
  availablePersonas?: PosPersona[];
  onOpenRoles?: () => void;
  onLoadExample?: () => void;
  onUnloadExample?: () => void;
  actions: PosReviewActions;
  actingUsername: string;
  signers?: PosSigner[];
  documents?: PosUploads;
  headerMeta: HeaderMeta;
  mefPatch?: MefPatcher["patch"];
  mefPatchDebounced?: MefPatcher["patchDebounced"];
  renderApprovalTable?: () => JSX.Element | null;
  renderSignCard?: () => JSX.Element | null;
  renderRoster?: () => JSX.Element | null;
  exampleOptions?: ExampleOption[];
  selectedExample?: string;
  onSelectExample?: (id: string) => void;
}): JSX.Element {
  const navigate = useNavigate();
  const isReviewer = persona === "reviewer";
  const isApprover = persona === "approver";
  const isPreparer = persona === "preparer";
  const { sharedOnly, authoring } = useWorkbookSharingContext();

  const visibleSteps = useMemo(() => stepsFromMef(data.pos, persona), [data.pos, persona]);

  const mefCcId = data.pos.capabilityCategory === "CC-I" ? "cc-i" : "cc-ii";
  const mefStage: Stage = data.pos.plantStage === "OPERATIONAL" ? "operational" : "pre_operational";
  const [ccId, setCcId] = useState<string>(mefCcId);
  const [stage, setStage] = useState<Stage>(mefStage);

  useEffect(() => { setCcId(mefCcId); }, [mefCcId]);
  useEffect(() => { setStage(mefStage); }, [mefStage]);

  const [savedStepId, setStepIdState] = useWorkbookView<string>("pos.step", visibleSteps[0]?.id ?? "setup", TEXT_VIEW);
  const stepId = visibleSteps.some((s) => s.id === savedStepId) ? savedStepId : visibleSteps[0]?.id ?? "setup";
  const [dockOpen, setDockOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const [railMobileOpen, setRailMobileOpen] = useState(false);
  const [dockMobileOpen, setDockMobileOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentRequirement, setCommentRequirement] = useState("");
  const [workspace, showPlace] = usePosPlace(setStepId);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const comments = useMemo(() => commentsView(data.pos), [data.pos]);
  const workflowState = data.pos.workflowState;
  const canEdit = isPreparer && authoring && (workflowState === "DRAFT" || workflowState === "REVISION_REQUIRED");
  const { daOutages } = data;
  const hasOutageTypes = data.pos.outageTypes !== undefined;
  const isInReview = workflowState === "INTERNAL_TECHNICAL_REVIEW";
  const isInApproval = workflowState === "INTERNAL_APPROVAL";
  const approved = workflowState === "FINAL";

  useEffect(() => {
    if (savedStepId !== stepId) setStepIdState(stepId);
  }, [savedStepId, stepId, setStepIdState]);

  useEffect(() => {
    if (canEdit && hasOutageTypes && daOutages !== undefined && mefPatch !== undefined) void mefPatch((draft) => draft);
  }, [canEdit, hasOutageTypes, daOutages, mefPatch]);

  function setStepId(id: string): void {
    setStepIdState(id);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }

  function showConformance(): void {
    setDockOpen(true);
    setDockMobileOpen(window.matchMedia("(max-width: 1100px)").matches);
  }

  function openPlace(place: PosPlace): void {
    if (place.commentOn !== undefined && !isPreparer) {
      setCommentRequirement(place.commentOn);
      setCommentsOpen(true);
    }
    setDockMobileOpen(false);
    showPlace(place);
  }

  function flash(msg: string): void {
    setToast(msg);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }

  function handleGenerate(final: boolean): void {
    flash(final ? "Generating report…" : "Generating draft report…");
    generatePosReport(data.pos, final).catch(() => flash("Could not generate the report"));
  }

  function report(save: Promise<void>, doneText?: string): Promise<boolean> {
    return save.then(
      () => {
        if (doneText !== undefined) flash(doneText);
        return true;
      },
      (error: Error) => {
        flash(error.message);
        return false;
      },
    );
  }

  function submitDraft(): void {
    void report(actions.submitForReview(), "Submitted for internal review").then((isSubmitted) => {
      if (isSubmitted) setStepId("review");
    });
  }

  function resolveComment(commentId: string, resolved: boolean): void {
    void report(actions.resolveComment(commentId, resolved));
  }

  function saveResolution(commentId: string, resolution: string): Promise<boolean> {
    return report(actions.saveResolution(commentId, resolution));
  }

  function requestRevision(): void {
    void report(actions.requestRevision(), "Revision requested");
  }

  function startRevision(): Promise<boolean> {
    return report(actions.startRevision(), "New revision started");
  }

  const idx = Math.max(0, visibleSteps.findIndex((s) => s.id === stepId));
  const step = visibleSteps[idx] ?? visibleSteps[0];
  const prev = visibleSteps[idx - 1];
  const next = visibleSteps[idx + 1];
  const cc = CAPABILITY_CATEGORIES.find((c) => c.id === ccId) ?? CAPABILITY_CATEGORIES[0];
  const conformance = useMemo(
    () => posConformance({ ...data.pos, capabilityCategory: ccIdToMef(ccId), plantStage: stageToMef(stage) }, daOutages),
    [data.pos, daOutages, ccId, stage],
  );

  const screenProps = { ccId, setCcId, stage, setStage, onAction: flash, mefPatch, mefPatchDebounced, canEdit };

  function renderScreen(): JSX.Element | null {
    switch (stepId) {
      case "setup": return <SetupScreen {...screenProps} />;
      case "states": return <StatesScreen {...screenProps} />;
      case "durations": return <DurationsScreen {...screenProps} />;
      case "uncertainty": return <UncertaintyScreen {...screenProps} />;
      case "draft": return <DraftScreen cc={cc} conformance={conformance} onShowConformance={showConformance} stage={stage} setCcId={setCcId} setStage={setStage} mefPatch={mefPatch} canEdit={canEdit} documents={
        <PosDocumentsCard uploads={documents} canEdit={canEdit} mefPatch={mefPatch} onAction={flash} />
      } onGenerate={handleGenerate} onSubmitDraft={submitDraft} canSubmit={isPreparer && !sharedOnly && (workflowState === "DRAFT" || workflowState === "REVISION_REQUIRED")} />;
      case "review": return (
        <PosReviewScreen
          comments={comments}
          onResolve={isPreparer ? undefined : resolveComment}
          onSaveResolution={isPreparer && !sharedOnly && !approved ? saveResolution : undefined}
          rosterSlot={renderRoster?.()}
          signCardSlot={isInReview ? renderSignCard?.() : undefined}
        />
      );
      case "approval": return (
        <PosApprovalScreen
          capabilityCategory={cc}
          conformance={conformance}
          comments={comments}
          signers={signers}
          actingUsername={actingUsername}
          onStartRevision={isPreparer && !sharedOnly && approved ? startRevision : undefined}
          signCardSlot={isInApproval ? renderSignCard?.() : undefined}
          approvalTableSlot={renderApprovalTable?.()}
        />
      );
      default: return null;
    }
  }

  return (
    <div ref={workspace} className={`posw pos-workspace${isReviewer ? " posw--external posw--reviewer" : ""}${isApprover ? " posw--approver" : ""}`} data-screen-label={`POS — ${step.label}`}>
      {isReviewer && <div className="poshd__extbar" />}
      {isApprover && <div className="poshd__apprbar" />}
      <WorkspaceHeader stage={stage} setStage={setStage} onBack={() => navigate(-1)} persona={persona} setPersona={setPersona} workflowState={data.pos.workflowState} showPersonaPicker={showPersonaPicker} availablePersonas={availablePersonas} onOpenRoles={onOpenRoles} onLoadExample={onLoadExample} onUnloadExample={onUnloadExample} headerMeta={headerMeta} onToggleRail={() => setRailMobileOpen((v) => !v)} onToggleDock={() => { setDockOpen(true); setDockMobileOpen((v) => !v); }} exampleOptions={exampleOptions} selectedExample={selectedExample} onSelectExample={onSelectExample} />

      <div className={`posw__shell${railOpen ? "" : " posw__shell--rail-closed"}${dockOpen ? "" : " posw__shell--dock-closed"}`}>
        {(railOpen || railMobileOpen) && <StepRail stepId={stepId} setStepId={(id) => { setStepId(id); setRailMobileOpen(false); }} persona={persona} visibleSteps={visibleSteps} mobileOpen={railMobileOpen} onClose={() => { if (railMobileOpen) setRailMobileOpen(false); else setRailOpen(false); }} />}

        <main className="posmain" aria-label="Step content">
          <div className="posmain__head">
            <div className="posmain__title-block">
              <div className="posmain__eyebrow">{`Step ${step.num}`}</div>
              <PosSectionHeading
                title={step.label}
                level={1}
                className="posmain__title"
                main
              />
            </div>
            <div className="posmain__actions">
              {!railOpen && <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => setRailOpen(true)}><POSIcon.Layers /> Show steps</button>}
              {!dockOpen && (
                <button type="button" className="posnav__btn posnav__btn--sm pos-show-conformance" onClick={showConformance}>
                  <POSIcon.Eye /> Show conformance
                </button>
              )}
            </div>
          </div>

          {renderScreen()}

          <div className="posnav">
            {prev ? (
              <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => setStepId(prev.id)}>
                <POSIcon.ArrowL /> {prev.label}
              </button>
            ) : <span />}
            {next ? (
              <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" onClick={() => setStepId(next.id)}>
                Next: {next.label} <POSIcon.ArrowR />
              </button>
            ) : <span />}
          </div>
        </main>

        {dockOpen && (
          <PosConformancePanel
            conformance={conformance}
            capabilityCategory={cc}
            isDrawerOpen={dockMobileOpen}
            onOpenPlace={openPlace}
            onClose={() => { setDockOpen(false); setDockMobileOpen(false); }}
          />
        )}
        {(railMobileOpen || dockMobileOpen) && (
          <div
            className="posw__mobile-scrim"
            onClick={() => { setRailMobileOpen(false); setDockMobileOpen(false); }}
            aria-hidden="true"
          />
        )}
      </div>


      {toast !== null && <div className="postoast" role="status">{toast}</div>}

      {!isPreparer && (
        <PosCommentPanel
          stepId={stepId}
          plantStage={data.pos.plantStage}
          comments={comments}
          isOpen={commentsOpen}
          requirement={commentRequirement}
          onOpenChange={setCommentsOpen}
          onRequirementChange={setCommentRequirement}
          onPost={(comment) => report(actions.postComment(comment), "Comment posted")}
          onResolve={resolveComment}
          onRequestRevision={isInReview || isInApproval ? requestRevision : undefined}
        />
      )}
    </div>
  );
}

function PosDemoPage(): JSX.Element {
  const [examples, setExamples] = useState<ExampleOption[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [data, setData] = useState<PosWorkbookData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [persona, setPersona] = useState<PosPersona>("preparer");
  const changePos = useCallback((mutator: Mutator): void => {
    setData((prev) => (prev === null ? prev : { ...prev, pos: mutator(prev.pos) }));
  }, []);
  const review = usePosExampleReview(data?.pos, persona, changePos);

  useEffect(() => {
    let cancelled = false;
    fetchJson<ExampleOption[]>("/api/example-workbooks/pos-examples")
      .then((res) => {
        if (cancelled) return;
        setExamples(res);
        setSelected((cur) => (cur.length > 0 ? cur : res[0]?.id ?? "htgr"));
      })
      .catch(() => {
        if (cancelled) return;
        setSelected((cur) => (cur.length > 0 ? cur : "htgr"));
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (selected.length > 0) {
      setData(null);
      setError(null);
      fetchJson<PosBundleResponse>(`/api/example-workbooks/pos-bundle?example=${encodeURIComponent(selected)}`)
        .then((res) => {
          if (cancelled) return;
          const example = res.pos.mef as PlantOperatingStatesAnalysis;
          const pos = example.linkedWorkbooks?.DA === undefined ? { ...example, linkedWorkbooks: { ...example.linkedWorkbooks, DA: `${EXAMPLE_PREFIX}${selected}` } } : example;
          setData({ pos });
          void loadPosDaOutages(pos.linkedWorkbooks?.DA).then((daOutages) => {
            if (!cancelled) setData((prev) => (prev === null ? prev : { ...prev, daOutages }));
          });
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setError((err as { message?: string }).message ?? "Could not load the example workbook");
        });
    }
    return () => { cancelled = true; };
  }, [selected]);

  if (error !== null) {
    return <div className="posw"><main className="posmain"><p className="pws-status pws-status--error">{error}</p></main></div>;
  }
  if (data === null) {
    return <div className="posw"><main className="posmain"><p className="pws-status">Loading example workbook…</p></main></div>;
  }

  const identity = data.pos.metadata.plantIdentity;
  const stageLabel = data.pos.plantStage === "OPERATIONAL" ? "Operational" : "Pre-operational";
  const headerMeta: HeaderMeta = {
    projectName: identity !== undefined ? `${identity.name} ${stageLabel} PRA` : POS_PROJECT.projectName,
    workbookName: data.pos.name,
    workbookVersion: String(data.pos.version),
  };

  return (
    <PosWorkbookProvider key={selected} data={data}>
      <WorkbookViewMemory scope={null}>
        <PosWorkbench
          data={data}
          persona={persona}
          setPersona={setPersona}
          showPersonaPicker={true}
          actions={review.actions}
          actingUsername={review.actingUsername}
          signers={review.signers}
          renderSignCard={() => <PosExampleSignCard key={persona} pos={data.pos} persona={persona} review={review} />}
          headerMeta={headerMeta}
          exampleOptions={examples}
          selectedExample={selected}
          onSelectExample={setSelected}
        />
      </WorkbookViewMemory>
    </PosWorkbookProvider>
  );
}

export { PosDemoPage, PosWorkbench };
