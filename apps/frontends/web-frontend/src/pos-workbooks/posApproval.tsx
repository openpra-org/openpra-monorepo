import { useState, type JSX, type ReactNode } from "react";
import { type WorkflowState } from "interfaces-mef-types/core/pra-common";
import { nextWorkbookVersion } from "interfaces-shared-types/workbooks";
import { requirementsMetText, type PosConformance } from "./posConformance";
import { POSIcon } from "./posIcons";
import { openComments } from "./posReviewComments";
import { PosSectionHeading } from "./posSectionHeading";
import { type CommentView } from "./posSelectors";
import { PosSignButton } from "./posSignButton";
import { approvalTitle, signedCount, type PosSigner } from "./posSigners";
import { PosSoonCard } from "./posSoonCard";
import { PosStatusCard, type PosStatusTone } from "./posStatusCard";
import { workflowStateDisplay, type CapabilityCategory } from "./posViewData";
import { usePosWorkbook } from "./posWorkbookContext";
import "./css/posApproval.css";

interface PosNewRevisionProps {
  version: string;
  signers?: PosSigner[];
  onStart: () => Promise<boolean>;
}

interface PosApprovalScreenProps {
  capabilityCategory: CapabilityCategory;
  conformance: PosConformance;
  comments: CommentView[];
  signers?: PosSigner[];
  actingUsername: string;
  onStartRevision?: () => Promise<boolean>;
  signCardSlot?: ReactNode;
  approvalTableSlot?: ReactNode;
}

const STATE_TONES: Partial<Record<WorkflowState, PosStatusTone>> = { INTERNAL_TECHNICAL_REVIEW: "in_review", INTERNAL_APPROVAL: "submitted", FINAL: "approved" };

const AFTER_APPROVAL = ["Peer review", "Audit", "Configuration control"];

function PosNewRevision({ version, signers, onStart }: PosNewRevisionProps): JSX.Element {
  const [isAsking, setIsAsking] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const signatures = signers === undefined ? "signatures" : `${signedCount(signers)} signatures`;

  function start(): void {
    setIsStarting(true);
    void onStart().then(() => {
      setIsStarting(false);
      setIsAsking(false);
    });
  }

  if (!isAsking) {
    return (
      <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => setIsAsking(true)}>
        <POSIcon.Pencil /> New revision
      </button>
    );
  }
  return (
    <div className="pos-toolbar__confirm" role="group" aria-label="New revision">
      <span>{`Start v${nextWorkbookVersion(version)} and remove the ${signatures}?`}</span>
      <PosSignButton sign="tick" label="Start the new revision" disabled={isStarting} onClick={start} />
      <PosSignButton sign="cross" label="Keep the approved version" disabled={isStarting} focused onClick={() => setIsAsking(false)} />
    </div>
  );
}

function PosApprovalScreen({ capabilityCategory, conformance, comments, signers, actingUsername, onStartRevision, signCardSlot, approvalTableSlot }: PosApprovalScreenProps): JSX.Element {
  const { pos: { version, workflowState } } = usePosWorkbook();
  const { label, reviewLabel = label } = workflowStateDisplay(workflowState);
  const resolved = comments.length - openComments(comments).length;
  const attested = [
    { name: "Capability category", value: `${capabilityCategory.name} · ${capabilityCategory.tag}` },
    { name: "Requirements met", value: requirementsMetText(conformance) },
    { name: "Review comments", value: comments.length === 0 ? "No comments" : `${resolved} of ${comments.length} resolved` },
  ];

  return (
    <>
      <PosStatusCard tone={STATE_TONES[workflowState] ?? "draft"} eyebrow={reviewLabel} title={approvalTitle(workflowState, signers, actingUsername)}>
        {onStartRevision !== undefined && <PosNewRevision version={version} signers={signers} onStart={onStartRevision} />}
      </PosStatusCard>

      <div className="poscard">
        <div className="poscard__head"><PosSectionHeading title="What is being attested" /></div>
        <div className="pos-attest">
          <div className="pos-attest__facts pos-facts">
            {attested.map(({ name, value }) => (
              <div key={name} className="pos-fact">
                <span className="pos-fact__name">{name}</span>
                <span>{value}</span>
              </div>
            ))}
          </div>
          {signCardSlot !== undefined && <div className="pos-attest__sign">{signCardSlot}</div>}
        </div>
      </div>

      {approvalTableSlot}

      <PosSoonCard title="After the approval" items={AFTER_APPROVAL} />
    </>
  );
}

export { PosApprovalScreen };
