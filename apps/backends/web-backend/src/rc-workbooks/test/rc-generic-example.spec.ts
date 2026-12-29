import request from "supertest";
import type { RcCaseSnapshot, RcCategoryResult } from "interfaces-mef-types/rc/case-records";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { RadiologicalConsequenceAnalysisSchema } from "interfaces-mef-types/zod/rc/radiological-consequence-analysis";
import { caseChecks, caseSnapshotMetrics, currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { rcListedCategoryIds, rcSavedForm, rcSourceFingerprint, rcWithLinkedData } from "interfaces-shared-types/rc-workbooks/linked-data";
import { rcSourceTermFromMs } from "interfaces-shared-types/rc-workbooks/ms-source-term";
import { rcQuantificationChecks, rcScopeChecks, rcSubElementChecks, type RcStepLinks } from "interfaces-shared-types/rc-workbooks/step-checks";
import { createWorkbookPatch } from "interfaces-shared-types/workbooks";
import { ExampleWorkbooksService } from "../../example-workbooks/example-workbooks.service";
import { RC_ANALYSIS } from "../../example-workbooks/seeds/rc-seed";
import { RC_ANALYSIS_HTGR, RC_LINKED_HTGR } from "../../example-workbooks/seeds/rc-seed-htgr";
import { MS_ANALYSIS_HTGR } from "../../example-workbooks/seeds/ms-seed-htgr";
import { ES_ANALYSIS_HTGR } from "../../example-workbooks/seeds/es-seed-htgr";
import { createSourceTermTestApp } from "./source-term-test-app";

const esLinks = (): RcStepLinks => ({ es: { workbookId: "example-es-htgr", categoryIds: rcListedCategoryIds(ES_ANALYSIS_HTGR) } });
const shown = (saved: RadiologicalConsequenceAnalysis = RC_ANALYSIS_HTGR): RadiologicalConsequenceAnalysis => structuredClone(rcWithLinkedData(saved, RC_LINKED_HTGR));

const MISSING_VALUES = ["RC-1", "RC-2", "RC-3"].map((id) => `${id}: set the values of record for Individual dose at boundary.`);

function recorded(): RadiologicalConsequenceAnalysis {
  const view = shown();
  const file = { documentId: "00000000-0000-4000-8000-000000000001", filename: "run.out", sha256: "a".repeat(64), size: 10, uploadedAt: "2026-12-01T00:00:00.000Z" };
  const snapshots = view.releaseCategoryToConsequence.releaseCategoryInputs.map(({ releaseCategory }, index): RcCaseSnapshot => ({
    id: `00000000-0000-4000-8000-00000000001${String(index)}`, label: `Case 0${String(index + 1)}`, categoryId: releaseCategory, file, inputHash: "b".repeat(64),
    createdBy: "preparer", metrics: caseSnapshotMetrics(currentRcCase(view, releaseCategory)),
  }));
  const results = snapshots.map((snapshot, index): RcCategoryResult => ({
    id: `00000000-0000-4000-8000-00000000002${String(index)}`, snapshotId: snapshot.id, categoryId: snapshot.categoryId, metricId: "RCM-01", unit: "Sv",
    statistics: { mean: 1, percentiles: [], exceedances: [] }, version: "code 1.0", reference: "Run 7", confirmed: true, file, recordedBy: "preparer", valueSource: "transcribed",
  }));
  view.consequenceQuantification.caseRecords = { revision: 1, snapshots, results };
  return view;
}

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

  it("saves links and no copy of the source terms or the family map", () => {
    expect(RadiologicalConsequenceAnalysisSchema.safeParse(RC_ANALYSIS_HTGR).success).toBe(true);
    expect(RC_ANALYSIS_HTGR.linkedWorkbooks).toEqual({ ES: "example-es-htgr", MS: "example-ms-htgr" });
    const saved = RC_ANALYSIS_HTGR.releaseCategoryToConsequence;
    expect(saved.releaseCategoryInputs.map((c) => [c.releaseCategory, c.sourceTerm, c.sourceTermDefinitionRef, c.eventSequenceFamilyReferences])).toEqual([
      ["RC-1", undefined, undefined, undefined], ["RC-2", undefined, undefined, undefined], ["RC-3", undefined, undefined, undefined],
    ]);
    expect(saved.releaseCategoryInputs.map((c) => c.linkedSourceTerm)).toEqual([
      { sourceTermId: "ST-3", inventoryIds: ["SRC-H1", "SRC-H2"] }, undefined, { sourceTermId: "ST-1", inventoryIds: ["SRC-H1", "SRC-H2"] },
    ]);
    expect(saved.releaseCategoryInputs[0].releaseCharacteristics.radionuclideGroupFractions).toBeUndefined();
    expect(rcSavedForm(rcWithLinkedData(RC_ANALYSIS_HTGR, RC_LINKED_HTGR), RC_LINKED_HTGR)).toEqual(RC_ANALYSIS_HTGR);
  });

  it("shows each category from the linked MS source term with its families and structured inputs", () => {
    const view = shown();
    const categories = view.releaseCategoryToConsequence.releaseCategoryInputs;
    expect(categories.map((c) => [c.releaseCategory, c.sourceTerm?.msSource?.sourceTermId, (c.eventSequenceFamilyReferences ?? []).map((f) => f.entityId).join(",")])).toEqual([
      ["RC-1", "ST-3", "ESF-EARLY,ESF-ATWS"], ["RC-2", "ST-2", "ESF-LATE"], ["RC-3", "ST-1", "ESF-LEAK"],
    ]);
    const definition = MS_ANALYSIS_HTGR.sourceTermDefinitions.find((entry) => entry.uuid === "ST-3")!;
    const converted = rcSourceTermFromMs(definition, MS_ANALYSIS_HTGR.sourceInventories.filter((entry) => ["SRC-H1", "SRC-H2"].includes(entry.uuid))).values!;
    expect(categories[0].sourceTerm!.values).toEqual(converted);
    expect(categories[0].sourceTerm!.revision).toBe(rcSourceFingerprint(converted));
    expect(categories[0].sourceTermDefinitionRef).toBe("ST-3");
    expect(categories[0].releaseCharacteristics.radionuclideGroupFractions?.find((row) => row.group === "H-3")?.fraction).toBeCloseTo(0.15, 12);
    expect(RC_ANALYSIS_HTGR.protectiveActionParameters.siteAndReceptors).toEqual({ revision: 1, settings: { boundaryDistanceMetres: 425, receptorHeightMetres: 1.5 }, distancesMetres: [425, 2034.344, 6000, 16518.44, 80000] });
    const velocities = RC_ANALYSIS_HTGR.atmosphericTransportAndDispersion.transportInputs!.categories[0].settings!.groupVelocities;
    expect(velocities).toHaveLength(15);
    expect(velocities.some((group) => ["Xe-133", "Kr-85"].includes(group.name))).toBe(false);
    expect(velocities.filter((group) => group.velocity === 0).map((group) => group.name)).toEqual(["H-3"]);
    expect(velocities.filter((group) => group.velocity !== 0).every((group) => group.velocity === 0.003)).toBe(true);
  });

  it.each([["HTGR", RC_ANALYSIS_HTGR], ["SFR", RC_ANALYSIS]])("holds no result in the %s example", (_name, example) => {
    expect(example.consequenceQuantification.caseRecords).toBeUndefined();
    expect(example.consequenceQuantification.eventSequenceConsequences).toEqual([]);
    expect(example.documentation.resultsSummary).toBe("");
  });

  it("asks only for the values of record", () => {
    const checks = rcSubElementChecks(shown(), esLinks());
    expect(checks.RCQ).toEqual(MISSING_VALUES);
    expect(checks.RCRE).toEqual([]);
    expect(checks.RCAD).toEqual([]);
  });

  it("leaves the family map to ES", () => {
    expect(rcScopeChecks(shown(), esLinks())).toEqual([]);
    const moved = shown(), categories = moved.releaseCategoryToConsequence.releaseCategoryInputs;
    categories[1].eventSequenceFamilyReferences = [categories[0].eventSequenceFamilyReferences![1]];
    expect(rcScopeChecks(moved, esLinks())).toEqual([]);
  });

  it("flags an unavailable link", () => {
    const items = rcScopeChecks(shown(), { ...esLinks(), unavailable: ["MS"] });
    expect(items).toEqual(["The linked MS workbook is unavailable. Fix the link in Step 01."]);
  });

  it("asks for new values of record only when an input of their run changed", () => {
    const saved = recorded();
    saved.releaseCategoryToConsequence.releaseCategoryInputs[0].sourceTerm!.revision = 2;
    expect(rcQuantificationChecks(saved)).toEqual([]);
    saved.releaseCategoryToConsequence.releaseCategoryInputs[0].sourceTerm!.values.inventory[0].activityBq *= 2;
    expect(rcQuantificationChecks(saved)).toEqual(["RC-1: the values of record for Individual dose at boundary use older inputs."]);
  });

  it("asks for the values of record that are missing", () => {
    const view = recorded(), records = view.consequenceQuantification.caseRecords!;
    records.results = records.results.filter((result) => result.categoryId !== "RC-2");
    expect(rcQuantificationChecks(view)).toEqual(["RC-2: set the values of record for Individual dose at boundary."]);
  });

  it("loads its inputs with no result and no file, and with newer revisions on a second load", async () => {
    const load = async (): Promise<RadiologicalConsequenceAnalysis> => (await request(http()).post(`${root}/load-example`).send({ example: "htgr" }).expect(200)).body.mef;
    const mef = await load();
    expect(mef.consequenceQuantification.caseRecords).toBeUndefined();
    expect(mef.consequenceQuantification.eventSequenceConsequences).toEqual([]);
    expect(t.storage.size).toBe(0);
    expect(mef.releaseCategoryToConsequence.releaseCategoryInputs.every((category) => category.sourceTerm === undefined)).toBe(true);
    expect(mef.atmosphericTransportAndDispersion.transportInputs!.categories.map((category) => [category.categoryId, category.settings?.decayMode, category.settings?.groupVelocities.length])).toEqual([["RC-1", "parent", 15], ["RC-2", "parent", 5], ["RC-3", "parent", 1]]);
    const view = shown(mef), checks = caseChecks(currentRcCase(view, "RC-1"));
    expect(checks.find((check) => check.key === "source")!.items).toEqual([]);
    expect(checks.find((check) => check.key === "transport")!.items).toEqual([]);
    expect(rcQuantificationChecks(view)).toEqual(MISSING_VALUES);
    const again = await load();
    expect(again.protectiveActionParameters.siteAndReceptors!.revision).toBeGreaterThan(mef.protectiveActionParameters.siteAndReceptors!.revision);
    expect(again.atmosphericTransportAndDispersion.transportInputs!.revision).toBeGreaterThan(mef.atmosphericTransportAndDispersion.transportInputs!.revision);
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
