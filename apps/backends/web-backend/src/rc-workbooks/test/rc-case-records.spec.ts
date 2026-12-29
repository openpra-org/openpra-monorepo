import request from "supertest";
import type { RcCaseRecords } from "interfaces-mef-types/rc/case-records";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { WorkbookRolesService } from "../../workbooks/workbook-roles.service";
import { RcCaseRecordsService, type RcRunValues } from "../rc-case-records.service";
import { createSourceTermTestApp } from "./source-term-test-app";
import { seedRcCase } from "./case-records-test-fixture";

const WORKBOOK = "rc-test";
const ROOT = `/rc-workbooks/${WORKBOOK}`;
const RESULTS = `${ROOT}/case-records/results`;
const PREPARER = { username: "preparer" };
const RUN = "10000000-0000-4000-8000-000000000001";
const OTHER_RUN = "10000000-0000-4000-8000-000000000002";
const OUTPUT = "TEST FIXTURE ONLY\nTEDE 0 mSv\n";
const LOCKED = "The values of record are locked during review and approval";
const FAMILIES = [
  { referenceType: "EVENT_SEQUENCE_FAMILY", workbookId: "es-test", entityId: "ESF-EARLY" },
  { referenceType: "EVENT_SEQUENCE_FAMILY", workbookId: "es-test", entityId: "ESF-ATWS" },
];

type FamilyValues = [string | undefined, string | undefined, (string | number)[][]];

const calculationOf = (runId: string, runLabel: string): RcRunValues["calculation"] => ({
  engine: "OPENRC", engineVersion: "sha256:0123456789abcdef", runId, runLabel, distanceMetres: 746, heightMetres: 1.5, trialCount: 365,
});

const values = (snapshotId: string, patch: Partial<RcRunValues> = {}): RcRunValues => ({
  snapshotId,
  categoryId: "RC-1",
  metricId: "RCM-01",
  unit: "Sv",
  statistics: { mean: 0, percentiles: [{ percentile: 95, value: 0 }], exceedances: [] },
  calculation: calculationOf(RUN, "Run 01"),
  version: "OpenRC 0123456789ab",
  reference: "Run 01",
  filename: "OpenRC-Run-01-values.txt",
  outputText: OUTPUT,
  ...patch,
});

const byDistance = (snapshotId: string): RcRunValues => values(snapshotId, { metricId: "RCM-02", statistics: { mean: 12.5, percentiles: [], exceedances: [] } });

describe("Values of record of an RC workbook", () => {
  let t: Awaited<ReturnType<typeof createSourceTermTestApp>>;
  let cases: RcCaseRecordsService;
  const http = () => t.app.getHttpServer();

  beforeAll(async () => {
    t = await createSourceTermTestApp();
    cases = t.app.get(RcCaseRecordsService);
  }, 60000);

  afterAll(async () => {
    await t.close();
  });

  beforeEach(async () => {
    await t.reset();
  });

  const mefNow = async (): Promise<RadiologicalConsequenceAnalysis> => (await request(http()).get(ROOT).expect(200)).body.mef;

  const familyValues = async (): Promise<FamilyValues[]> =>
    (await mefNow()).consequenceQuantification.eventSequenceConsequences.map((row): FamilyValues => [row.uuid, row.origin, row.consequenceResults.map((entry) => [entry.metric, entry.meanValue])]);

  const mapFamilies = () =>
    t.workbooks.updateOne({ workbookId: WORKBOOK }, { $set: { "mef.releaseCategoryToConsequence.releaseCategoryInputs.0.eventSequenceFamilyReferences": FAMILIES } }).exec();

  const keep = async (): Promise<{ records: RcCaseRecords; snapshotId: string }> => {
    const { data } = await cases.runInputs(WORKBOOK, "RC-1", "RCM-01", PREPARER);
    return cases.keepRunInputs(WORKBOOK, data, PREPARER);
  };

  const remove = (resultId: string, user = "preparer") => request(http()).post(`${RESULTS}/${resultId}/remove`).set("x-test-user", user).send({});

  const output = (resultId: string, user = "preparer") => request(http()).get(`${RESULTS}/${resultId}/output`).set("x-test-user", user);

  it("takes the inputs of a run from the steps of the workbook", async () => {
    const mef = await seedRcCase(t);
    const boundary = await cases.runInputs(WORKBOOK, "RC-1", "RCM-01", PREPARER);
    expect(boundary).toMatchObject({ windowSeconds: 2592000, distancesMetres: [746], heightMetres: 1.5 });
    expect(boundary.metric.name).toBe("Individual dose at boundary");
    expect(boundary.data).toEqual(currentRcCase(mef, "RC-1"));
    expect(boundary.trials).toEqual([{ id: "1", day: 1, period: 1, windSpeedMetresPerSecond: 2.2, stabilityClass: "E", mixingHeightMetres: 140 }]);
    const profile = await cases.runInputs(WORKBOOK, "RC-1", "RCM-02", PREPARER);
    expect(profile.windowSeconds).toBe(345600);
    expect(profile.distancesMetres).toEqual(mef.protectiveActionParameters.siteAndReceptors?.distancesMetres);
  });

  it("names the inputs that are missing", async () => {
    await expect(cases.runInputs(WORKBOOK, "RC-1", "RCM-01", PREPARER)).rejects.toThrow(
      "Enter the missing inputs: 01. Scope (source term, consequence metric), 02. Receptors (receptor distance, receptor height), 03. Meteorology (wind speed, stability class, mixing height).",
    );
    await seedRcCase(t);
    await expect(cases.runInputs(WORKBOOK, "RC-1", "RCM-03", PREPARER)).rejects.toThrow("Enter the missing inputs: 01. Scope (consequence metric).");
    await expect(cases.runInputs(WORKBOOK, "RC-2", "RCM-01", PREPARER)).rejects.toThrow("Enter the missing inputs: 01. Scope (source term).");
  });

  it("keeps one copy of equal inputs and adds a copy when an input changes", async () => {
    await seedRcCase(t);
    const files = t.storage.size;
    const first = await keep();
    expect(first.records.snapshots).toHaveLength(1);
    const [copy] = first.records.snapshots;
    expect(copy).toMatchObject({ id: first.snapshotId, label: "Case 01", categoryId: "RC-1", createdBy: "preparer", file: { filename: "Case-01-inputs.json" } });
    expect(copy.metrics?.map((metric) => [metric.id, metric.name, metric.windowSeconds, metric.unit])).toEqual([
      ["RCM-01", "Individual dose at boundary", 2592000, "Sv"],
      ["RCM-02", "96-hour dose by distance", 345600, "Sv"],
    ]);
    expect(await keep()).toEqual(first);
    expect(t.storage.size).toBe(files + 1);

    await t.workbooks.updateOne({ workbookId: WORKBOOK }, { $set: { "mef.protectiveActionParameters.siteAndReceptors.settings.boundaryDistanceMetres": 800 } }).exec();
    const second = await keep();
    expect(second.records.snapshots.map((snapshot) => snapshot.label)).toEqual(["Case 01", "Case 02"]);
    expect(second.snapshotId).not.toBe(first.snapshotId);
    expect(t.storage.size).toBe(files + 2);
    expect((await request(http()).get(`${ROOT}/documents`).expect(200)).body).toEqual([]);
    await request(http()).delete(`${ROOT}/documents/${copy.file.documentId}`).expect(403);
    await request(http()).patch(ROOT).send({ operations: [{ op: "remove", path: ["consequenceQuantification", "caseRecords"] }] }).expect(409);
  });

  it("holds one set of values for each category and metric and copies it to every mapped family", async () => {
    await seedRcCase(t);
    await mapFamilies();
    const { snapshotId } = await keep();
    const first = await cases.recordRun(WORKBOOK, values(snapshotId), PREPARER);
    const [recorded] = first.results;
    expect(first.results).toHaveLength(1);
    expect(recorded).toMatchObject({ snapshotId, categoryId: "RC-1", metricId: "RCM-01", unit: "Sv", reference: "Run 01", confirmed: true, recordedBy: "preparer", valueSource: "calculated", file: { filename: "OpenRC-Run-01-values.txt" } });
    expect((await mefNow()).consequenceQuantification.caseRecords).toEqual(first);
    expect((await output(recorded.id).expect(200)).body).toEqual({ filename: "OpenRC-Run-01-values.txt", text: OUTPUT });
    await request(http()).delete(`${ROOT}/documents/${recorded.file.documentId}`).expect(403);
    const copied = (await mefNow()).consequenceQuantification.eventSequenceConsequences;
    expect(copied.map((row) => [row.uuid, row.origin, row.releaseCategoryReference, row.consequenceResults])).toEqual(["RCQ-ESF-EARLY", "RCQ-ESF-ATWS"].map((uuid) => [
      uuid, "CATEGORY_RESULT", "RC-1", [{ metric: "Individual dose at boundary", meanValue: 0, unit: "Sv", uncertaintyDescription: "Mean 0 Sv · 95th percentile 0 Sv" }],
    ]));

    const files = t.storage.size;
    const second = await cases.recordRun(WORKBOOK, values(snapshotId, { statistics: { mean: 2, percentiles: [{ percentile: 95, value: 3 }], exceedances: [] }, calculation: calculationOf(OTHER_RUN, "Run 02"), reference: "Run 02" }), PREPARER);
    expect(second.results.map((result) => [result.reference, result.statistics.mean])).toEqual([["Run 02", 2]]);
    expect(t.storage.size).toBe(files);
    await output(recorded.id).expect(404);
    await cases.recordRun(WORKBOOK, byDistance(snapshotId), PREPARER);
    await request(http()).patch(ROOT).send({ operations: [{ op: "replace", path: ["scope", "metrics", 1, "name"], value: "Dose at each distance" }] }).expect(200);
    expect(await familyValues()).toEqual(["RCQ-ESF-EARLY", "RCQ-ESF-ATWS"].map((uuid) => [uuid, "CATEGORY_RESULT", [["Individual dose at boundary", 2], ["Dose at each distance", 12.5]]]));

    const removed: RcCaseRecords = (await remove(second.results[0].id).expect(200)).body;
    expect(removed.results.map((result) => result.metricId)).toEqual(["RCM-02"]);
    expect(removed.snapshots.map((snapshot) => snapshot.id)).toEqual([snapshotId]);
    expect(t.storage.size).toBe(files);
    expect((await remove(second.results[0].id).expect(404)).body.message).toBe("These values of record are no longer in the workbook");
    expect(await familyValues()).toEqual(["RCQ-ESF-EARLY", "RCQ-ESF-ATWS"].map((uuid) => [uuid, "CATEGORY_RESULT", [["Dose at each distance", 12.5]]]));
  });

  it("keeps a hand-typed family value until a run gives the values of record of its category and metric", async () => {
    await seedRcCase(t);
    await mapFamilies();
    const { snapshotId } = await keep();
    await cases.recordRun(WORKBOOK, values(snapshotId), PREPARER);
    const [early] = (await mefNow()).consequenceQuantification.eventSequenceConsequences;
    const typed = {
      uuid: "RCQ-ESF-ATWS", eventSequenceFamily: "ESF-ATWS", eventSequenceFamilyReference: FAMILIES[1], releaseCategoryReference: "RC-1",
      consequenceResults: [{ metric: "Individual dose at boundary", meanValue: 0.002, unit: "Sv" }], origin: "OVERRIDE", overrideReason: "Separate run for this family.",
    };
    await request(http()).patch(ROOT).send({ operations: [{ op: "replace", path: ["consequenceQuantification", "eventSequenceConsequences"], value: [early, typed] }] }).expect(200);
    await cases.recordRun(WORKBOOK, byDistance(snapshotId), PREPARER);
    expect(await familyValues()).toEqual([
      ["RCQ-ESF-EARLY", "CATEGORY_RESULT", [["Individual dose at boundary", 0], ["96-hour dose by distance", 12.5]]],
      ["RCQ-ESF-ATWS", "OVERRIDE", [["Individual dose at boundary", 0.002]]],
    ]);
    await cases.recordRun(WORKBOOK, values(snapshotId), PREPARER);
    expect(await familyValues()).toEqual(["RCQ-ESF-EARLY", "RCQ-ESF-ATWS"].map((uuid) => [uuid, "CATEGORY_RESULT", [["Individual dose at boundary", 0], ["96-hour dose by distance", 12.5]]]));
  });

  it("removes the values of a removed run and its input copy when nothing else uses that copy", async () => {
    await seedRcCase(t);
    const { snapshotId } = await keep();
    const files = t.storage.size;
    await cases.recordRun(WORKBOOK, values(snapshotId), PREPARER);
    await cases.recordRun(WORKBOOK, { ...byDistance(snapshotId), calculation: calculationOf(OTHER_RUN, "Run 02") }, PREPARER);
    const first = await cases.dropRun(WORKBOOK, RUN, snapshotId, PREPARER);
    expect(first?.results.map((result) => result.metricId)).toEqual(["RCM-02"]);
    expect(first?.snapshots.map((snapshot) => snapshot.id)).toEqual([snapshotId]);
    expect(t.storage.size).toBe(files + 1);
    const shared = await cases.dropRun(WORKBOOK, OTHER_RUN, undefined, PREPARER);
    expect(shared?.results).toEqual([]);
    expect(shared?.snapshots).toHaveLength(1);
    const spare = await cases.dropRun(WORKBOOK, OTHER_RUN, snapshotId, PREPARER);
    expect(spare?.snapshots).toEqual([]);
    expect(t.storage.size).toBe(files - 1);
    expect(await cases.dropRun(WORKBOOK, OTHER_RUN, snapshotId, PREPARER)).toBeUndefined();
  });

  it("refuses values without an input copy and stores no file for them", async () => {
    await seedRcCase(t);
    const files = t.storage.size;
    await expect(cases.recordRun(WORKBOOK, values("00000000-0000-4000-8000-000000000000"), PREPARER)).rejects.toThrow("This workbook no longer holds the inputs of this run. Run OpenRC again");
    expect(t.storage.size).toBe(files);
  });

  it("keeps the stored values through an example load and its removal", async () => {
    await seedRcCase(t);
    const { snapshotId } = await keep();
    const [recorded] = (await cases.recordRun(WORKBOOK, values(snapshotId), PREPARER)).results;
    await request(http()).post(`${ROOT}/load-example`).send({}).expect(200);
    await output(recorded.id).expect(404);
    await request(http()).post(`${ROOT}/unload-example`).send({}).expect(200);
    expect((await output(recorded.id).expect(200)).body.text).toBe(OUTPUT);
  });

  it("lets only preparers of a draft workbook change the values, and lets every project member read them", async () => {
    await seedRcCase(t);
    const { snapshotId } = await keep();
    const [recorded] = (await cases.recordRun(WORKBOOK, values(snapshotId), PREPARER)).results;
    for (const username of ["reviewer", "viewer"]) {
      await expect(cases.runInputs(WORKBOOK, "RC-1", "RCM-01", { username })).rejects.toThrow("Only preparers can change the values of record");
      await expect(cases.recordRun(WORKBOOK, values(snapshotId), { username })).rejects.toThrow("Only preparers can change the values of record");
      await remove(recorded.id, username).expect(403);
      await output(recorded.id, username).expect(200);
    }
    await remove(recorded.id, "outsider").expect(403);
    await output(recorded.id, "outsider").expect(403);
    await t.workbooks.updateOne({ workbookId: WORKBOOK }, { $set: { "mef.workflowState": "IN_REVIEW" } }).exec();
    expect((await remove(recorded.id).expect(403)).body.message).toBe(LOCKED);
    await expect(cases.recordRun(WORKBOOK, values(snapshotId), PREPARER)).rejects.toThrow(LOCKED);
    await output(recorded.id).expect(200);
  });

  it("saves after a change by another person and removes the new file when the workbook changes at every attempt", async () => {
    await seedRcCase(t);
    const files = t.storage.size;
    const { data } = await cases.runInputs(WORKBOOK, "RC-1", "RCM-01", PREPARER);
    let changes = Number.POSITIVE_INFINITY;
    const authors = jest.spyOn(t.app.get(WorkbookRolesService), "canAuthor").mockImplementation(async () => {
      if (changes > 0) await t.workbooks.updateOne({ workbookId: WORKBOOK }, { $inc: { __v: 1 } }).exec();
      changes -= 1;
      return true;
    });
    try {
      await expect(cases.keepRunInputs(WORKBOOK, data, PREPARER)).rejects.toThrow("The workbook changed during this action. Try again");
      expect(t.storage.size).toBe(files);
      expect(await t.files.countDocuments({ caseArtifactOriginal: true })).toBe(0);
      expect((await mefNow()).consequenceQuantification.caseRecords).toBeUndefined();
      changes = 2;
      expect((await cases.keepRunInputs(WORKBOOK, data, PREPARER)).records.snapshots).toHaveLength(1);
      expect(t.storage.size).toBe(files + 1);
    } finally {
      authors.mockRestore();
    }
  });
});
