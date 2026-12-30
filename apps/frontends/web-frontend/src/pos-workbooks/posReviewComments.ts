import { POS_SR_CATALOG } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { type PlantStage, type ReviewCommentSeverity } from "interfaces-mef-types/core/pra-common";
import { type CommentView } from "./posSelectors";
import { GENERAL_SECTION, HLR_SECTION } from "./posViewData";

interface PosNewComment {
  text: string;
  severity: ReviewCommentSeverity;
  requirement?: string;
}

interface PosReviewActions {
  postComment: (comment: PosNewComment) => Promise<void>;
  resolveComment: (commentId: string, resolved: boolean) => Promise<void>;
  saveResolution: (commentId: string, resolution: string) => Promise<void>;
  submitForReview: () => Promise<void>;
  requestRevision: () => Promise<void>;
  startRevision: () => Promise<void>;
}

interface PosCommentGroup {
  section: string;
  comments: CommentView[];
}

const ALL_REQUIREMENTS = [GENERAL_SECTION, ...Object.keys(POS_SR_CATALOG)];

const COMMENT_FILTER_VIEW = "review.filter";
const ALL_COMMENTS = "all";

const STEP_REQUIREMENTS: Record<string, string[]> = {
  setup: [GENERAL_SECTION],
  states: ["POS-A3", "POS-A4", "POS-A5", "POS-A9", "POS-A10", "POS-A13", "POS-B2", "POS-C4", "POS-D3"],
  durations: ["POS-A1", "POS-B1", "POS-C1", "POS-C5"],
  uncertainty: ["POS-A12", "POS-B7", "POS-D2"],
  draft: ["POS-D1"],
  review: ALL_REQUIREMENTS,
  approval: ALL_REQUIREMENTS,
};

function requirementsOfStep(stepId: string, plantStage: PlantStage): string[] {
  return STEP_REQUIREMENTS[stepId].filter((requirement) => requirement === GENERAL_SECTION || POS_SR_CATALOG[requirement].stages.includes(plantStage));
}

function newestFirst(comments: CommentView[]): CommentView[] {
  return [...comments].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

function commentsOfStep(comments: CommentView[], stepId: string): CommentView[] {
  const requirements = STEP_REQUIREMENTS[stepId];
  return newestFirst(requirements === ALL_REQUIREMENTS ? comments : comments.filter(({ associatedSr = GENERAL_SECTION }) => requirements.includes(associatedSr)));
}

function commentGroups(comments: CommentView[]): PosCommentGroup[] {
  const sorted = newestFirst(comments);
  return [...Object.values(HLR_SECTION), GENERAL_SECTION]
    .map((section) => ({ section, comments: sorted.filter((comment) => comment.section === section) }))
    .filter((group) => group.comments.length > 0);
}

function openComments(comments: CommentView[]): CommentView[] {
  return comments.filter(({ resolved }) => !resolved);
}

export { ALL_COMMENTS, COMMENT_FILTER_VIEW, commentGroups, commentsOfStep, openComments, requirementsOfStep, type PosNewComment, type PosReviewActions };
