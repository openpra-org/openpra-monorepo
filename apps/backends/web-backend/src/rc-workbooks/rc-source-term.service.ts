import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { createHash } from "crypto";
import { z } from "zod";
import type { ReleaseCategoryInputs, RadiologicalConsequenceAnalysis, RcSourceTermImport } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcSourceTerm, RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { RcGroupVelocity, RcTransportInputs } from "interfaces-mef-types/rc/transport";
import { RcSourceTermValuesSchema } from "interfaces-mef-types/zod/rc/source-term";
import { RcTransportInputsSchema } from "interfaces-mef-types/zod/rc/transport";
import { rcSourceWithoutLink } from "interfaces-shared-types/rc-workbooks/linked-data";
import { decodeRcText, parseRcSource } from "interfaces-shared-types/rc-workbooks/source-term-parser";
import { withSourceTermSummary } from "interfaces-shared-types/rc-workbooks/source-term-summary";
import { ProjectsService } from "../projects/projects.service";
import { WorkbookRolesService } from "../workbooks/workbook-roles.service";
import { RcWorkbook, type RcWorkbookDocument } from "./rc-workbook.schema";
import { RcDocumentsService } from "./rc-documents.service";
import { rcDepositionFileVelocities, rcTransportWithFile } from "./rc-transport.service";

const revisionSchema = z.number().int().nonnegative();
interface Actor { username: string }

@Injectable()
export class RcSourceTermService {
  private readonly logger = new Logger(RcSourceTermService.name);
  constructor(
    @InjectModel(RcWorkbook.name) private readonly workbooks: Model<RcWorkbookDocument>,
    private readonly projects: ProjectsService,
    private readonly roles: WorkbookRolesService,
    private readonly documents: RcDocumentsService,
  ) {}

  private async load(workbookId: string, categoryId: string, baseRevision: unknown, actor: Actor) {
    if (!revisionSchema.safeParse(baseRevision).success) throw new BadRequestException("A source-term revision is required");
    const doc = await this.workbooks.findOne({ workbookId }).exec();
    if (!doc) throw new NotFoundException("RC workbook not found");
    await this.projects.resolveAccess(doc.projectId, actor);
    if (!(await this.roles.canAuthor(workbookId, actor.username)))
      throw new ForbiddenException("Only preparers can edit source terms");
    const mef = doc.mef as RadiologicalConsequenceAnalysis;
    if (!["DRAFT", "REVISION_REQUIRED"].includes(mef.workflowState ?? "DRAFT"))
      throw new ForbiddenException("Source terms are locked during review and approval");
    const saved = mef.releaseCategoryToConsequence.releaseCategoryInputs.find((c) => c.releaseCategory === categoryId);
    const listedByLink = (mef.linkedWorkbooks?.ES ?? "").length > 0 && categoryId.trim().length > 0;
    if (!saved && !listedByLink) throw new NotFoundException("Save the release category before importing its source term");
    const category: ReleaseCategoryInputs = saved ?? { releaseCategory: categoryId, releaseCharacteristics: {} };
    if ((category.sourceTerm?.revision ?? 0) !== baseRevision)
      throw new ConflictException("This source term changed. Reload the workbook before saving");
    return { doc, mef, category };
  }

  private async persist(loaded: Awaited<ReturnType<RcSourceTermService["load"]>>, sourceTerm: RcSourceTerm, transportInputs?: RcTransportInputs): Promise<ReleaseCategoryInputs> {
    const { doc, mef, category } = loaded;
    const next = withSourceTermSummary({ ...category, sourceTerm });
    const categories = mef.releaseCategoryToConsequence.releaseCategoryInputs;
    const nextMef = { ...mef, releaseCategoryToConsequence: { ...mef.releaseCategoryToConsequence,
      releaseCategoryAndSourceTermReviewed: false,
      releaseCategoryInputs: categories.some((c) => c.releaseCategory === category.releaseCategory)
        ? categories.map((c) => c.releaseCategory === category.releaseCategory ? next : c)
        : [...categories, next],
    }, ...(transportInputs === undefined ? {} : { atmosphericTransportAndDispersion: { ...mef.atmosphericTransportAndDispersion, transportInputs } }) };
    // Mixed Mongo fields otherwise turn undefined optional quantities into null.
    const saved = await this.workbooks.updateOne({ _id: doc._id, __v: doc.__v }, {
      $set: { mef: JSON.parse(JSON.stringify(nextMef)) }, $inc: { __v: 1 },
    }).exec();
    if (!saved.modifiedCount) throw new ConflictException("The workbook changed. Reload before saving this source term");
    return next;
  }

  async importFile(workbookId: string, categoryId: string, baseRevision: unknown,
    file: { buffer: Buffer; originalname: string }, actor: Actor): Promise<RcSourceTermImport> {
    const loaded = await this.load(workbookId, categoryId, baseRevision, actor);
    if (!file.buffer.length || file.buffer.length > 2 * 1024 * 1024) throw new BadRequestException("Choose a nonempty source-term text file up to 2 MB");
    let values: RcSourceTermValues;
    let velocities: RcGroupVelocity[] | undefined;
    try {
      const text = decodeRcText(file.buffer);
      values = parseRcSource(text);
      velocities = rcDepositionFileVelocities(text, values);
    }
    catch (error) {
      const reason = error instanceof z.ZodError ? error.issues.slice(0, 4).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
        : error instanceof Error ? error.message : "Invalid source-term file";
      throw new BadRequestException(reason);
    }
    const filename = file.originalname.replace(/^.*[\\/]/, "").slice(0, 255) || "source-term.inp";
    const original = await this.documents.upload(workbookId, {
      buffer: file.buffer, originalName: filename, size: file.buffer.length, mimeType: "text/plain",
    }, actor, true, false, false, velocities !== undefined);
    const originalFile = { documentId: original.documentId, filename, size: file.buffer.length,
      uploadedAt: original.uploadedAt, sha256: createHash("sha256").update(file.buffer).digest("hex") };
    const filled = velocities === undefined ? undefined : RcTransportInputsSchema.safeParse({
      ...rcTransportWithFile(loaded.mef.atmosphericTransportAndDispersion.transportInputs, categoryId, velocities, originalFile), revision: loaded.doc.__v + 1 });
    const transportInputs = filled?.success ? filled.data : undefined;
    try {
      const category = await this.persist(loaded, { revision: loaded.doc.__v + 1, values, originalFile }, transportInputs);
      return { category, transportInputs };
    } catch (error) {
      try { await this.documents.discardUnlinkedSourceOriginal(workbookId, original.documentId); }
      catch { this.logger.warn(`Could not clean up unsuccessful source import ${original.documentId}`); }
      throw error;
    }
  }

  async save(workbookId: string, categoryId: string, body: unknown, actor: Actor): Promise<ReleaseCategoryInputs> {
    const parsed = z.object({ baseRevision: revisionSchema, values: RcSourceTermValuesSchema }).strict().safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    const loaded = await this.load(workbookId, categoryId, parsed.data.baseRevision, actor);
    const held = loaded.category.sourceTerm;
    return this.persist(loaded, { ...(held === undefined ? {} : rcSourceWithoutLink(held)), revision: loaded.doc.__v + 1, values: parsed.data.values });
  }
}
