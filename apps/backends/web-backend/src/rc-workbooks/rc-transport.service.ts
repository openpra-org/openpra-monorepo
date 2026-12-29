import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { createHash } from "crypto";
import { z } from "zod";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { RcDepositionData, RcGroupVelocity, RcTransportCategory, RcTransportFile, RcTransportInputs } from "interfaces-mef-types/rc/transport";
import { RcTransportInputsSchema, RcTransportSettingsSchema } from "interfaces-mef-types/zod/rc/transport";
import { decodeRcText } from "interfaces-shared-types/rc-workbooks/source-term-parser";
import { parseRcDeposition } from "interfaces-shared-types/rc-workbooks/transport-parser";
import { depositionMatchesSource, fileGroupVelocities, nobleGasGroup, transportSettings } from "interfaces-shared-types/rc-workbooks/transport";
import { ProjectsService } from "../projects/projects.service";
import { WorkbookRolesService } from "../workbooks/workbook-roles.service";
import { RcWorkbook, type RcWorkbookDocument } from "./rc-workbook.schema";
import { RcDocumentsService } from "./rc-documents.service";
import { RcLinkedSourcesService } from "./rc-linked-sources.service";

interface Actor { username: string }
export const RC_DEPOSITION_FILE_BYTES = 12 * 1024 * 1024;
const revision = z.number().int().nonnegative();
const saveBody = z.object({ baseRevision: revision, categoryId: z.string().min(1).max(255), settings: RcTransportSettingsSchema }).strict();
const baseName = (name: string): string => name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
const reason = (error: unknown): string => error instanceof z.ZodError ? error.issues.slice(0, 5).map(issue => issue.message).join("; ") : error instanceof Error ? error.message : "Invalid deposition file";
function heldCategories(stored: RcTransportInputs | undefined): RcTransportCategory[] {
  const parsed = RcTransportInputsSchema.safeParse(stored);
  return parsed.success ? parsed.data.categories : [];
}
export function rcDepositionFileVelocities(text: string, source: RcSourceTermValues): RcGroupVelocity[] | undefined {
  let data: RcDepositionData;
  try { data = parseRcDeposition(text); } catch { return undefined; }
  return depositionMatchesSource(data, source) ? fileGroupVelocities(source, data) : undefined;
}
export function rcTransportWithFile(stored: RcTransportInputs | undefined, categoryId: string, groupVelocities: RcGroupVelocity[], file: RcTransportFile): RcTransportInputs {
  const held = heldCategories(stored), previous = held.find(category => category.categoryId === categoryId);
  const filled: RcTransportCategory = { categoryId, settings: { decayMode: transportSettings(previous).decayMode, groupVelocities }, deposition: { file } };
  return { revision: 1, categories: [...held.filter(category => category.categoryId !== categoryId), filled] };
}
@Injectable()
export class RcTransportService {
  private readonly logger = new Logger(RcTransportService.name);
  constructor(@InjectModel(RcWorkbook.name) private readonly workbooks: Model<RcWorkbookDocument>,
    private readonly projects: ProjectsService, private readonly roles: WorkbookRolesService, private readonly documents: RcDocumentsService,
    private readonly linkedSources: RcLinkedSourcesService) {}
  private async load(id: string, baseRevision: number, actor: Actor) {
    const doc = await this.workbooks.findOne({ workbookId: id }).exec();
    if (!doc) throw new NotFoundException("RC workbook not found");
    await this.projects.resolveAccess(doc.projectId, actor);
    const mef = doc.mef as RadiologicalConsequenceAnalysis;
    const inputs = mef.atmosphericTransportAndDispersion.transportInputs;
    if (!(await this.roles.canAuthor(id, actor.username))) throw new ForbiddenException("Only preparers can edit the atmospheric dispersion inputs");
    if (!["DRAFT", "REVISION_REQUIRED"].includes(mef.workflowState ?? "DRAFT")) throw new ForbiddenException("The atmospheric dispersion inputs are locked during review and approval");
    if ((inputs?.revision ?? 0) !== baseRevision) throw new ConflictException("The atmospheric dispersion inputs changed. Reload before saving");
    return { doc, mef, inputs };
  }
  private async source(loaded: Awaited<ReturnType<RcTransportService["load"]>>, categoryId: string): Promise<RcSourceTermValues | undefined> {
    const saved = loaded.mef.releaseCategoryToConsequence.releaseCategoryInputs.some(category => category.releaseCategory === categoryId);
    const listedByLink = (loaded.mef.linkedWorkbooks?.ES ?? "").length > 0 && categoryId.trim().length > 0;
    if (!saved && !listedByLink) throw new NotFoundException("Release category not found");
    const view = await this.linkedSources.viewFor(loaded.mef, loaded.doc.projectId, categoryId);
    return view.releaseCategoryToConsequence.releaseCategoryInputs.find(category => category.releaseCategory === categoryId)?.sourceTerm?.values;
  }
  private async persist(loaded: Awaited<ReturnType<RcTransportService["load"]>>, inputs: RcTransportInputs) {
    const { doc, mef } = loaded;
    const parsed = RcTransportInputsSchema.safeParse({ ...inputs, revision: doc.__v + 1 });
    if (!parsed.success) throw new BadRequestException(reason(parsed.error));
    const saved = await this.workbooks.updateOne({ _id: doc._id, __v: doc.__v }, { $set: { mef: JSON.parse(JSON.stringify({ ...mef,
      atmosphericTransportAndDispersion: { ...mef.atmosphericTransportAndDispersion, transportInputs: parsed.data },
    })) }, $inc: { __v: 1 } }).exec();
    if (!saved.modifiedCount) throw new ConflictException("The workbook changed. Reload before saving the atmospheric dispersion inputs");
    return parsed.data;
  }
  async save(id: string, body: unknown, actor: Actor) {
    const parsed = saveBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException(reason(parsed.error));
    const { baseRevision, categoryId, settings } = parsed.data;
    const loaded = await this.load(id, baseRevision, actor), source = await this.source(loaded, categoryId), groups = source?.groups ?? [];
    if (settings.groupVelocities.some(entry => !groups.some(group => group.id === entry.groupId && group.name === entry.name)))
      throw new BadRequestException("The chemical groups of Step 01 changed. Reload the workbook");
    const groupVelocities = source === undefined ? [] : settings.groupVelocities.filter(entry => !nobleGasGroup(source, entry.groupId));
    const held = heldCategories(loaded.inputs), previous = held.find(category => category.categoryId === categoryId);
    const next: RcTransportCategory = { categoryId, settings: { decayMode: settings.decayMode, groupVelocities }, deposition: previous?.deposition };
    return this.persist(loaded, { revision: 1, categories: [...held.filter(category => category.categoryId !== categoryId), next] });
  }
  async importFile(id: string, baseRevision: number, categoryId: string, file: { buffer: Buffer; originalname: string }, actor: Actor) {
    const loaded = await this.load(id, baseRevision, actor), source = await this.source(loaded, categoryId);
    if (!file.buffer.length || file.buffer.length > RC_DEPOSITION_FILE_BYTES) throw new BadRequestException("Choose a nonempty text file up to 12 MB");
    if (source === undefined) throw new BadRequestException("This release category has no chemical groups. Add them in Step 01");
    let data: RcDepositionData;
    try { data = parseRcDeposition(decodeRcText(file.buffer)); }
    catch (error) { throw new BadRequestException(reason(error)); }
    if (!depositionMatchesSource(data, source)) throw new BadRequestException("The chemical groups of the file differ from the chemical groups of Step 01");
    const filename = baseName(file.originalname).slice(0, 255) || "deposition-input.txt";
    const original = await this.documents.upload(id, { buffer: file.buffer, originalName: filename, size: file.buffer.length, mimeType: "text/plain" }, actor, false, false, false, true);
    const metadata = { documentId: original.documentId, filename, size: file.buffer.length, uploadedAt: original.uploadedAt, sha256: createHash("sha256").update(file.buffer).digest("hex") };
    try { return await this.persist(loaded, rcTransportWithFile(loaded.inputs, categoryId, fileGroupVelocities(source, data), metadata)); }
    catch (error) {
      try { await this.documents.discardUnlinkedInputOriginal(id, original.documentId); } catch { this.logger.warn(`Could not clean up unsuccessful deposition import ${original.documentId}`); }
      throw error;
    }
  }
}
