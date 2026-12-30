import { useEffect, useState } from "react";
import { type WorkflowState } from "interfaces-mef-types/core/pra-common";
import { getPosWorkflowStatus, type PosSignoffRole } from "./posWorkbookApi";

interface PosSigner {
  role: PosSignoffRole;
  username: string;
  name: string;
  isSigned: boolean;
}

function usePosSigners(workbookId: string | undefined, refreshSignal: number): PosSigner[] | undefined {
  const [signers, setSigners] = useState<PosSigner[]>();

  useEffect(() => {
    if (workbookId === undefined) return;
    let isCancelled = false;
    getPosWorkflowStatus(workbookId)
      .then(({ roleHolders }) => {
        if (!isCancelled) setSigners(roleHolders.map(({ role, username, fullName, signedAt }) => ({ role, username, name: fullName, isSigned: signedAt !== null })));
      })
      .catch(() => {
        if (!isCancelled) setSigners(undefined);
      });
    return () => { isCancelled = true; };
  }, [workbookId, refreshSignal]);

  return signers;
}

function signedCount(signers: PosSigner[]): number {
  return signers.filter(({ isSigned }) => isSigned).length;
}

function nextSigners(signers: PosSigner[]): PosSigner[] {
  const approvers = signers.filter(({ role }) => role === "approver");
  const isApproverNext = approvers.length === 0 || signedCount(approvers) < approvers.length;
  const next = isApproverNext ? approvers : signers.filter(({ role }) => role === "preparer" || role === "co_preparer");
  return next.filter(({ isSigned }) => !isSigned);
}

function approvalTitle(state: WorkflowState, signers: PosSigner[] | undefined, actingUsername: string): string | undefined {
  if (state === "FINAL") return "Locked from edits";
  if (state !== "INTERNAL_TECHNICAL_REVIEW" && state !== "INTERNAL_APPROVAL") return "No signatures yet";
  if (signers === undefined) return undefined;
  if (state === "INTERNAL_TECHNICAL_REVIEW") {
    const reviewers = signers.filter(({ role }) => role === "reviewer");
    return `${signedCount(reviewers)} of ${reviewers.length} reviewer${reviewers.length === 1 ? "" : "s"} signed`;
  }
  const next = nextSigners(signers);
  if (next.length === 0) return "No approver assigned";
  if (next.length > 1) return `Awaiting ${next.length} signatures`;
  return next[0].username === actingUsername ? "Awaiting your signature" : `Awaiting ${next[0].name}'s signature`;
}

export { approvalTitle, signedCount, usePosSigners, type PosSigner };
