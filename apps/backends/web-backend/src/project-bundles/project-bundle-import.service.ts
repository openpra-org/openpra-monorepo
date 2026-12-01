import { BadRequestException, HttpException, Injectable, Logger, NotFoundException, Optional } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Types } from "mongoose";
import { constants } from "buffer";
import { createHash, randomUUID } from "crypto";
import { buffer } from "stream/consumers";
import { fromBufferPromise, type Entry, type ZipFile } from "yauzl";
import { z } from "zod";
import type { Project as ProjectDto } from "interfaces-shared-types";
import { ProjectsService } from "../projects/projects.service";
import { User, type UserDocument } from "../users/user.schema";
import { Workbook, type WorkbookDocument } from "../workbooks/workbook.schema";
import { WorkbookRole, type WorkbookRoleDocument } from "../workbooks/workbook-role.schema";
import { WorkbookRolesService } from "../workbooks/workbook-roles.service";
import { WorkbookElementRegistry } from "../workbooks/workbook-element-registry";
import { WorkbookDocumentRegistry } from "../workbooks/workbook-document-registry";
import { AnalyticsService } from "../analytics/analytics.service";
import { AnalysisRunRecord, type AnalysisRunRecordDocument } from "../newly-developed-methods/shared/analysis-run-record.schema";
import { RcConsequenceRunRecord, type RcConsequenceRunDocument } from "../rc-workbooks/rc-consequence-run.schema";
import { BundleIdMap } from "./project-bundle-ids";
import {
  BundleHeaderSchema,
  BundleManifestSchema,
  BundleProjectSchema,
  BundleWorkbookSchema,
  FINISHED_RUN_STATUSES,
  MANIFEST_PATH,
  PROJECT_BUNDLE_FORMAT,
  PROJECT_BUNDLE_FORMAT_VERSION,
  PROJECT_PATH,
  workbookPath,
  type BundleManifest,
  type BundleProject,
  type BundleWorkbook,
} from "./project-bundle-manifest";

interface ActingUser {
  username: string;
}

interface ImportOwner {
  id: string;
  username: string;
  fullName: string;
}

interface ImportPlan {
  project: BundleProject;
  workbooks: BundleWorkbook[];
}

interface ImportedWorkbook {
  workbookId: string;
  elementCode: string;
}

interface ImportProgress {
  workbooks: ImportedWorkbook[];
  analysisRunIds: string[];
  consequenceRunIds: string[];
}

const NOT_A_BUNDLE = "This file is not an OpenPRA project bundle.";
const IMPORT_NOTE = "Imported from a project bundle";
const FINISHED = new Set<string>(FINISHED_RUN_STATUSES);
const OMITTED_RECORD_KEYS = new Set(["_id", "modelPayloadReferences"]);

const JsonSchema = z.json();
type JsonValue = z.infer<typeof JsonSchema>;

const BundleModelSchema = z.looseObject({ workflowHistory: z.array(JsonSchema).optional() });
type BundleModel = z.infer<typeof BundleModelSchema>;

const AnalysisRunFileSchema = z.looseObject({ id: z.string(), status: z.string(), owner: z.looseObject({ workbookId: z.string() }) });
const ConsequenceRunFileSchema = z.looseObject({ id: z.string(), status: z.string(), workbookId: z.string() });
const SchemaIssuesSchema = z.array(z.looseObject({ path: z.array(z.union([z.string(), z.number()])), message: z.string() }));

function invalidBundle(message: string): BadRequestException {
  return new BadRequestException(message);
}

function parseJsonValue(text: string, path: string): JsonValue {
  try {
    return JSON.parse(text);
  } catch {
    throw invalidBundle(`${path} is not valid JSON.`);
  }
}

function readableReason(message: string): string {
  const start = message.indexOf("[");
  if (start < 0) return message;
  let issues: JsonValue;
  try {
    issues = JSON.parse(message.slice(start));
  } catch {
    return message;
  }
  const parsed = SchemaIssuesSchema.safeParse(issues);
  if (!parsed.success || parsed.data.length === 0) return message;
  const [first] = parsed.data;
  const where = first.path.length === 0 ? "The model" : first.path.join(".");
  const more = parsed.data.length > 1 ? ` (${parsed.data.length - 1} more problems)` : "";
  return `${where}: ${first.message}${more}.`;
}

function parseBundleFile<T extends z.ZodType>(schema: T, text: string, path: string): z.output<T> {
  const parsed = schema.safeParse(parseJsonValue(text, path));
  if (!parsed.success) throw invalidBundle(`${path} does not match the bundle format. ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

function closedHistory(history: JsonValue[], at: string): JsonValue[] {
  const last = history[history.length - 1];
  if (typeof last !== "object" || last === null || Array.isArray(last) || last["exitedAt"] !== undefined) return history;
  return [...history.slice(0, -1), { ...last, exitedAt: at }];
}

function draftModel(model: BundleModel, actor: string, at: string): BundleModel {
  const entry: JsonValue = { state: "DRAFT", enteredAt: at, actor, note: IMPORT_NOTE };
  return { ...model, workflowState: "DRAFT", workflowHistory: [...closedHistory(model.workflowHistory ?? [], at), entry] };
}

function portableRecord<T extends object>(record: T): Record<string, T[keyof T]> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !OMITTED_RECORD_KEYS.has(key)));
}

class BundleReader {
  private constructor(
    private readonly zip: ZipFile,
    private readonly entries: Map<string, Entry>,
  ) {}

  static async open(content: Buffer): Promise<BundleReader> {
    const zip = await fromBufferPromise(content, { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true }).catch(() => {
      throw invalidBundle(NOT_A_BUNDLE);
    });
    const entries = new Map<string, Entry>();
    try {
      for await (const entry of zip.eachEntry()) {
        if (entry.fileName.endsWith("/")) continue;
        if (entries.has(entry.fileName) || entry.isEncrypted()) throw invalidBundle(NOT_A_BUNDLE);
        entries.set(entry.fileName, entry);
      }
    } catch (error) {
      zip.close();
      throw error instanceof HttpException ? error : invalidBundle(NOT_A_BUNDLE);
    }
    return new BundleReader(zip, entries);
  }

  has(path: string): boolean {
    return this.entries.has(path);
  }

  size(path: string): number {
    return this.entry(path).uncompressedSize;
  }

  async read(path: string): Promise<Buffer> {
    return buffer(await this.zip.openReadStreamPromise(this.entry(path)));
  }

  async readText(path: string): Promise<string> {
    if (this.size(path) > constants.MAX_STRING_LENGTH) throw invalidBundle(`${path} is too large to read.`);
    return (await this.read(path)).toString("utf8");
  }

  async verify(manifest: BundleManifest): Promise<void> {
    const listed = new Set<string>();
    for (const file of manifest.files) {
      if (listed.has(file.path)) throw invalidBundle(`The manifest lists ${file.path} twice.`);
      listed.add(file.path);
      if (!this.has(file.path)) throw invalidBundle(`The bundle is missing ${file.path}.`);
      if (this.size(file.path) !== file.size || (await this.digest(file.path)) !== file.sha256) {
        throw invalidBundle(`${file.path} does not match its checksum, so the bundle is damaged.`);
      }
    }
    for (const path of this.entries.keys()) {
      if (path !== MANIFEST_PATH && !listed.has(path)) throw invalidBundle(`${path} is not listed in the manifest.`);
    }
  }

  close(): void {
    this.zip.close();
  }

  private entry(path: string): Entry {
    const entry = this.entries.get(path);
    if (entry === undefined) throw invalidBundle(`The bundle is missing ${path}.`);
    return entry;
  }

  private async digest(path: string): Promise<string> {
    const stream = await this.zip.openReadStreamPromise(this.entry(path));
    const hash = createHash("sha256");
    await new Promise<void>((resolve, reject) => {
      stream.on("data", (chunk: Buffer) => {
        hash.update(chunk);
      });
      stream.on("end", resolve);
      stream.on("error", reject);
    });
    return hash.digest("hex");
  }
}

@Injectable()
export class ProjectBundleImportService {
  private readonly logger = new Logger(ProjectBundleImportService.name);

  constructor(
    @InjectModel(Workbook.name) private readonly workbookModel: Model<WorkbookDocument>,
    @InjectModel(WorkbookRole.name) private readonly roleModel: Model<WorkbookRoleDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(AnalysisRunRecord.name) private readonly analysisRunModel: Model<AnalysisRunRecordDocument>,
    @InjectModel(RcConsequenceRunRecord.name) private readonly consequenceRunModel: Model<RcConsequenceRunDocument>,
    private readonly projectsService: ProjectsService,
    private readonly rolesService: WorkbookRolesService,
    private readonly elementRegistry: WorkbookElementRegistry,
    private readonly documentRegistry: WorkbookDocumentRegistry,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  async importBundle(content: Buffer, acting: ActingUser): Promise<ProjectDto> {
    const user = await this.userModel.findOne({ username: acting.username }).lean();
    if (!user) throw new NotFoundException("Acting user not found");
    const owner: ImportOwner = { id: String(user._id), username: user.username, fullName: user.fullName };
    const reader = await BundleReader.open(content);
    try {
      const plan = await this.readPlan(reader);
      const ids = this.idMap(plan);
      const project = await this.write(reader, plan, ids, owner, acting);
      await this.recordWorkbooks(plan, ids, owner);
      return project;
    } finally {
      reader.close();
    }
  }

  private async readPlan(reader: BundleReader): Promise<ImportPlan> {
    if (!reader.has(MANIFEST_PATH)) throw invalidBundle(NOT_A_BUNDLE);
    const manifestText = await reader.readText(MANIFEST_PATH);
    const header = BundleHeaderSchema.safeParse(parseJsonValue(manifestText, MANIFEST_PATH));
    if (!header.success || header.data.format !== PROJECT_BUNDLE_FORMAT) throw invalidBundle(NOT_A_BUNDLE);
    if (header.data.formatVersion > PROJECT_BUNDLE_FORMAT_VERSION) {
      throw invalidBundle(`This bundle uses format ${header.data.formatVersion} from a newer version of OpenPRA. This server reads format ${PROJECT_BUNDLE_FORMAT_VERSION}.`);
    }
    const manifest = parseBundleFile(BundleManifestSchema, manifestText, MANIFEST_PATH);
    await reader.verify(manifest);
    const project = parseBundleFile(BundleProjectSchema, await reader.readText(PROJECT_PATH), PROJECT_PATH);
    const seen = new Set<string>([project.id]);
    const claim = (id: string): void => {
      if (seen.has(id)) throw invalidBundle(`The bundle uses the id ${id} twice.`);
      seen.add(id);
    };
    const workbooks: BundleWorkbook[] = [];
    for (const workbookId of project.workbookIds) {
      const path = workbookPath(workbookId);
      const workbook = parseBundleFile(BundleWorkbookSchema, await reader.readText(path), path);
      if (workbook.id !== workbookId) throw invalidBundle(`${path} describes another workbook.`);
      if (this.elementRegistry.tryGet(workbook.elementCode) === undefined) {
        throw invalidBundle(`The bundle has a workbook for element ${workbook.elementCode}, which this server does not have.`);
      }
      if (!reader.has(workbook.model)) throw invalidBundle(`The bundle is missing ${workbook.model}.`);
      claim(workbook.id);
      this.checkDocuments(reader, workbook);
      for (const document of workbook.documents) claim(document.documentId);
      for (const run of workbook.runs) {
        if (run.path !== null && !reader.has(run.path)) throw invalidBundle(`The bundle is missing ${run.path}.`);
        claim(run.id);
      }
      workbooks.push(workbook);
    }
    return { project, workbooks };
  }

  private checkDocuments(reader: BundleReader, workbook: BundleWorkbook): void {
    const store = this.documentRegistry.tryGet(workbook.elementCode);
    for (const document of workbook.documents) {
      if (document.path === null) continue;
      if (store === undefined) throw invalidBundle(`The ${workbook.elementCode} workbook "${workbook.name}" has documents, but that element cannot hold documents.`);
      if (!reader.has(document.path)) throw invalidBundle(`The bundle is missing ${document.path}.`);
      if (document.size > store.maxBytes || reader.size(document.path) !== document.size) {
        throw invalidBundle(`The document "${document.filename}" in "${workbook.name}" does not fit the document limits.`);
      }
    }
  }

  private idMap(plan: ImportPlan): BundleIdMap {
    const ids = new BundleIdMap();
    ids.add(plan.project.id, new Types.ObjectId().toHexString());
    for (const workbook of plan.workbooks) {
      ids.add(workbook.id, new Types.ObjectId().toHexString());
      for (const document of workbook.documents) ids.add(document.documentId, randomUUID());
      for (const run of workbook.runs) {
        ids.add(run.id, randomUUID());
        if (run.batchId !== null && !ids.has(run.batchId)) ids.add(run.batchId, randomUUID());
      }
    }
    return ids;
  }

  private async write(reader: BundleReader, plan: ImportPlan, ids: BundleIdMap, owner: ImportOwner, acting: ActingUser): Promise<ProjectDto> {
    const projectId = ids.get(plan.project.id);
    const at = new Date().toISOString();
    const progress: ImportProgress = { workbooks: [], analysisRunIds: [], consequenceRunIds: [] };
    try {
      for (const workbook of plan.workbooks) {
        const workbookId = ids.get(workbook.id);
        progress.workbooks.push({ workbookId, elementCode: workbook.elementCode });
        await this.workbookModel.create({
          _id: workbookId,
          projectId,
          elementCode: workbook.elementCode,
          name: workbook.name,
          status: "draft",
          statusSynced: true,
          version: workbook.version,
          ownerUsername: owner.username,
          ownerFullName: owner.fullName,
        });
        await this.elementRegistry.get(workbook.elementCode).createBlank(workbookId, projectId, workbook.name, owner.username);
        await this.rolesService.createInitialPreparer(workbookId, owner.username);
      }
      for (const workbook of plan.workbooks) await this.writeModel(reader, workbook, ids, owner.username, at);
      for (const workbook of plan.workbooks) await this.writeDocuments(reader, workbook, ids, owner.username);
      for (const workbook of plan.workbooks) await this.writeRuns(reader, workbook, ids, progress);
      return await this.projectsService.createImportedProject(
        projectId,
        { name: plan.project.name, mode: plan.project.mode, pageLayout: plan.project.pageLayout },
        acting,
      );
    } catch (error) {
      await this.rollback(progress);
      throw error;
    }
  }

  private async writeModel(reader: BundleReader, workbook: BundleWorkbook, ids: BundleIdMap, actor: string, at: string): Promise<void> {
    const parsed = BundleModelSchema.nullable().safeParse(parseJsonValue(ids.rewrite(await reader.readText(workbook.model)), workbook.model));
    if (!parsed.success) throw invalidBundle(`${workbook.model} is not a workbook model.`);
    if (parsed.data === null) return;
    try {
      await this.elementRegistry.get(workbook.elementCode).save(ids.get(workbook.id), draftModel(parsed.data, actor, at), 1, { keepModifiedDates: true });
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      this.logger.warn(`Bundle workbook ${workbook.elementCode} "${workbook.name}" was refused. ${error.message}`);
      throw invalidBundle(`The ${workbook.elementCode} workbook "${workbook.name}" could not be imported. ${readableReason(error.message)}`);
    }
  }

  private async writeDocuments(reader: BundleReader, workbook: BundleWorkbook, ids: BundleIdMap, uploadedBy: string): Promise<void> {
    const store = this.documentRegistry.tryGet(workbook.elementCode);
    if (store === undefined) return;
    for (const document of workbook.documents) {
      if (document.path === null) continue;
      const file = { documentId: ids.get(document.documentId), filename: document.filename, mimeType: document.mimeType, size: document.size, details: document.details };
      await store.addBundleFile(ids.get(workbook.id), file, await reader.read(document.path), uploadedBy);
    }
  }

  private async writeRuns(reader: BundleReader, workbook: BundleWorkbook, ids: BundleIdMap, progress: ImportProgress): Promise<void> {
    const workbookId = ids.get(workbook.id);
    for (const run of workbook.runs) {
      if (run.path === null) continue;
      const runId = ids.get(run.id);
      const value = parseJsonValue(ids.rewrite(await reader.readText(run.path)), run.path);
      const rejected = invalidBundle(`${run.path} is not a finished run of the workbook "${workbook.name}".`);
      if (run.kind === "analysis") {
        const record = AnalysisRunFileSchema.safeParse(value);
        if (!record.success || record.data.id !== runId || record.data.owner.workbookId !== workbookId || !FINISHED.has(record.data.status)) throw rejected;
        progress.analysisRunIds.push(runId);
        await this.analysisRunModel.create(portableRecord(record.data));
      } else {
        const record = ConsequenceRunFileSchema.safeParse(value);
        if (!record.success || record.data.id !== runId || record.data.workbookId !== workbookId || !FINISHED.has(record.data.status)) throw rejected;
        progress.consequenceRunIds.push(runId);
        await this.consequenceRunModel.create(portableRecord(record.data));
      }
    }
  }

  private async rollback(progress: ImportProgress): Promise<void> {
    const workbookIds = progress.workbooks.map((workbook) => workbook.workbookId);
    for (const { workbookId, elementCode } of progress.workbooks) {
      await this.quietly(async () => {
        await this.elementRegistry.tryGet(elementCode)?.remove?.(workbookId);
      });
      await this.quietly(async () => {
        await this.documentRegistry.tryGet(elementCode)?.removeAllForWorkbook(workbookId);
      });
    }
    await this.quietly(async () => {
      await this.roleModel.deleteMany({ workbookId: { $in: workbookIds } }).exec();
    });
    await this.quietly(async () => {
      await this.workbookModel.deleteMany({ _id: { $in: workbookIds } }).exec();
    });
    await this.quietly(async () => {
      await this.analysisRunModel.deleteMany({ id: { $in: progress.analysisRunIds } }).exec();
    });
    await this.quietly(async () => {
      await this.consequenceRunModel.deleteMany({ id: { $in: progress.consequenceRunIds } }).exec();
    });
  }

  private async quietly(step: () => Promise<void>): Promise<void> {
    try {
      await step();
    } catch (error) {
      this.logger.error("Could not undo part of a failed project import", error);
    }
  }

  private async recordWorkbooks(plan: ImportPlan, ids: BundleIdMap, owner: ImportOwner): Promise<void> {
    for (const workbook of plan.workbooks) {
      try {
        await this.analytics?.recordWorkbookCreated({
          userId: owner.id,
          username: owner.username,
          projectId: ids.get(plan.project.id),
          workbookId: ids.get(workbook.id),
          technicalElement: workbook.elementCode,
          projectType: plan.project.mode,
        });
      } catch (error) {
        this.logger.error("Could not record workbook analytics", error);
      }
    }
  }
}
