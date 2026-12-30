import { type JSX, type ReactNode } from "react";
import { TEXT_VIEW, useWorkbookView } from "../workbooks/workbookViewMemory";
import { PosReviewComment, type PosResolveComment, type PosSaveResolution } from "./posReviewComment";
import { POS_CARDS } from "./posPlaces";
import { ALL_COMMENTS, COMMENT_FILTER_VIEW, commentGroups, openComments } from "./posReviewComments";
import { PosSectionHeading } from "./posSectionHeading";
import { type CommentView } from "./posSelectors";
import { PosStatusCard, type PosStatusTone } from "./posStatusCard";
import { workflowStateDisplay } from "./posViewData";
import { usePosWorkbook } from "./posWorkbookContext";
import "./css/posReview.css";

interface PosCommentFilter {
  id: string;
  label: string;
  emptyText: string;
  shows: (comment: CommentView) => boolean;
}

interface PosReviewScreenProps {
  comments: CommentView[];
  onResolve?: PosResolveComment;
  onSaveResolution?: PosSaveResolution;
  rosterSlot?: ReactNode;
  signCardSlot?: ReactNode;
}

const COMMENT_FILTERS: PosCommentFilter[] = [
  { id: ALL_COMMENTS, label: "All", emptyText: "No comments yet.", shows: () => true },
  { id: "open", label: "Open", emptyText: "No open comments.", shows: ({ resolved }) => !resolved },
  { id: "resolved", label: "Resolved", emptyText: "No resolved comments.", shows: ({ resolved }) => resolved },
];

function commentsTitle(total: number, open: number): string {
  if (total === 0) return "No comments";
  if (open === 0) return "All comments resolved";
  return `${open} of ${total} comment${total === 1 ? "" : "s"} still open`;
}

function PosReviewScreen({ comments, onResolve, onSaveResolution, rosterSlot, signCardSlot }: PosReviewScreenProps): JSX.Element {
  const { pos: { workflowState } } = usePosWorkbook();
  const [savedFilter, setSavedFilter] = useWorkbookView<string>(COMMENT_FILTER_VIEW, ALL_COMMENTS, TEXT_VIEW);
  const { label: stateLabel, reviewLabel = stateLabel } = workflowStateDisplay(workflowState);
  const open = openComments(comments).length;
  const commentTone: PosStatusTone = open === 0 ? "ready" : "in_review";
  const tone = workflowState === "FINAL" ? "approved" : workflowState === "INTERNAL_APPROVAL" ? "submitted" : commentTone;
  const filter = COMMENT_FILTERS.find(({ id }) => id === savedFilter) ?? COMMENT_FILTERS[0];
  const groups = commentGroups(comments.filter(filter.shows));

  return (
    <>
      <PosStatusCard tone={tone} eyebrow={reviewLabel} title={commentsTitle(comments.length, open)} />

      {rosterSlot}

      <div className="poscard">
        <div className="poscard__head">
          <PosSectionHeading title={POS_CARDS.comments} />
          <div className="posrow pos-commentfilters" role="group" aria-label="Comments shown">
            {COMMENT_FILTERS.map(({ id, label, shows }) => (
              <button key={id} type="button" className={`poschip${id === filter.id ? " poschip--primary" : ""}`} aria-pressed={id === filter.id} onClick={() => setSavedFilter(id)}>
                {`${label} (${comments.filter(shows).length})`}
              </button>
            ))}
          </div>
        </div>
        {groups.length === 0 ? (
          <p className="posmuted">{filter.emptyText}</p>
        ) : (
          <div className="poscomments">
            {groups.map((group) => (
              <div key={group.section} className="poscomments__group">
                <div className="pos-eyebrow">{group.section}</div>
                {group.comments.map((comment) => (
                  <PosReviewComment key={comment.id} comment={comment} onResolve={onResolve} onSaveResolution={onSaveResolution} />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {signCardSlot !== undefined && <div className="pos-review-sign">{signCardSlot}</div>}
    </>
  );
}

export { PosReviewScreen };
