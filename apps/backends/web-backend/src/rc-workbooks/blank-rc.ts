import { randomUUID } from "crypto";
import { type RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { TechnicalElementTypes } from "interfaces-mef-types/technical-element";

export function createBlankRc(name: string, owner: string): RadiologicalConsequenceAnalysis {
  const now = new Date().toISOString();
  return {
    uuid: randomUUID(),
    name,
    type: TechnicalElementTypes.CONSEQUENCE_ANALYSIS,
    version: "1",
    created: now,
    modified: now,
    owner,
    workflowState: "DRAFT",
    workflowHistory: [{ state: "DRAFT", enteredAt: now, actor: owner }],
    capabilityCategory: "CC-II",
    plantStage: "PRE_OPERATIONAL",
    metadata: {
      versionInfo: { version: "1", lastUpdated: now, schemaVersion: "0.0.1" },
      analysisDate: now,
      analysts: [owner],
      reviewers: [],
      scope: "",
      limitations: [],
      lastModifiedDate: now,
      lastModifiedBy: owner,
    },
    conformanceMatrix: [],
    internalReviewComments: { comments: [], openCount: 0, resolvedCount: 0 },
    activePeerReviewIds: [],
    activeAuditIds: [],
    praScope: "",
    scope: {
      metrics: [],
      protectiveActionsModellingDegree: "",
      meteorologyModellingDegree: "",
      atmosphericDispersionModellingDegree: "",
      implementsSrs: [],
    },
    releaseCategoryToConsequence: {
      releaseCategoryInputs: [],
      releaseCategoryAndSourceTermReviewed: false,
      implementsSrs: [],
    },
    protectiveActionParameters: {
      modelUncertainty: { sources: [], assumptions: [], alternatives: [] },
      implementsSrs: [],
    },
    meteorologicalData: {
      modelUncertainty: { sources: [], assumptions: [], alternatives: [] },
      implementsSrs: [],
    },
    atmosphericTransportAndDispersion: {
      modelUncertainty: { sources: [], assumptions: [], alternatives: [] },
      implementsSrs: [],
    },
    consequenceQuantification: {
      consequenceCodesUsed: [],
      modelAndCodeLimitations: [],
      eventSequenceConsequences: [],
      implementsSrs: [],
    },
    modelUncertainty: {
      uuid: randomUUID(),
      name: "RC model uncertainty documentation",
      uncertaintySources: [],
      relatedAssumptions: [],
      reasonableAlternatives: [],
    },
    documentation: {
      processDescription: "",
      inputsDescription: "",
      appliedMethods: "",
      resultsSummary: "",
      rcreProcess: "",
      rcpaProcess: "",
      rcpaModelUncertaintySources: "",
      rcmeProcess: "",
      rcmeModelUncertaintySources: "",
      rcadProcess: "",
      rcadModelUncertaintySources: "",
      rcqProcess: "",
      rcqModelUncertaintySources: "",
      rcqLimitations: "",
      praTaskInterfaces: "",
      implementsSrs: [],
    },
  };
}
