import request from "supertest";
import type { RcGroupVelocity, RcTransportCategory } from "interfaces-mef-types/rc/transport";
import { parseRcSource } from "interfaces-shared-types/rc-workbooks/source-term-parser";
import { parseRcDeposition } from "interfaces-shared-types/rc-workbooks/transport-parser";
import { fileGroupVelocities } from "interfaces-shared-types/rc-workbooks/transport";
import { currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { createSourceTermTestApp, sourceFixture } from "./source-term-test-app";
const sourceText = sourceFixture.toString("utf8");
const fileVelocities = fileGroupVelocities(parseRcSource(sourceText), parseRcDeposition(sourceText));
const DEPOSITION_CARDS = ["DDVDEPOS", "DDNPSGRP", "RDPSDIST", "ISDEPFLA"];
const sourceOnly = Buffer.from(sourceText.split("\n").filter(line => !DEPOSITION_CARDS.some(card => line.startsWith(card))).join("\n"));
const otherGroups = Buffer.from(sourceText.replace("ISGRPNAM002 Cs", "ISGRPNAM002 Other"));
describe("RC transport HTTP and storage", () => {
  let t: Awaited<ReturnType<typeof createSourceTermTestApp>>;
  const root = "/rc-workbooks/rc-test", url = `${root}/transport`;
  beforeAll(async () => { t = await createSourceTermTestApp(); }, 60000);
  afterAll(async () => { await t.close(); });
  beforeEach(async () => { await t.reset(); });
  const http = () => t.app.getHttpServer();
  const importSource = async (category = "RC-1", bytes = sourceFixture, baseRevision = 0) =>
    (await request(http()).post(`${root}/source-terms/${category}/import`).field("baseRevision", String(baseRevision)).attach("file", bytes, "source.inp").expect(200)).body;
  const importFile = (baseRevision: number, bytes = sourceFixture, categoryId = "RC-1", actor = "preparer") =>
    request(http()).post(`${url}/import`).set("x-test-user", actor).field("baseRevision", String(baseRevision)).field("categoryId", categoryId).attach("file", bytes, "deposition.inp");
  const save = (baseRevision: number, groupVelocities: RcGroupVelocity[], categoryId = "RC-1", decayMode = "parent", actor = "preparer") =>
    request(http()).patch(url).set("x-test-user", actor).send({ baseRevision, categoryId, settings: { decayMode, groupVelocities } });
  const stored = async () => (await request(http()).get(root).expect(200)).body.mef.atmosphericTransportAndDispersion.transportInputs;
  const categoryOf = (inputs: { categories: RcTransportCategory[] }, categoryId: string) => inputs.categories.find(category => category.categoryId === categoryId)!;
  it("fills the velocities from a Step 01 file that holds deposition cards and names that file", async () => {
    expect(fileVelocities.map(entry => entry.name)).toEqual(["Cs", "Ba", "I", "Te", "Ru", "Mo", "Ce", "La", "U"]);
    const first = await importSource();
    expect(first.transportInputs.categories).toEqual([{ categoryId: "RC-1", settings: { decayMode: "parent", groupVelocities: fileVelocities }, deposition: { file: first.category.sourceTerm.originalFile } }]);
    expect(await stored()).toEqual(first.transportInputs);
    const second = await importSource("RC-2");
    expect(second.transportInputs.categories.map((category: RcTransportCategory) => category.categoryId)).toEqual(["RC-1", "RC-2"]);
    expect(second.transportInputs.revision).toBeGreaterThan(first.transportInputs.revision);
  });
  it("leaves the velocities as they are when the Step 01 file holds no deposition cards", async () => {
    const first = await importSource();
    const typed = (await save(first.transportInputs.revision, [{ groupId: 2, name: "Cs", velocity: 0.006 }], "RC-1", "ingrowth").expect(200)).body;
    const next = await importSource("RC-1", sourceOnly, first.category.sourceTerm.revision);
    expect(next.transportInputs).toBeUndefined();
    expect(await stored()).toEqual(typed);
    const depositionId: string = first.category.sourceTerm.originalFile.documentId;
    const data = currentRcCase((await request(http()).get(root).expect(200)).body.mef, "RC-1");
    expect(data.source?.originalFile?.documentId).toBe(next.category.sourceTerm.originalFile.documentId);
    expect(data.transport?.categories.map(category => category.deposition?.file.documentId)).toEqual([depositionId]);
    expect([...t.storage.values()].some(bytes => bytes.equals(sourceFixture))).toBe(true);
  });
  it("saves typed velocities and the decay option for each release category", async () => {
    const first = await importSource(), second = await importSource("RC-2");
    const saved = (await save(second.transportInputs.revision, [{ groupId: 2, name: "Cs", velocity: 0.006 }, { groupId: 1, name: "Xe", velocity: 5 }], "RC-1", "ingrowth").expect(200)).body;
    expect(categoryOf(saved, "RC-1").settings).toEqual({ decayMode: "ingrowth", groupVelocities: [{ groupId: 2, name: "Cs", velocity: 0.006 }] });
    expect(categoryOf(saved, "RC-1").deposition).toEqual(categoryOf(first.transportInputs, "RC-1").deposition);
    expect(categoryOf(saved, "RC-2").settings).toEqual({ decayMode: "parent", groupVelocities: fileVelocities });
    expect(await stored()).toEqual(saved);
    await request(http()).patch(root).send({ operations: [{ op: "remove", path: ["atmosphericTransportAndDispersion", "transportInputs"] }] }).expect(409);
  });
  it("imports a deposition file, replaces the velocities and keeps the decay option", async () => {
    const first = await importSource("RC-1", sourceOnly);
    expect(first.transportInputs).toBeUndefined();
    const typed = (await save(0, [{ groupId: 2, name: "Cs", velocity: 0.5 }], "RC-1", "ingrowth").expect(200)).body;
    const imported = (await importFile(typed.revision).expect(200)).body, file = categoryOf(imported, "RC-1").deposition!.file;
    expect(categoryOf(imported, "RC-1").settings).toEqual({ decayMode: "ingrowth", groupVelocities: fileVelocities });
    expect(file).toMatchObject({ filename: "deposition.inp", size: sourceFixture.length });
    expect(file.documentId).not.toBe(first.category.sourceTerm.originalFile.documentId);
    expect(t.storage.size).toBe(2);
    expect((await request(http()).get(`${root}/documents`).expect(200)).body).toEqual([]);
    await request(http()).delete(`${root}/documents/${file.documentId}`).expect(403);
    await request(http()).get(`${root}/documents/${file.documentId}/download`).expect(200);
  });
  it("rejects a file with other chemical groups, an invalid file and a release category with no source term", async () => {
    await importSource("RC-1", sourceOnly);
    await importFile(0, otherGroups).expect(400);
    await importFile(0, Buffer.from("invalid")).expect(400);
    await importFile(0, Buffer.alloc(0)).expect(400);
    await importFile(0, sourceFixture, "RC-2").expect(400);
    await importFile(0, sourceFixture, "RC-9").expect(404);
    expect(t.storage.size).toBe(1);
    expect(await stored()).toBeUndefined();
  });
  it("rejects unauthorized requests, stale revisions, wrong groups and a locked workbook", async () => {
    const first = await importSource(), revision = first.transportInputs.revision;
    await save(revision, [], "RC-1", "parent", "reviewer").expect(403);
    await save(revision, [], "RC-1", "parent", "outsider").expect(403);
    await importFile(revision, sourceFixture, "RC-1", "reviewer").expect(403);
    await save(0, []).expect(409);
    await importFile(0).expect(409);
    await save(revision, [{ groupId: 2, name: "Other", velocity: 0.003 }]).expect(400);
    await save(revision, [{ groupId: 2, name: "Cs", velocity: 11 }]).expect(400);
    await save(revision, [{ groupId: 2, name: "Cs", velocity: 0.003 }, { groupId: 2, name: "Cs", velocity: 0.004 }]).expect(400);
    await save(revision, [], "RC-1", "none").expect(400);
    await request(http()).patch(url).send({ baseRevision: revision, categoryId: "RC-1", settings: { decayMode: "parent", groupVelocities: [] }, extra: true }).expect(400);
    await request(http()).post(`${url}/import`).field("baseRevision", String(revision)).attach("file", sourceFixture, "deposition.inp").expect(400);
    expect(await stored()).toEqual(first.transportInputs);
    expect(t.storage.size).toBe(1);
    await t.workbooks.updateOne({ workbookId: "rc-test" }, { $set: { "mef.workflowState": "IN_REVIEW" } });
    await save(revision, []).expect(403);
    await importFile(revision).expect(403);
  });
});
