import { useId, useState, type JSX } from "react";
import { type PlantStage, type ReviewCommentSeverity } from "interfaces-mef-types/core/pra-common";
import { POSIcon } from "./posIcons";
import { POS_FIELDS } from "./posPlaces";
import { PosResolution } from "./posResolution";
import { PosCommentRequirement, PosResolveButton, PosSeverityBadge, SEVERITY_NAMES, type PosResolveComment } from "./posReviewComment";
import { commentsOfStep, openComments, requirementsOfStep, type PosNewComment } from "./posReviewComments";
import { PosSectionHeading } from "./posSectionHeading";
import { type CommentView } from "./posSelectors";
import { GENERAL_SECTION, POS_SR_DESCRIPTIONS } from "./posViewData";

interface PosCommentFormProps {
  stepId: string;
  plantStage: PlantStage;
  requirement: string;
  onRequirementChange: (requirement: string) => void;
  onPost: (comment: PosNewComment) => Promise<boolean>;
}

interface PosCommentPanelProps extends PosCommentFormProps {
  isOpen: boolean;
  comments: CommentView[];
  onOpenChange: (isOpen: boolean) => void;
  onResolve: PosResolveComment;
  onRequestRevision?: () => void;
}

const SEVERITIES: ReviewCommentSeverity[] = ["MAJOR", "MINOR", "OBSERVATION"];

function PosPanelComment({ comment, onResolve }: { comment: CommentView; onResolve: PosResolveComment }): JSX.Element {
  return (
    <div className="pos-comment">
      <div className="pos-comment__head">
        <span className="pos-avatar pos-avatar--small">{comment.authorInitials}</span>
        <span className="pos-comment__author">{comment.authorName}</span>
        <span className="pos-comment__detail pos-comment__badges">{comment.when}</span>
      </div>
      <PosCommentRequirement requirement={comment.associatedSr} text={comment.requirementText} />
      <p className="pos-comment__text">{comment.text}</p>
      <PosResolution resolution={comment.resolution ?? ""} />
      <div className="pos-comment__foot">
        <PosSeverityBadge severity={comment.severity} />
        <PosResolveButton comment={comment} onResolve={onResolve} />
      </div>
    </div>
  );
}

function PosCommentForm({ stepId, plantStage, requirement: selected, onRequirementChange, onPost }: PosCommentFormProps): JSX.Element {
  const requirementFieldId = useId();
  const severityFieldId = useId();
  const [text, setText] = useState("");
  const [severity, setSeverity] = useState<ReviewCommentSeverity>("MINOR");
  const [isPosting, setIsPosting] = useState(false);
  const requirements = requirementsOfStep(stepId, plantStage);
  const requirement = requirements.includes(selected) ? selected : requirements[0];

  function post(): void {
    setIsPosting(true);
    void onPost({ text: text.trim(), severity, requirement: requirement === GENERAL_SECTION ? undefined : requirement }).then((isPosted) => {
      setIsPosting(false);
      if (isPosted) setText("");
    });
  }

  return (
    <>
      <div className="pos-composer">
        <div className="posfield">
          <label className="posfield__label" htmlFor={requirementFieldId}>Requirement</label>
          <select id={requirementFieldId} className="posfield__select" value={requirement} onChange={(event) => onRequirementChange(event.target.value)}>
            {requirements.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </div>
        <div className="posfield">
          <label className="posfield__label" htmlFor={severityFieldId}>Severity</label>
          <select id={severityFieldId} className="posfield__select" value={severity} onChange={(event) => setSeverity(SEVERITIES.find((option) => option === event.target.value) ?? severity)}>
            {SEVERITIES.map((option) => <option key={option} value={option}>{SEVERITY_NAMES[option]}</option>)}
          </select>
        </div>
        {requirement !== GENERAL_SECTION && <p className="pos-composer__requirement">{POS_SR_DESCRIPTIONS[requirement]}</p>}
      </div>
      <textarea className="posfield__textarea" aria-label={POS_FIELDS.newComment} rows={3} value={text} onChange={(event) => setText(event.target.value)} />
      <div className="posrevdock__composer-foot">
        <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" disabled={isPosting || text.trim().length === 0} onClick={post}>
          <POSIcon.Send /> Post comment
        </button>
      </div>
    </>
  );
}

function PosCommentPanel({ isOpen, comments, onOpenChange, onResolve, onRequestRevision, ...form }: PosCommentPanelProps): JSX.Element {
  const { stepId } = form;
  const isListed = stepId !== "review";
  const listTitle = stepId === "approval" ? "All comments" : "Comments on this step";
  const stepComments = commentsOfStep(comments, stepId);
  return (
    <>
      <button type="button" className={`posrevdock-fab${isOpen ? " posrevdock-fab--open" : ""}`} aria-expanded={isOpen} onClick={() => onOpenChange(!isOpen)}>
        <span>Comments</span>
        <span className="posrevdock-fab__count">{openComments(stepComments).length}</span>
      </button>
      <aside className={`posrevdock${isListed ? "" : " pos-commentpanel--form"}`} role="dialog" aria-label="Reviewer comments" hidden={!isOpen}>
        <div className="posrevdock__head">
          <PosSectionHeading title={isListed ? `${listTitle} (${stepComments.length})` : "Add comment"} />
          <button type="button" className="posdock__close" onClick={() => onOpenChange(false)} aria-label="Close" title="Close"><POSIcon.Close /></button>
        </div>
        {isListed && (
          <div className="posrevdock__body">
            {stepComments.length === 0 && <p className="posmuted">No comments yet.</p>}
            {stepComments.map((comment) => <PosPanelComment key={comment.id} comment={comment} onResolve={onResolve} />)}
          </div>
        )}
        <div className="posrevdock__composer">
          {isListed && <div className="pos-eyebrow">Add comment</div>}
          <PosCommentForm {...form} />
          {onRequestRevision !== undefined && (
            <div className="posrevdock__composer-foot">
              <button type="button" className="posnav__btn posnav__btn--sm" onClick={onRequestRevision}>
                <POSIcon.Close /> Request revision (return to preparer)
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

export { PosCommentPanel };
