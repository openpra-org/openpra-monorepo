import { type EventSequenceAnalysis, DependencyType } from "interfaces-mef-types/es/event-sequence-analysis";
import { EndState } from "interfaces-mef-types/core/events";
import { ImportanceLevel } from "interfaces-mef-types/core/shared-patterns";
import { ccScore, filterConformance, commentsView, stepsFromMef, eventTreesView, dependenciesView, esWithLinkedScope, esWithoutLinkedScope, scopeRowsView, scopeSummaryOf, withScopeState } from "../esSelectors";
import { type EsIeLinkStatus, type EsPosLinkStatus } from "../esWorkbookApi";

function baseEs(overrides: Partial<EventSequenceAnalysis> = {}): EventSequenceAnalysis {
  const now = "2026-04-22T12:00:00.000Z";
  return {
    uuid: "es-1",
    name: "ES",
    type: "event-sequence-analysis" as EventSequenceAnalysis["type"],
    version: "1",
    created: now,
    modified: now,
    owner: "alice",
    workflowState: "DRAFT",
    workflowHistory: [],
    capabilityCategory: "CC-II",
    plantStage: "PRE_OPERATIONAL",
    metadata: {
      versionInfo: { version: "1", lastUpdated: now, schemaVersion: "0.0.1" },
      analysisDate: now, analysts: ["alice"], reviewers: [], scope: "", limitations: [],
      lastModifiedDate: now, lastModifiedBy: "alice",
    },
    conformanceMatrix: [],
    internalReviewComments: { comments: [], openCount: 0, resolvedCount: 0 },
    activePeerReviewIds: [],
    activeAuditIds: [],
    praScope: "",
    scopeDefinition: { plantOperatingStateIds: [], initiatingEventIds: [], radioactiveMaterialSources: [], radionuclideBarriers: [] },
    keySafetyFunctions: [],
    eventSequences: [],
    eventSequenceFamilies: [],
    screeningRecords: [],
    plantResponseAnalysisAccuracy: {
      scope: "PRE_OPERATIONAL", accuracy: ImportanceLevel.LOW, basis: "", detailConsistentWithPlant: false,
      sufficientForRiskSignificantContributors: false, sufficiencyJustification: "", highConfidenceAreas: [],
      lowerConfidenceAreas: [], improvementPlans: [], implementsSrs: [],
    },
    modelUncertainty: { uuid: "mu", name: "mu", uncertaintySources: [], relatedAssumptions: [], reasonableAlternatives: [] },
    documentation: {
      processDescription: "", posInitiatorSequenceLinkage: "", successCriteriaBases: "", keySafetyFunctionsIdentification: "",
      sequenceDelineation: "", dependencyTreatment: "", endStateAndReleaseCategoryDefinitions: "", operatorActionsRepresentation: "",
      deterministicAnalysesUsed: "", plantResponseAnalysisBasis: "", intermediateEndStatesAndTransfers: "", screeningProcessAndBasis: "",
      modelUncertaintySources: "", asBuiltLimitations: "", praTaskInterfaces: "", implementsSrs: [],
    },
    ...overrides,
  };
}

describe("esSelectors", () => {
  it("derives conformance items from the ES SR catalog filtered by stage", () => {
    const items = filterConformance(baseEs(), "cc-ii", "pre_operational");
    expect(items.length).toBe(39);
    expect(items.every((it) => it.requiredAt.includes("cc-ii"))).toBe(true);
  });

  it("marks an SR met when the conformance matrix says MET", () => {
    const es = baseEs({
      conformanceMatrix: [
        { sr: "ES-A1", hlr: "A", capabilityCategory: "CC-II", applicableToStage: ["PRE_OPERATIONAL"], status: "MET", satisfiedByElementPaths: [], evidence: "" },
      ],
    });
    const items = filterConformance(es, "cc-ii", "pre_operational");
    expect(items.find((it) => it.id === "ES-A1")?.status).toBe("ok");
  });

  it("scores zero percent when nothing is met", () => {
    const score = ccScore(baseEs(), "cc-ii", "pre_operational");
    expect(score.met).toBe(0);
    expect(score.percent).toBe(0);
    expect(score.applicable).toBeGreaterThan(0);
  });

  it("maps review comments to views with author initials", () => {
    const es = baseEs({
      metadata: { ...baseEs().metadata, reviewers: [{ id: "r1", name: "Dr. Jane Roe", role: "INTERNAL_REVIEWER" }] },
      internalReviewComments: {
        comments: [{ uuid: "c1", authorRole: "INTERNAL_REVIEWER", authorId: "r1", createdAt: "2026-04-22T11:00:00.000Z", text: "Check this", resolved: false, severity: "MAJOR" }],
        openCount: 1, resolvedCount: 0,
      },
    });
    const views = commentsView(es, new Date("2026-04-22T12:00:00.000Z"));
    expect(views).toHaveLength(1);
    expect(views[0].authorName).toBe("Dr. Jane Roe");
    expect(views[0].authorInitials).toBe("JR");
  });

  it("marks the sequences step complete once event sequences exist", () => {
    const es = baseEs({
      eventSequences: [{ uuid: "S1", name: "S1", initiatingEventId: "IEG-1", plantOperatingStateId: "POS-01", endState: EndState.SUCCESSFUL_MITIGATION, implementsSrs: [] }],
    });
    const steps = stepsFromMef(es, "preparer");
    expect(steps.find((s) => s.id === "sequences")?.status).toBe("complete");
    expect(steps.find((s) => s.id === "handoff")?.status).toBe("idle");
  });

  it("builds a renderable event tree from the MEF branch graph", () => {
    const es = baseEs({
      eventSequences: [
        { uuid: "S1", name: "S1", initiatingEventId: "IEG-1", plantOperatingStateId: "POS-01", endState: EndState.SUCCESSFUL_MITIGATION, implementsSrs: [] },
        { uuid: "S2", name: "S2", initiatingEventId: "IEG-1", plantOperatingStateId: "POS-01", endState: EndState.RADIONUCLIDE_RELEASE, releaseCategoryId: "RC-1", implementsSrs: [] },
      ],
      eventTrees: [{
        uuid: "ET-1", name: "Tree 1", initiatingEventId: "IEG-1",
        functionalEvents: { RT: { uuid: "RT", name: "Reactor trip", label: "RT", order: 0 } },
        branches: { b0: { uuid: "b0", name: "RT", functionalEventId: "RT", paths: [{ state: "SUCCESS", target: "S1", targetType: "SEQUENCE" }, { state: "FAILURE", target: "S2", targetType: "SEQUENCE" }] } },
        sequences: { S1: { uuid: "S1", name: "S1", endState: EndState.SUCCESSFUL_MITIGATION, eventSequenceId: "S1" }, S2: { uuid: "S2", name: "S2", endState: EndState.RADIONUCLIDE_RELEASE, eventSequenceId: "S2" } },
        initialState: { branchId: "b0" },
        implementsSrs: [],
      }],
    });
    const trees = eventTreesView(es);
    expect(trees).toHaveLength(1);
    expect(trees[0].functionalEvents).toHaveLength(1);
    expect(trees[0].sequences).toHaveLength(2);
    expect("fe" in trees[0].node).toBe(true);
  });

  it("flattens dependency models into a dependency view", () => {
    const es = baseEs({
      dependencyModels: {
        functionalDependencies: [{
          uuid: "DM-1", name: "deps", description: "", involvedSystems: [],
          dependencies: [{ uuid: "DEP-1", dependentElement: "A", dependedUponElement: "B", dependencyType: DependencyType.FUNCTIONAL, description: "", implementsSrs: [] }],
          implementsSrs: [],
        }],
      },
    });
    const deps = dependenciesView(es);
    expect(deps).toHaveLength(1);
    expect(deps[0].from).toBe("A");
    expect(deps[0].to).toBe("B");
  });
});

describe("esSelectors scope", () => {
  const posLink: EsPosLinkStatus = {
    linkedPosWorkbookId: "pos-1",
    linkedName: "POS Workbook 1",
    states: [
      { id: "POS-01", name: "Full power", operatingMode: "POWER", meanDurationHours: 7000, meanEntryFrequency: 1 },
      { id: "POS-02", name: "Shutdown", operatingMode: "SHUTDOWN", meanDurationHours: 500, meanEntryFrequency: 1 },
    ],
    sources: [
      { id: "POS-01-SRC-1", name: "In-core fuel", location: "IN_CORE", barriers: ["Coating"] },
      { id: "POS-02-SRC-1", name: "In-core fuel", location: "IN_CORE", barriers: ["Coating"] },
    ],
    barriers: ["Coating", "Primary boundary", "Building"],
  };
  const ieLink: EsIeLinkStatus = { linkedIeWorkbookId: "ie-1", linkedName: "IE Workbook 1", groups: [{ id: "IEG-01", name: "Loss of cooling" }] };

  it("reads the linked lists live and saves none of them", () => {
    const view = esWithLinkedScope(baseEs(), posLink, ieLink);
    expect(view.scopeDefinition.plantOperatingStateIds).toEqual(["POS-01", "POS-02"]);
    expect(view.scopeDefinition.initiatingEventIds).toEqual(["IEG-01"]);
    expect(view.scopeDefinition.radioactiveMaterialSources).toEqual(["In-core fuel"]);
    expect(view.scopeDefinition.radionuclideBarriers).toEqual(["Coating", "Primary boundary", "Building"]);
    expect(scopeSummaryOf(scopeRowsView(view, "BARRIER", posLink, ieLink))).toEqual({ included: "All 3", notIncluded: "None" });
    const saved = esWithoutLinkedScope(view, posLink, ieLink);
    expect(saved.scopeDefinition).toEqual(baseEs().scopeDefinition);
  });

  it("keeps an exclusion and its reason when a linked item is excluded", () => {
    const view = esWithLinkedScope(baseEs(), posLink, ieLink);
    const row = scopeRowsView(view, "OPERATING_STATE", posLink, ieLink).find((entry) => entry.key === "POS-02");
    if (row === undefined) throw new Error("POS-02 row missing");
    const saved = esWithoutLinkedScope(withScopeState(view, "OPERATING_STATE", row, "excluded"), posLink, ieLink);
    expect(saved.scopeDefinition.plantOperatingStateIds).toEqual([]);
    expect(saved.scopeDefinition.scopeExclusions).toEqual([{ aspect: "OPERATING_STATE", item: "POS-02", reason: "" }]);
    const next = esWithLinkedScope(saved, posLink, ieLink);
    expect(next.scopeDefinition.plantOperatingStateIds).toEqual(["POS-01"]);
    expect(scopeSummaryOf(scopeRowsView(next, "OPERATING_STATE", posLink, ieLink))).toEqual({ included: "Full power", notIncluded: "1" });
  });

  it("shows the recorded items when the source workbook is not linked", () => {
    const unlinked: EsPosLinkStatus = { linkedPosWorkbookId: null, linkedName: null, states: [], sources: [], barriers: [] };
    const es = baseEs({ scopeDefinition: { plantOperatingStateIds: ["POS-01"], initiatingEventIds: [], radioactiveMaterialSources: [], radionuclideBarriers: [] } });
    expect(scopeSummaryOf(scopeRowsView(es, "OPERATING_STATE", unlinked))).toEqual({ included: "POS-01", notIncluded: "None" });
    expect(scopeSummaryOf(scopeRowsView(es, "SOURCE", unlinked))).toEqual({ included: "None recorded", notIncluded: "None" });
    expect(esWithoutLinkedScope(es, unlinked).scopeDefinition).toEqual(es.scopeDefinition);
  });
});
