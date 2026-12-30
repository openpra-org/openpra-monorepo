import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { type ReviewCommentSeverity } from "interfaces-mef-types/core/pra-common";
import {
  POS_STEPS,
  GENERAL_SECTION,
  HLR_SECTION,
  PERSONA_STEPS,
  POS_SR_DESCRIPTIONS,
  type PosPersona,
  type PosStep,
  type PlantStageId,
} from "./posViewData";
import { isStateComplete, reasonsNotKept } from "./posOperatingStates";
import { isOutageTypeComplete, stateYears, withOutageTypes } from "./posOutageTypes";
import { radioactiveSources } from "./posRadioactiveSources";
import { rangedInputs, uncertainInputs } from "./posUncertainInputs";

type Stage = PlantStageId;

function stateLabel(name: string): string {
  return name.trim().length > 0 ? name : "Untitled state";
}

function stepsForPersona(persona: PosPersona): PosStep[] {
  const ids = PERSONA_STEPS[persona];
  return POS_STEPS.filter((s) => ids.includes(s.id));
}

function stepsFromMef(pos: PlantOperatingStatesAnalysis, persona: PosPersona): PosStep[] {
  const base = stepsForPersona(persona);
  const reactorTypeSet = (pos.metadata.plantIdentity?.reactorType ?? "").trim().length > 0;
  const thermalPowerSet = (pos.metadata.plantIdentity?.thermalPower ?? "").trim().length > 0;
  const sources = radioactiveSources(pos);
  const setupComplete = reactorTypeSet && sources.some((source) => source.name.trim().length > 0);
  const setupInProgress = reactorTypeSet || thermalPowerSet || sources.length > 0 || pos.linkedWorkbooks?.DA !== undefined;

  const statesStarted = pos.plantOperatingStates.length > 0;
  const statesComplete = statesStarted && pos.plantOperatingStates.every((state) => isStateComplete(pos, state));

  const shown = withOutageTypes(pos, []);
  const types = shown.outageTypes ?? [];
  const reasons = reasonsNotKept(shown);
  const years = stateYears(shown);
  const statesHaveHours = shown.plantOperatingStates.every(({ uuid }) => {
    const hours = years.get(uuid)?.hours ?? 0;
    return reasons.has(uuid) ? hours >= 0 : hours > 0;
  });
  const durationsComplete = statesStarted && types.length > 0 && statesHaveHours && types.every((type) => isOutageTypeComplete(shown, type));

  const inputs = uncertainInputs(shown).length;
  const uncertaintyComplete = inputs > 0 && rangedInputs(shown).length === inputs;

  const draftComplete = pos.workflowState !== "DRAFT" && pos.workflowState !== "REVISION_REQUIRED";
  const reviewComplete = pos.workflowState === "INTERNAL_APPROVAL" || pos.workflowState === "FINAL";

  function status(complete: boolean, inProgress: boolean): "complete" | "in-progress" | "idle" {
    if (complete) return "complete";
    if (inProgress) return "in-progress";
    return "idle";
  }

  return base.map((s) => {
    switch (s.id) {
      case "setup": return { ...s, status: status(setupComplete, setupInProgress) };
      case "states": return { ...s, status: status(statesComplete, statesStarted) };
      case "durations": return { ...s, status: status(durationsComplete, types.length > 0) };
      case "uncertainty": return { ...s, status: status(uncertaintyComplete, inputs > 0) };
      case "draft": return { ...s, status: status(draftComplete, false) };
      case "review": return { ...s, status: status(reviewComplete, pos.workflowState === "INTERNAL_TECHNICAL_REVIEW") };
      case "approval": return { ...s, status: status(pos.workflowState === "FINAL", pos.workflowState === "INTERNAL_APPROVAL") };
      default: return { ...s, status: "idle" as const };
    }
  });
}

function initialsOf(name: string): string {
  const cleaned = name.startsWith("Dr. ") ? name.slice(4) : name;
  const parts = cleaned.split(" ").filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

interface CommentView {
  id: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  authorTitle?: string;
  when: string;
  createdAt: string;
  associatedSr?: string;
  requirementText?: string;
  section: string;
  text: string;
  severity: ReviewCommentSeverity;
  resolved: boolean;
  resolution?: string;
}

const MS_PER_HOUR = 1000 * 60 * 60;
const MS_PER_DAY = MS_PER_HOUR * 24;

function relativeFrom(iso: string, now: Date): string {
  const diff = now.getTime() - new Date(iso).getTime();
  if (diff < MS_PER_HOUR) {
    const m = Math.max(1, Math.round(diff / (1000 * 60)));
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  if (diff < MS_PER_DAY) {
    const h = Math.round(diff / MS_PER_HOUR);
    return `${h} hour${h === 1 ? "" : "s"} ago`;
  }
  if (diff < MS_PER_DAY * 2) return "yesterday";
  const d = Math.round(diff / MS_PER_DAY);
  return `${d} days ago`;
}

function requirementSection(requirement: string | undefined): string {
  if (requirement === undefined) return GENERAL_SECTION;
  return HLR_SECTION[requirement.charAt("POS-".length)] ?? GENERAL_SECTION;
}

function commentsView(pos: PlantOperatingStatesAnalysis, now: Date = new Date()): CommentView[] {
  const reviewers = pos.metadata.reviewers;
  return pos.internalReviewComments.comments.map((c) => {
    const author = reviewers.find((r) => r.id === c.authorId);
    return {
      id: c.uuid,
      authorId: c.authorId,
      authorName: author?.name ?? c.authorId,
      authorInitials: initialsOf(author?.name ?? c.authorId),
      authorTitle: author?.title,
      when: relativeFrom(c.createdAt, now),
      createdAt: c.createdAt,
      associatedSr: c.associatedSr,
      requirementText: c.associatedSr === undefined ? undefined : POS_SR_DESCRIPTIONS[c.associatedSr],
      section: requirementSection(c.associatedSr),
      text: c.text,
      severity: c.severity ?? "OBSERVATION",
      resolved: c.resolved,
      resolution: c.resolution,
    };
  });
}

export {
  type Stage,
  type CommentView,
  stateLabel,
  stepsForPersona,
  stepsFromMef,
  commentsView,
};
