import type { PlantStage, ReviewComment, WorkflowState } from "interfaces-mef-types/core/pra-common";
import { POS_SR_CATALOG, type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { POS_ANALYSIS } from "../../../../../backends/web-backend/src/example-workbooks/seeds/pos-seed";
import { posConformance } from "../posConformance";
import { commentGroups, commentsOfStep, openComments, requirementsOfStep } from "../posReviewComments";
import { commentsView, stepsFromMef } from "../posSelectors";
import { GENERAL_SECTION, HLR_SECTION } from "../posViewData";

const COMMENTS = commentsView(POS_ANALYSIS, new Date("2026-06-01T00:00:00Z"));

const PLANT_STAGES: PlantStage[] = ["OPERATIONAL", "PRE_OPERATIONAL"];

function hazardComment(uuid: string, resolved: boolean): ReviewComment {
  return { uuid, authorRole: "INTERNAL_REVIEWER", authorId: "rev-1", createdAt: "2026-05-29T10:00:00Z", associatedSr: "POS-A10", text: "Confirm the internal flood.", resolved, severity: "MAJOR" };
}

function hazardRequirement(includesNonInternalHazardGroups: boolean, ...comments: ReviewComment[]): string {
  const openCount = comments.filter(({ resolved }) => !resolved).length;
  const pos: PlantOperatingStatesAnalysis = { ...POS_ANALYSIS, includesNonInternalHazardGroups, internalReviewComments: { comments, openCount, resolvedCount: comments.length - openCount } };
  const requirement = posConformance(pos).requirements.find(({ code }) => code === "POS-A10");
  return `${requirement?.isMet ? "Met" : "Not met"}: ${requirement?.evidence}`;
}

function reviewStatus(workflowState: WorkflowState): string | undefined {
  return stepsFromMef({ ...POS_ANALYSIS, workflowState }, "preparer").find(({ id }) => id === "review")?.status;
}

describe("POS review comments", () => {
  it("groups the comments in the order of the requirements, the newest first", () => {
    expect(commentGroups(COMMENTS).map(({ section, comments }) => [section, comments.map(({ id }) => id)])).toEqual([
      [HLR_SECTION.A, ["irc-1"]],
      [HLR_SECTION.C, ["irc-5", "irc-4"]],
      [GENERAL_SECTION, ["irc-9", "irc-6"]],
    ]);
    expect(openComments(COMMENTS)).toHaveLength(3);
  });

  it("puts a comment with an unknown code in its group and shows no text for it", () => {
    const old: ReviewComment = { ...hazardComment("old", false), associatedSr: "POS-A2" };
    const [comment] = commentsView({ ...POS_ANALYSIS, internalReviewComments: { comments: [old], openCount: 1, resolvedCount: 0 } });
    expect(comment.section).toBe(HLR_SECTION.A);
    expect(comment.requirementText).toBeUndefined();
  });

  it("shows on a step only its own comments", () => {
    expect(commentsOfStep(COMMENTS, "setup").map(({ id }) => id)).toEqual(["irc-9", "irc-6"]);
    expect(commentsOfStep(COMMENTS, "states").map(({ id }) => id)).toEqual(["irc-4", "irc-1"]);
    expect(commentsOfStep(COMMENTS, "durations").map(({ id }) => id)).toEqual(["irc-5"]);
    expect(commentsOfStep(COMMENTS, "uncertainty")).toEqual([]);
  });

  it.each(PLANT_STAGES)("gives each requirement of the %s stage to one step", (plantStage) => {
    const required = Object.keys(POS_SR_CATALOG).filter((code) => POS_SR_CATALOG[code].stages.includes(plantStage)).sort();
    expect(["states", "durations", "uncertainty", "draft"].flatMap((stepId) => requirementsOfStep(stepId, plantStage)).sort()).toEqual(required);
    expect(requirementsOfStep("setup", plantStage)).toEqual([GENERAL_SECTION]);
    expect([...requirementsOfStep("review", plantStage)].sort()).toEqual([GENERAL_SECTION, ...required].sort());
  });

  it("meets POS-A10 after the review of the other hazards", () => {
    expect(hazardRequirement(true)).toBe("Not met: A reviewer must comment on the other hazards.");
    expect(hazardRequirement(true, hazardComment("one", true), hazardComment("two", false))).toBe("Not met: Resolve the comment on the other hazards.");
    expect(hazardRequirement(true, hazardComment("one", false), hazardComment("two", false))).toBe("Not met: Resolve 2 comments on the other hazards.");
    expect(hazardRequirement(true, hazardComment("one", true))).toBe("Met: 1 resolved comment on the other hazards.");
    expect(hazardRequirement(false, hazardComment("one", false))).toBe("Met: Internal events only.");
  });

  it("completes the review step when the workbook goes to the approver", () => {
    const states: WorkflowState[] = ["DRAFT", "INTERNAL_TECHNICAL_REVIEW", "INTERNAL_APPROVAL", "REVISION_REQUIRED", "FINAL"];
    expect(states.map((state) => reviewStatus(state))).toEqual(["idle", "in-progress", "complete", "idle", "complete"]);
  });
});
