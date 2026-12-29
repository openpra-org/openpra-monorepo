import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { createHash } from "crypto";
import { z } from "zod";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcSiteReceptors } from "interfaces-mef-types/rc/site-receptors";
import { RcReceptorDistancesSchema, RcSiteSettingsSchema } from "interfaces-mef-types/zod/rc/site-receptors";
import { decodeRcText } from "interfaces-shared-types/rc-workbooks/source-term-parser";
import { parseRcReceptorDistances } from "interfaces-shared-types/rc-workbooks/site-receptor-parser";
import { ProjectsService } from "../projects/projects.service";
import { WorkbookRolesService } from "../workbooks/workbook-roles.service";
import { RcWorkbook, type RcWorkbookDocument } from "./rc-workbook.schema";
import { RcDocumentsService } from "./rc-documents.service";

interface Actor { username: string }
const revision = z.number().int().nonnegative();
const settingsOf = (site: RcSiteReceptors | undefined): RcSiteReceptors["settings"] => ({ receptorHeightMetres: site?.settings.receptorHeightMetres, boundaryDistanceMetres: site?.settings.boundaryDistanceMetres });
@Injectable()
export class RcSiteReceptorsService {
  private readonly logger = new Logger(RcSiteReceptorsService.name);
  constructor(@InjectModel(RcWorkbook.name) private readonly workbooks: Model<RcWorkbookDocument>,
    private readonly projects: ProjectsService, private readonly roles: WorkbookRolesService, private readonly documents: RcDocumentsService) {}
  private async load(id: string, baseRevision: unknown, actor: Actor, write = true) {
    const doc = await this.workbooks.findOne({ workbookId: id }).exec();
    if (!doc) throw new NotFoundException("RC workbook not found");
    await this.projects.resolveAccess(doc.projectId, actor);
    const mef = doc.mef as RadiologicalConsequenceAnalysis;
    const site = mef.protectiveActionParameters.siteAndReceptors;
    if (write) {
      if (!(await this.roles.canAuthor(id, actor.username))) throw new ForbiddenException("Only preparers can edit site and receptor inputs");
      if (!["DRAFT", "REVISION_REQUIRED"].includes(mef.workflowState ?? "DRAFT")) throw new ForbiddenException("Site inputs are locked during review and approval");
      if (!revision.safeParse(baseRevision).success) throw new BadRequestException("A site-input revision is required");
      if ((site?.revision ?? 0) !== baseRevision) throw new ConflictException("Site inputs changed. Reload before saving");
    }
    return { doc, mef, site };
  }
  private async persist(loaded: Awaited<ReturnType<RcSiteReceptorsService["load"]>>, site: RcSiteReceptors) {
    const { doc, mef } = loaded;
    const next = { ...site, revision: doc.__v + 1 };
    const saved = await this.workbooks.updateOne({ _id: doc._id, __v: doc.__v }, { $set: { mef: JSON.parse(JSON.stringify({ ...mef,
      protectiveActionParameters: { ...mef.protectiveActionParameters, siteAndReceptors: next },
    })) }, $inc: { __v: 1 } }).exec();
    if (!saved.modifiedCount) throw new ConflictException("The workbook changed. Reload before saving site inputs");
    return next;
  }
  async importFile(id: string, baseRevision: number, file: { buffer: Buffer; originalname: string }, actor: Actor) {
    const loaded = await this.load(id, baseRevision, actor);
    if (!file.buffer.length || file.buffer.length > 5 * 1024 * 1024) throw new BadRequestException("Choose a nonempty text file up to 5 MB");
    let distancesMetres: number[];
    try { distancesMetres = parseRcReceptorDistances(decodeRcText(file.buffer)); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : "Invalid site file"); }
    const filename = file.originalname.replace(/^.*[\\/]/, "").slice(0, 255) || "site-input.txt";
    const original = await this.documents.upload(id, { buffer: file.buffer, originalName: filename, size: file.buffer.length, mimeType: "text/plain" }, actor, false, true);
    const metadata = { documentId: original.documentId, filename, size: file.buffer.length, uploadedAt: original.uploadedAt, sha256: createHash("sha256").update(file.buffer).digest("hex") };
    try { return await this.persist(loaded, { revision: 1, settings: settingsOf(loaded.site), distancesMetres, siteFile: metadata }); }
    catch (error) {
      try { await this.documents.discardUnlinkedInputOriginal(id, original.documentId); } catch { this.logger.warn(`Could not clean up unsuccessful site import ${original.documentId}`); }
      throw error;
    }
  }
  async save(id: string, body: unknown, actor: Actor) {
    const parsed = z.object({ baseRevision: revision, settings: RcSiteSettingsSchema, distancesMetres: RcReceptorDistancesSchema }).strict().safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map(i => i.message).join("; "));
    const loaded = await this.load(id, parsed.data.baseRevision, actor);
    return this.persist(loaded, { revision: 1, settings: parsed.data.settings, distancesMetres: parsed.data.distancesMetres, siteFile: loaded.site?.siteFile });
  }
  async original(id: string, documentId: string, actor: Actor) {
    const bytes = await this.documents.readSiteInput(id, documentId, actor);
    return { text: decodeRcText(bytes) };
  }
}
