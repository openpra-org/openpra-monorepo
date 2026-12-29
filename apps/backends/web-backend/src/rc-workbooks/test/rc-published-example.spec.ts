import request from "supertest";
import { Test } from "@nestjs/testing";
import { createHash } from "crypto";
import { createSourceTermTestApp } from "./source-term-test-app";
import { ExampleWorkbooksService } from "../../example-workbooks/example-workbooks.service";
import { ExampleDocumentsController } from "../../example-workbooks/example-documents.controller";
import { createPublishedRcSeed, RC_PUBLISHED_ID, RC_PUBLISHED_LABEL, RC_PUBLISHED_SLUG, RC_PUBLISHED_CATEGORY, RC_PUBLISHED_FILES, readRcPublishedFile } from "../../example-workbooks/seeds/rc-published-inputs-seed";
import { RC_EXAMPLES, SEEDS } from "../../example-workbooks/seeds";
import { RadiologicalConsequenceAnalysisSchema } from "interfaces-mef-types/zod/rc/radiological-consequence-analysis";
import type { RcCaseData } from "interfaces-mef-types/rc/case-records";
import { caseChecks, currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { groupVelocity, transportCategory, transportSettings } from "interfaces-shared-types/rc-workbooks/transport";
import { weatherTrialCount } from "interfaces-shared-types/rc-workbooks/weather";

const inputFiles = (data: RcCaseData) => [data.source?.originalFile, data.site?.siteFile, data.weather?.weatherFile].flatMap(file => file === undefined ? [] : [file]);

describe("RC-only published input example", () => {
  let t: Awaited<ReturnType<typeof createSourceTermTestApp>>;
  const root = "/rc-workbooks/rc-test", http = () => t.app.getHttpServer();
  beforeAll(async () => { t = await createSourceTermTestApp(); }, 60000);
  afterAll(async () => { await t.close(); });
  beforeEach(async () => { await t.reset(); jest.spyOn(t.app.get(ExampleWorkbooksService), "getRcBundle").mockResolvedValue({ rc: { slug: RC_PUBLISHED_SLUG, kind: "RC", mef: createPublishedRcSeed(), updatedAt: "2026-09-12T00:00:00Z" }, configurationControl: {} as any, newlyDevelopedMethods: [] }); });
  afterEach(() => { jest.restoreAllMocks(); });
  const load = (user = "preparer") => request(http()).post(`${root}/load-example`).set("x-test-user", user).send({ example: RC_PUBLISHED_ID });
  it("registers one new RC option and validates authentic numerical inputs", () => {
    expect(RC_EXAMPLES.find(e => e.id === RC_PUBLISHED_ID)).toEqual({ id: RC_PUBLISHED_ID, label: RC_PUBLISHED_LABEL, slug: RC_PUBLISHED_SLUG });
    expect(RC_EXAMPLES[0].id).toBe("htgr");
    expect(SEEDS.filter(s => s.slug === RC_PUBLISHED_SLUG).map(s => s.kind)).toEqual(["RC"]);
    const rc = createPublishedRcSeed(); expect(RadiologicalConsequenceAnalysisSchema.safeParse(rc).success).toBe(true);
    const c = currentRcCase(rc, RC_PUBLISHED_CATEGORY), source = c.source!.values;
    expect(source.inventory).toHaveLength(69); expect(source.groups).toHaveLength(10); expect(source.releases).toHaveLength(8);
    expect(source.inventory[0]).toEqual({ name: "Kr-85", activityBq: 3.6319e16, group: 1 });
    expect(source.releases.every(s => s.heightMetres === 0)).toBe(true);
    expect(c.site!.settings).toEqual({});
    expect(c.site!.distancesMetres).toEqual([746, 1609.3, 2355.3, 3218.7, 8046.7, 11265.4, 16093.4, 24140.2, 32186.9, 40233.6, 48280.3, 64373.8, 80467.2, 160934.4]);
    expect(c.site!.siteFile!.filename).toBe("SecPop-Noah-published-site-excerpt.txt");
    expect(c.weather!.settings).toEqual({});
    expect(c.weather!.data!.recordCount).toBe(24); expect(c.weather!.model).toEqual({ mode: "fixed_start", mixingHeight: "file", fixedStart: { day: 1, period: 1 } }); expect(weatherTrialCount(c.weather)).toBe(1);
    expect(c.weather!.weatherFile!.filename).toBe("MacMetGen-Noah-published-day.MET");
    expect(caseChecks(c).find(g => g.key === "site")!.items).toEqual(["Enter the receptor height in Step 02."]);
    const settings = transportSettings(transportCategory(c.transport, RC_PUBLISHED_CATEGORY));
    const velocities = source.groups.map(group => [group.name, groupVelocity(source, settings, group)]);
    expect(velocities).toHaveLength(10);
    expect([velocities[0], velocities[1], velocities[9]]).toEqual([["Xe", 0], ["Cs", 0.015603372126679999], ["U", 0.002724997454578]]);
    expect(caseChecks(c).find(g => g.key === "transport")!.items).toEqual([]);
    expect(c.transport!.categories.map(category => [category.categoryId, category.settings?.decayMode, category.deposition?.file.filename])).toEqual([[RC_PUBLISHED_CATEGORY, "parent", "MelMACCS-published-source-term.inp"]]);
    expect(RC_PUBLISHED_FILES.map(file => file.kind)).toEqual(["source", "site", "weather"]);
    expect(rc.consequenceQuantification.eventSequenceConsequences).toEqual([]);
    expect(rc.consequenceQuantification.caseRecords).toBeUndefined();
    expect(rc.releaseCategoryToConsequence.releaseCategoryAndSourceTermReviewed).toBe(false);
  });
  it("reads only the listed published files, byte-exact", () => {
    expect(createHash("sha256").update(readRcPublishedFile("MacMetGen-Noah-published-day.MET")).digest("hex")).toBe("6c1f3db956a51d04af4e8d9d833bfe9a6b6ae50d6e9ddf1bd136a0458ff198b5");
    expect(() => readRcPublishedFile("MACCS-Noah-health-settings-excerpt.inp")).toThrow("Unknown");
    expect(() => readRcPublishedFile("../../outside.txt")).toThrow("Unknown");
    expect(() => readRcPublishedFile("FGR13INH.HDB")).toThrow("Unknown");
  });
  it("serves the source guide as readable text", async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [ExampleDocumentsController] }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    try {
      const response = await request(app.getHttpServer()).get("/example-documents/rc/rc-published-input-sources").expect(200);
      expect(response.headers["content-type"]).toBe("text/plain; charset=utf-8");
      expect(Buffer.from(response.text)).toEqual(readRcPublishedFile("sources.txt"));
      await request(app.getHttpServer()).get("/example-documents/rc/rc-published-health-records").expect(404);
      const part = await request(app.getHttpServer()).get("/example-documents/rc/rc-published-input-sources").set("Range", "bytes=0-9").expect(206);
      expect(part.headers["accept-ranges"]).toBe("bytes");
      expect(Buffer.from(part.text)).toEqual(readRcPublishedFile("sources.txt").subarray(0, 10));
    } finally {
      await app.close();
    }
  });
  it("loads the original files without changing another workbook", async () => {
    const before = await t.reset();
    await t.workbooks.create({ workbookId: "rc-other", projectId: "project", ownerUsername: "preparer", mef: before });
    const other = await t.workbooks.findOne({ workbookId: "rc-other" }).lean();
    const response = (await load().expect(200)).body, mef = response.mef;
    expect(t.app.get(ExampleWorkbooksService).getRcBundle).toHaveBeenCalledWith(RC_PUBLISHED_ID);
    expect(response.hasPreviousMef).toBe(true); expect(mef.workflowState).toBe("DRAFT");
    expect(await t.workbooks.findOne({ workbookId: "rc-other" }).lean()).toEqual(other);
    const data = currentRcCase(mef, RC_PUBLISHED_CATEGORY), files = inputFiles(data);
    expect(data.schemaVersion).toBe(4);
    expect(files.map(file => file.filename)).toEqual(["MelMACCS-published-source-term.inp", "SecPop-Noah-published-site-excerpt.txt", "MacMetGen-Noah-published-day.MET"]);
    expect(t.storage.size).toBe(3); expect(mef.consequenceQuantification.caseRecords).toBeUndefined();
    expect(mef.atmosphericTransportAndDispersion.transportInputs.categories[0].deposition.file.documentId).toBe(data.source!.originalFile!.documentId);
    expect(data.metrics?.map(metric => [metric.id, metric.window?.seconds])).toEqual([["RCM-01", 2592000], ["RCM-02", 345600]]);
    for (const file of files) expect([...t.storage.values()].some(bytes => bytes.equals(readRcPublishedFile(file.filename)))).toBe(true);
    await request(http()).post(`${root}/unload-example`).send({}).expect(200);
    expect((await request(http()).get(root)).body.mef).toEqual(before);
    expect(t.storage.size).toBe(3);
  });
  it("uses workbook-local original IDs and newer revisions on a second load", async () => {
    const before = await t.reset();
    const first = (await load().expect(200)).body.mef, second = (await load().expect(200)).body.mef;
    const a = currentRcCase(first, RC_PUBLISHED_CATEGORY), b = currentRcCase(second, RC_PUBLISHED_CATEGORY);
    expect(b.source!.revision).toBeGreaterThan(a.source!.revision);
    const ids = [...inputFiles(a), ...inputFiles(b)].map(file => file.documentId);
    expect(ids).toHaveLength(6); expect(new Set(ids).size).toBe(6);
    const originalId = a.source!.originalFile!.documentId;
    await request(http()).delete(`${root}/documents/${originalId}`).expect(403);
    await request(http()).post(`${root}/unload-example`).send({}).expect(200);
    expect((await request(http()).get(root)).body.mef).toEqual(before);
  });
  it("rejects viewers and review-locked loading without copying any files", async () => {
    for (const user of ["reviewer", "viewer", "outsider"]) await load(user).expect(403);
    expect(t.storage.size).toBe(0);
    await t.workbooks.updateOne({ workbookId: "rc-test" }, { $set: { "mef.workflowState": "IN_REVIEW" } });
    await load().expect(403); expect(t.storage.size).toBe(0);
  });
  it("rolls back files if copying or saving the example fails", async () => {
    const real = t.documents.upload.bind(t.documents), spy = jest.spyOn(t.documents, "upload").mockImplementation(async (...args) => {
      if (t.storage.size === 2) throw new Error("Test storage failure"); return real(...args);
    });
    await load().expect(500); expect(t.storage.size).toBe(0); expect(await t.files.countDocuments({})).toBe(0); spy.mockRestore();
    const conflict = jest.spyOn(t.documents, "upload").mockImplementation(async (...args) => {
      const entry = await real(...args); if (t.storage.size === RC_PUBLISHED_FILES.length) await t.workbooks.updateOne({ workbookId: "rc-test" }, { $inc: { __v: 1 } }); return entry;
    });
    await load().expect(409); expect(t.storage.size).toBe(0); conflict.mockRestore();
  });
});
