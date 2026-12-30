import { type JSX } from "react";
import { type ReviewCommentSeverity } from "interfaces-mef-types/core/pra-common";
import { POSIcon } from "./posIcons";
import { POS_FIELDS } from "./posPlaces";
import { PosResolution } from "./posResolution";
import { type CommentView } from "./posSelectors";
import { Badge } from "./posShared";

type PosResolveComment = (commentId: string, resolved: boolean) => void;
type PosSaveResolution = (commentId: string, resolution: string) => Promise<boolean>;

interface PosReviewCommentProps {
  comment: CommentView;
  onResolve?: PosResolveComment;
  onSaveResolution?: PosSaveResolution;
}

const SEVERITY_NAMES: Record<ReviewCommentSeverity, string> = { MAJOR: "Major", MINOR: "Minor", OBSERVATION: "Observation" };

const SEVERITY_TONES: Record<ReviewCommentSeverity, string> = { MAJOR: " posbadge--block", MINOR: " posbadge--warn", OBSERVATION: "" };

function PosSeverityBadge({ severity }: Pick<CommentView, "severity">): JSX.Element {
  return <span className={`posbadge${SEVERITY_TONES[severity]}`}><span className="posbadge__dot" />{SEVERITY_NAMES[severity]}</span>;
}

function PosResolveButton({ comment: { id, resolved }, onResolve }: { comment: CommentView; onResolve: PosResolveComment }): JSX.Element {
  return (
    <button type="button" className={`posnav__btn posnav__btn--sm${resolved ? "" : " posnav__btn--primary"}`} onClick={() => onResolve(id, !resolved)}>
      {resolved ? <><POSIcon.Close /> Reopen</> : <><POSIcon.Check /> Mark resolved</>}
    </button>
  );
}

function PosCommentRequirement({ requirement, text }: { requirement?: string; text?: string }): JSX.Element | null {
  if (requirement === undefined) return null;
  return (
    <div className="pos-comment__requirement">
      <span className="poschip">{requirement}</span>
      {text !== undefined && <span>{text}</span>}
    </div>
  );
}

function PosReviewComment({ comment, onResolve, onSaveResolution }: PosReviewCommentProps): JSX.Element {
  const { id, severity, resolved, associatedSr, requirementText, resolution = "" } = comment;
  return (
    <div className="pos-comment pos-comment--wide" role="group" aria-label={POS_FIELDS.comment(associatedSr, resolved)}>
      <div className="pos-avatar">{comment.authorInitials}</div>
      <div className="pos-comment__main">
        <div className="pos-comment__head">
          <span className="pos-comment__author">{comment.authorName}</span>
          <span className="pos-comment__detail">{comment.authorTitle === undefined ? comment.when : `${comment.authorTitle} · ${comment.when}`}</span>
          <span className="pos-comment__badges">
            <PosSeverityBadge severity={severity} />
            <Badge kind={resolved ? "ok" : "progress"}>{resolved ? "Resolved" : "Open"}</Badge>
          </span>
        </div>
        <PosCommentRequirement requirement={associatedSr} text={requirementText} />
        <p className="pos-comment__text">{comment.text}</p>
        <PosResolution resolution={resolution} onSave={onSaveResolution === undefined || resolved ? undefined : (text) => onSaveResolution(id, text)} />
        {onResolve !== undefined && (
          <div className="pos-comment__foot"><PosResolveButton comment={comment} onResolve={onResolve} /></div>
        )}
      </div>
    </div>
  );
}

export { PosCommentRequirement, PosResolveButton, PosReviewComment, PosSeverityBadge, SEVERITY_NAMES, type PosResolveComment, type PosSaveResolution };
