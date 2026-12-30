import { useMemo, useState, type JSX } from "react";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { type ReviewComment, type WorkflowState } from "interfaces-mef-types/core/pra-common";
import { nextWorkbookVersion } from "interfaces-shared-types/workbooks";
import { WorkbookDemoSignCard } from "../workbooks/workbookDemoSignCard";
import { POSIcon } from "./posIcons";
import { type PosReviewActions } from "./posReviewComments";
import { type PosSigner } from "./posSigners";
import { type PosPersona } from "./posViewData";
import { type Mutator } from "./useMefPatch";

interface PosExampleReview {
  actions: PosReviewActions;
  actingUsername: string;
  signers: PosSigner[];
  isSigned: boolean;
  sign: () => void;
  moveTo: (state: WorkflowState) => void;
}

interface PosExampleSignCardProps {
  pos: PlantOperatingStatesAnalysis;
  persona: PosPersona;
  review: PosExampleReview;
}

function withComments(pos: PlantOperatingStatesAnalysis, comments: ReviewComment[]): PlantOperatingStatesAnalysis {
  const openCount = comments.filter(({ resolved }) => !resolved).length;
  return { ...pos, internalReviewComments: { comments, openCount, resolvedCount: comments.length - openCount } };
}

function withCommentEdited(pos: PlantOperatingStatesAnalysis, commentId: string, values: Partial<ReviewComment>): PlantOperatingStatesAnalysis {
  return withComments(pos, pos.internalReviewComments.comments.map((comment) => (comment.uuid === commentId ? { ...comment, ...values } : comment)));
}

function exampleSigners({ metadata, workflowState }: PlantOperatingStatesAnalysis, isSigned: boolean): PosSigner[] {
  const isApproved = workflowState === "FINAL";
  const isInApproval = workflowState === "INTERNAL_APPROVAL";
  const isInReview = workflowState === "INTERNAL_TECHNICAL_REVIEW";
  return [
    ...metadata.analysts.map((name): PosSigner => ({ role: "preparer", username: name, name, isSigned: isApproved })),
    ...metadata.reviewers.filter(({ role }) => role === "INTERNAL_REVIEWER").map(({ id, name }): PosSigner => ({ role: "reviewer", username: id, name, isSigned: isApproved || isInApproval || (isInReview && isSigned) })),
    ...metadata.reviewers.filter(({ role }) => role === "INTERNAL_APPROVER").map(({ id, name }): PosSigner => ({ role: "approver", username: id, name, isSigned: isApproved || (isInApproval && isSigned) })),
  ];
}

function usePosExampleReview(pos: PlantOperatingStatesAnalysis | undefined, persona: PosPersona, change: (mutator: Mutator) => void): PosExampleReview {
  const [isSigned, setIsSigned] = useState(false);
  const authorRole = persona === "approver" ? "INTERNAL_APPROVER" : "INTERNAL_REVIEWER";
  const actingUsername = (persona === "preparer" ? pos?.metadata.analysts[0] : pos?.metadata.reviewers.find(({ role }) => role === authorRole)?.id) ?? "";

  return useMemo(() => {
    function apply(mutator: Mutator): Promise<void> {
      change(mutator);
      return Promise.resolve();
    }
    function moveTo(workflowState: WorkflowState): Promise<void> {
      setIsSigned(false);
      return apply((draft) => ({ ...draft, workflowState }));
    }
    function startRevision(): Promise<void> {
      setIsSigned(false);
      return apply((draft) => ({ ...draft, version: nextWorkbookVersion(draft.version), workflowState: "DRAFT" }));
    }
    return {
      actingUsername,
      signers: pos === undefined ? [] : exampleSigners(pos, isSigned),
      isSigned,
      sign: () => setIsSigned(true),
      moveTo,
      actions: {
        postComment: ({ text, severity, requirement }) => {
          const comment: ReviewComment = { uuid: crypto.randomUUID(), authorRole, authorId: actingUsername, createdAt: new Date().toISOString(), text, resolved: false, severity, associatedSr: requirement };
          return apply((draft) => withComments(draft, [...draft.internalReviewComments.comments, comment]));
        },
        resolveComment: (commentId, resolved) => apply((draft) => withCommentEdited(draft, commentId, { resolved })),
        saveResolution: (commentId, resolution) => apply((draft) => withCommentEdited(draft, commentId, { resolution })),
        submitForReview: () => moveTo("INTERNAL_TECHNICAL_REVIEW"),
        requestRevision: () => moveTo("REVISION_REQUIRED"),
        startRevision,
      },
    };
  }, [actingUsername, authorRole, change, isSigned, pos]);
}

function PosExampleSignCard({ pos, persona, review: { actingUsername, isSigned, sign, moveTo } }: PosExampleSignCardProps): JSX.Element | null {
  const isApproval = pos.workflowState === "INTERNAL_APPROVAL";
  const isPreparer = persona === "preparer";

  if (isSigned !== isPreparer) return null;
  if (isPreparer && !isApproval) {
    return (
      <div className="poscard posapprove__signcard">
        <p className="posapprove__signhint">All reviewers signed.</p>
        <button type="button" className="posnav__btn posnav__btn--primary posapprove__signbtn" onClick={() => moveTo("INTERNAL_APPROVAL")}>
          <POSIcon.Check /> Send to approver
        </button>
      </div>
    );
  }
  if (!isPreparer && persona !== (isApproval ? "approver" : "reviewer")) return null;
  return (
    <WorkbookDemoSignCard
      persona={persona}
      myOpenComments={pos.internalReviewComments.comments.filter(({ authorId, resolved }) => authorId === actingUsername && !resolved).length}
      submitted
      preparerPhase
      onReviewerApproverSigned={sign}
      onPreparerSigned={() => moveTo("FINAL")}
    />
  );
}

export { PosExampleSignCard, usePosExampleReview };
