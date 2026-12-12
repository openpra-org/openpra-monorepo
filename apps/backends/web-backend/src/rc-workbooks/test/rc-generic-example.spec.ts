import request from "supertest";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { RadiologicalConsequenceAnalysisSchema } from "interfaces-mef-types/zod/rc/radiological-consequence-analysis";
import { caseChecks, currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { rcListedCategoryIds, rcSavedForm, rcSourceFingerprint, rcWithLinkedData } from "interfaces-shared-types/rc-workbooks/linked-data";
import { rcSourceTermFromMs } from "interfaces-shared-types/rc-workbooks/ms-source-term";
import { rcQuantificationChecks, rcScopeChecks, rcSubElementChecks, type RcStepLinks } from "interfaces-shared-types/rc-workbooks/step-checks";
import { createWorkbookPatch } from "interfaces-shared-types/workbooks";
import { ExampleWorkbooksService } from "../../example-workbooks/example-workbooks.service";
import { RC_ANALYSIS_HTGR, RC_LINKED_HTGR } from "../../example-workbooks/seeds/rc-seed-htgr";
import { MS_ANALYSIS_HTGR } from "../../example-workbooks/seeds/ms-seed-htgr";
import { ES_ANALYSIS_HTGR } from "../../example-workbooks/seeds/es-seed-htgr";
import { createSourceTermTestApp } from "./source-term-test-app";

const esLinks = (): RcStepLinks => ({ es: { workbookId: "example-es-htgr", categoryIds: rcListedCategoryIds(ES_ANALYSIS_HTGR) } });
const shown = (saved: RadiologicalConsequenceAnalysis = RC_ANALYSIS_HTGR): RadiologicalConsequenceAnalysis => structuredClone(rcWithLinkedData(saved, RC_LINKED_HTGR));

describe("Generic HTGR consequence example", () => {
  let t: Awaited<ReturnType<typeof createSourceTermTestApp>>;
  const root = "/rc-workbooks/rc-test", http = () => t.app.getHttpServer();
  beforeAll(async () => { t = await createSourceTermTestApp(); }, 60000);
  afterAll(async () => { await t.close(); });
  beforeEach(async () => {
    await t.reset();
    const examples = t.app.get(ExampleWorkbooksService);
    jest.spyOn(examples, "getRcBundle").mockResolvedValue({ rc: { slug: "rc-generic-2", kind: "RC", mef: RC_ANALYSIS_HTGR, updatedAt: "2026-06-16T12:00:00Z" } } as Awaited<ReturnType<ExampleWorkbooksService["getRcBundle"]>>);
    jest.spyOn(examples, "getMsExamples").mockReturnValue([{ id: "htgr", label: "Generic HTGR" }]);
    jest.spyOn(examples, "getMsBundle").mockResolvedValue({ ms: { slug: "ms-generic-2", kind: "MS", mef: MS_ANALYSIS_HTGR, updatedAt: "2026-06-16T12:00:00Z" } } as Awaited<ReturnType<ExampleWorkbooksService["getMsBundle"]>>);
  });
  afterEach(() => { jest.restoreAllMocks(); });

  it("saves links and no copy of the source terms, the family map, the bounding members or the RI feedback", () => {
    expect(RadiologicalConsequenceAnalysisSchema.safeParse(RC_ANALYSIS_HTGR).success).toBe(true);
    expect(RC_ANALYSIS_HTGR.linkedWorkbooks).toEqual({ ES: "example-es-htgr", MS: "example-ms-htgr", RI: "example-ri-htgr" });
    const saved = RC_ANALYSIS_HTGR.releaseCategoryToConsequence;
    expect(saved.releaseCategoryInputs.map((c) => [c.releaseCategory, c.sourceTerm, c.sourceTermDefinitionRef, c.boundingMember, c.eventSequenceFamilyReferences])).toEqual([
      ["RC-1", undefined, undefined, undefined, undefined], ["RC-2", undefined, undefined, undefined, undefined], ["RC-3", undefined, undefined, undefined, undefined],
    ]);
    expect(saved.releaseCategoryInputs.map((c) => c.linkedSourceTerm)).toEqual([
      { sourceTermId: "ST-3", inventoryIds: ["SRC-H1", "SRC-H2"] }, undefined, { sourceTermId: "ST-1", inventoryIds: ["SRC-H1", "SRC-H2"] },
    ]);
    expect(saved.releaseCategoryInputs[0].releaseCharacteristics.radionuclideGroupFractions).toBeUndefined();
    expect(RC_ANALYSIS_HTGR.riskIntegrationFeedback?.metricFeedback).toBeUndefined();
    expect(RC_ANALYSIS_HTGR.riskIntegrationFeedback?.generalFeedback).toBeUndefined();
    expect(RC_ANALYSIS_HTGR.riskIntegrationFeedback?.releaseCategoryFeedback).toHaveLength(2);
    expect(rcSavedForm(rcWithLinkedData(RC_ANALYSIS_HTGR, RC_LINKED_HTGR), RC_LINKED_HTGR)).toEqual(RC_ANALYSIS_HTGR);
  });

  it("shows each category from the linked MS source term with its families, bounding member and structured inputs", () => {
    const view = shown();
    const categories = view.releaseCategoryToConsequence.releaseCategoryInputs;
    expect(categories.map((c) => [c.releaseCategory, c.sourceTerm?.msSource?.sourceTermId, c.boundingMember?.sequenceId, (c.eventSequenceFamilyReferences ?? []).map((f) => f.entityId).join(",")])).toEqual([
      ["RC-1", "ST-3", "EHP-4", "ESF-EARLY,ESF-ATWS"], ["RC-2", "ST-2", "EHP-3", "ESF-LATE"], ["RC-3", "ST-1", "EHP-P02-3", "ESF-LEAK"],
    ]);
    const definition = MS_ANALYSIS_HTGR.sourceTermDefinitions.find((entry) => entry.uuid === "ST-3")!;
    const converted = rcSourceTermFromMs(definition, MS_ANALYSIS_HTGR.sourceInventories.filter((entry) => ["SRC-H1", "SRC-H2"].includes(entry.uuid))).values!;
    expect(categories[0].sourceTerm!.values).toEqual(converted);
    expect(categories[0].sourceTerm!.revision).toBe(rcSourceFingerprint(converted));
    expect(categories[0].sourceTermDefinitionRef).toBe("ST-3");
    expect(categories[0].releaseCharacteristics.radionuclideGroupFractions?.find((row) => row.group === "H-3")?.fraction).toBeCloseTo(0.15, 12);
    expect(view.riskIntegrationFeedback?.metricFeedback?.length).toBeGreaterThan(0);
    const geometry = RC_ANALYSIS_HTGR.protectiveActionParameters.siteAndReceptors?.geometry;
    expect(geometry?.kind === "cells" && [geometry.radiiKm, geometry.sectors]).toEqual([[0.425, 2.034344, 6, 16.51844, 80], 16]);
    const people = geometry?.kind === "cells" ? (geometry.populationByCell ?? []).reduce((sum, count) => sum + count, 0) : 0;
    expect(Math.abs(people - 100 * Math.PI * (80 ** 2 - 0.425 ** 2))).toBeLessThan(40);
    const velocities = RC_ANALYSIS_HTGR.atmosphericTransportAndDispersion.transportInputs!.categories[0].settings!.groupVelocities;
    expect(velocities.filter((group) => group.velocity === 0).map((group) => group.name)).toEqual(["Xe-133", "Kr-85", "H-3"]);
    expect(velocities.filter((group) => group.velocity !== 0).every((group) => group.velocity === 0.003 && group.basis === "analyst")).toBe(true);
    expect(RC_ANALYSIS_HTGR.dosimetry.doseInputs!.libraries.map((library) => library.kind)).toEqual(["inhalation", "cloudshine", "groundshine"]);
    expect(RC_ANALYSIS_HTGR.healthEffects.earlyHealthEffects).toHaveLength(3);
    expect(RC_ANALYSIS_HTGR.healthEffects.latentHealthEffects).toHaveLength(8);
  });

  it("records one illustrative result per category and metric and copies it to every family", () => {
    const records = RC_ANALYSIS_HTGR.consequenceQuantification.caseRecords!;
    expect(records.snapshots.map((snapshot) => [snapshot.label, snapshot.categoryId])).toEqual([["Case 01", "RC-1"], ["Case 02", "RC-2"], ["Case 03", "RC-3"]]);
    expect(records.results).toHaveLength(12);
    const dose = records.results.find((result) => result.categoryId === "RC-1" && result.metricId === "RCM-01")!;
    expect(dose.statistics).toEqual({ mean: 0.0125, percentiles: [{ percentile: 5, value: 0.003333 }, { percentile: 50, value: 0.01 }, { percentile: 95, value: 0.03 }], exceedances: [{ threshold: 0.001, probability: 0.9997 }] });
    const families = RC_ANALYSIS_HTGR.consequenceQuantification.eventSequenceConsequences;
    expect(families.map((row) => [row.eventSequenceFamily, row.releaseCategoryReference, row.origin, row.riskSignificance])).toEqual([
      ["ESF-EARLY", "RC-1", "CATEGORY_RESULT", "HIGH"], ["ESF-ATWS", "RC-1", "CATEGORY_RESULT", "HIGH"], ["ESF-LATE", "RC-2", "CATEGORY_RESULT", "MEDIUM"], ["ESF-LEAK", "RC-3", "CATEGORY_RESULT", "LOW"],
    ]);
    expect(families[1].consequenceResults).toEqual(families[0].consequenceResults);
    const checks = rcSubElementChecks(shown(), esLinks());
    expect(checks.RCQ).toEqual([]);
    expect(checks.RCHE).toEqual([]);
    expect(checks.RCRE).toEqual([]);
    expect(checks.RCAD).toEqual([]);
    expect(checks.RCDO).toEqual([]);
  });

  it("leaves the family map and the bounding members to ES and MS and checks the RI measures against the linked workbook", () => {
    expect(rcScopeChecks(shown(), esLinks())).toEqual([]);
    const moved = shown(), categories = moved.releaseCategoryToConsequence.releaseCategoryInputs;
    categories[1].eventSequenceFamilyReferences = [categories[0].eventSequenceFamilyReferences![1]];
    categories[0].boundingMember = { sequenceId: "EHP-3", basis: "" };
    const items = rcScopeChecks(moved, { ...esLinks(), riMeasures: ["Individual dose at boundary", "Land contamination area"] });
    expect(items).toEqual(["No metric supplies the RI measure \"Land contamination area\"."]);
  });

  it("flags a typed source term that has no reason and an unavailable link", () => {
    const items = rcScopeChecks(shown(), { ...esLinks(), typedSources: ["RC-3"], unavailable: ["RI"] });
    expect(items).toEqual([
      "The linked RI workbook is unavailable. Fix the link in Step 01.",
      "RC-3: give the reason for the source term typed over the MS source term.",
    ]);
  });

  it("flags stale results and hand-typed family values without a reason", () => {
    const changed = shown();
    changed.releaseCategoryToConsequence.releaseCategoryInputs[0].sourceTerm!.revision = 2;
    changed.consequenceQuantification.eventSequenceConsequences[1] = { ...changed.consequenceQuantification.eventSequenceConsequences[1], origin: "OVERRIDE", overrideReason: " " };
    const items = rcQuantificationChecks(changed);
    expect(items.filter((item) => item.includes("changed after"))).toHaveLength(4);
    expect(items).toContain("ESF-ATWS: give the reason for the hand-typed values.");
  });

  it("loads with workbook-local libraries, snapshots and readable outputs", async () => {
    const mef: RadiologicalConsequenceAnalysis = (await request(http()).post(`${root}/load-example`).send({ example: "htgr" }).expect(200)).body.mef;
    const records = mef.consequenceQuantification.caseRecords!;
    expect(records.snapshots.map((snapshot) => snapshot.label)).toEqual(["Case 01", "Case 02", "Case 03"]);
    expect(records.results).toHaveLength(12);
    expect(t.storage.size).toBe(11);
    expect(records.results.every((result) => records.snapshots.some((snapshot) => snapshot.id === result.snapshotId && snapshot.categoryId === result.categoryId))).toBe(true);
    const output = (await request(http()).get(`${root}/case-records/results/${records.results[0].id}/output`).expect(200)).body.text;
    expect(output).toContain("No consequence code produced them.");
    expect(mef.releaseCategoryToConsequence.releaseCategoryInputs.every((category) => category.sourceTerm === undefined)).toBe(true);
    const view = shown(mef);
    const sources = new Map(view.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => [category.releaseCategory, category.sourceTerm!.revision]));
    expect(mef.atmosphericTransportAndDispersion.transportInputs!.categories.every((category) => category.savedForSourceRevision === sources.get(category.categoryId))).toBe(true);
    expect(caseChecks(currentRcCase(view, "RC-1")).find((check) => check.key === "transport")!.items.join(" ")).not.toContain("current source");
    expect(mef.consequenceQuantification.eventSequenceConsequences).toHaveLength(4);
    expect(rcQuantificationChecks(view)).toEqual([]);
    const review = (await request(http()).get(`${root}/case-records/review`).query({ categoryId: "RC-1", versions: records.snapshots[0].versions }).expect(200)).body;
    expect(review.checks.find((check: { key: string }) => check.key === "source").items).toEqual([]);
  });

  it("reads the family assignment from ES only and drops an old typed assignment at the next save", async () => {
    const mef: RadiologicalConsequenceAnalysis = (await request(http()).post(`${root}/load-example`).send({ example: "htgr" }).expect(200)).body.mef;
    const view = shown(mef);
    const [first, second] = view.releaseCategoryToConsequence.releaseCategoryInputs;
    const atws = (first.eventSequenceFamilyReferences ?? []).filter((reference) => reference.entityId === "ESF-ATWS");
    first.eventSequenceFamilyReferences = (first.eventSequenceFamilyReferences ?? []).filter((reference) => reference.entityId !== "ESF-ATWS");
    second.eventSequenceFamilyReferences = [...(second.eventSequenceFamilyReferences ?? []), ...atws];
    const stored = rcSavedForm(view, RC_LINKED_HTGR);
    expect(stored.releaseCategoryToConsequence.releaseCategoryInputs.every((category) => category.eventSequenceFamilyReferences === undefined)).toBe(true);
    expect(shown(stored).releaseCategoryToConsequence.releaseCategoryInputs.map((category) => (category.eventSequenceFamilyReferences ?? []).map((reference) => reference.entityId))).toEqual([["ESF-EARLY", "ESF-ATWS"], ["ESF-LATE"], ["ESF-LEAK"]]);

    await t.workbooks.updateOne({ workbookId: "rc-test" }, { $set: { "mef.releaseCategoryToConsequence.familyMapOverrides": [{ familyId: "ESF-ATWS", releaseCategory: "RC-2" }] } }).exec();
    const old: RadiologicalConsequenceAnalysis = (await request(http()).get(root).expect(200)).body.mef;
    expect(Object.keys(old.releaseCategoryToConsequence)).toContain("familyMapOverrides");
    const reviewed: RadiologicalConsequenceAnalysis = { ...old, releaseCategoryToConsequence: { ...old.releaseCategoryToConsequence, reviewBasis: "Checked against the linked ES workbook." } };
    const next: RadiologicalConsequenceAnalysis = (await request(http()).patch(root).send({ operations: createWorkbookPatch(old, reviewed) }).expect(200)).body.mef;
    expect(next.releaseCategoryToConsequence.reviewBasis).toBe("Checked against the linked ES workbook.");
    expect(Object.keys(next.releaseCategoryToConsequence)).not.toContain("familyMapOverrides");
  });
});
