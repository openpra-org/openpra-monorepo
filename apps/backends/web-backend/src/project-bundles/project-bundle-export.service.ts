import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { createHash, randomUUID } from "crypto";
import { createWriteStream } from "fs";
import { rm, stat } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { Readable, Transform, type TransformCallback } from "stream";
import { pipeline } from "stream/promises";
import { ZipFile } from "yazl";
import rootPackage from "../../../../../package.json";
import { ProjectsService } from "../projects/projects.service";
import { Workbook, type WorkbookDocument } from "../workbooks/workbook.schema";
import { WorkbookElementRegistry } from "../workbooks/workbook-element-registry";
import { WorkbookDocumentRegistry } from "../workbooks/workbook-document-registry";
import { knownWorkbookStatus } from "../workbooks/workbook-status";
import { AnalysisRunRecord, type AnalysisRunRecordDocument } from "../newly-developed-methods/shared/analysis-run-record.schema";
import { RcConsequenceRunRecord, type RcConsequenceRunDocument } from "../rc-workbooks/rc-consequence-run.schema";
import {
  FINISHED_RUN_STATUSES,
  MANIFEST_PATH,
  PROJECT_BUNDLE_FORMAT,
  PROJECT_BUNDLE_FORMAT_VERSION,
  PROJECT_PATH,
  workbookFolder,
  workbookPath,
  type BundleDocument,
  type BundleFile,
  type BundleManifest,
  type BundleProject,
  type BundleRun,
  type BundleWorkbook,
  type ProjectBundleOptions,
} from "./project-bundle-manifest";

interface ActingUser {
  username: string;
}

interface ExportedProjectBundle {
  path: string;
  size: number;
  filename: string;
}

type AddEntry = (path: string, open: () => Promise<Readable>) => void;

const FINISHED = new Set<string>(FINISHED_RUN_STATUSES);
const UNSAFE_NAME_CHARACTERS = new Set(["/", "\\", ":", "*", "?", "\"", "<", ">", "|"]);
const OMITTED_RECORD_KEYS = new Set(["_id", "modelPayloadReferences"]);

function safeName(name: string, fallback: string): string {
  const cleaned = Array.from(name)
    .map((character) => (UNSAFE_NAME_CHARACTERS.has(character) || character.charCodeAt(0) < 32 ? "_" : character))
    .join("")
    .trim();
  if (cleaned.length === 0) return fallback;
  return cleaned.startsWith(".") ? `${fallback}${cleaned}` : cleaned;
}

function textStream(text: string): Readable {
  return Readable.from([Buffer.from(text, "utf8")], { objectMode: false });
}

function measured(zip: ZipFile, path: string, input: Readable, files: BundleFile[]): Transform {
  const hash = createHash("sha256");
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
      hash.update(chunk);
      size += chunk.length;
      done(null, chunk);
    },
    flush(done: TransformCallback): void {
      files.push({ path, size, sha256: hash.digest("hex") });
      done();
    },
  });
  input.on("error", (error: Error) => {
    zip.emit("error", error);
  });
  return input.pipe(meter);
}

@Injectable()
export class ProjectBundleExportService {
  constructor(
    @InjectModel(Workbook.name) private readonly workbookModel: Model<WorkbookDocument>,
    @InjectModel(AnalysisRunRecord.name) private readonly analysisRunModel: Model<AnalysisRunRecordDocument>,
    @InjectModel(RcConsequenceRunRecord.name) private readonly consequenceRunModel: Model<RcConsequenceRunDocument>,
    private readonly projectsService: ProjectsService,
    private readonly elementRegistry: WorkbookElementRegistry,
    private readonly documentRegistry: WorkbookDocumentRegistry,
  ) {}

  async exportBundle(projectId: string, options: ProjectBundleOptions, acting: ActingUser): Promise<ExportedProjectBundle> {
    const { doc: project, role } = await this.projectsService.resolveAccess(projectId, acting);
    if (role !== "owner") throw new ForbiddenException("Only the project owner can export this project");
    const workbooks = await this.workbookModel.find({ projectId }).sort({ createdAt: 1 }).exec();
    const target = join(tmpdir(), `openpra-project-${randomUUID()}.zip`);
    const zip = new ZipFile();
    const files: BundleFile[] = [];
    const sink = createWriteStream(target);
    const written = pipeline(zip.outputStream, sink);
    const failed = new Promise<void>((_resolve, reject) => {
      zip.on("error", reject);
    });
    const add: AddEntry = (path, open) => {
      zip.addReadStreamLazy(path, (callback) => {
        open().then(
          (input) => {
            callback(null, measured(zip, path, input, files));
          },
          (error: Error) => {
            zip.emit("error", error);
          },
        );
      });
    };
    try {
      for (const workbook of workbooks) await this.addWorkbook(add, workbook, options);
      const bundleProject: BundleProject = {
        id: String(project._id),
        name: project.name,
        mode: project.mode,
        pageLayout: project.pageLayout ?? "modern",
        workbookIds: workbooks.map((workbook) => String(workbook._id)),
      };
      add(PROJECT_PATH, async () => textStream(JSON.stringify(bundleProject)));
      zip.addReadStreamLazy(MANIFEST_PATH, (callback) => {
        const manifest: BundleManifest = {
          format: PROJECT_BUNDLE_FORMAT,
          formatVersion: PROJECT_BUNDLE_FORMAT_VERSION,
          application: { name: "OpenPRA", version: rootPackage.version },
          exportedAt: new Date().toISOString(),
          includes: { documents: options.documents, analysisRuns: options.analysisRuns },
          files,
        };
        callback(null, textStream(JSON.stringify(manifest)));
      });
      zip.end();
      await Promise.race([written, failed]);
      const { size } = await stat(target);
      return { path: target, size, filename: `${safeName(project.name, "project")}.openpra.zip` };
    } catch (error) {
      sink.destroy();
      await written.catch(() => undefined);
      await rm(target, { force: true });
      throw error;
    }
  }

  private async addWorkbook(add: AddEntry, workbook: WorkbookDocument, options: ProjectBundleOptions): Promise<void> {
    const workbookId = String(workbook._id);
    const folder = workbookFolder(workbookId);
    const store = this.documentRegistry.tryGet(workbook.elementCode);
    const stored = store === undefined ? [] : await store.bundleFiles(workbookId);
    const documents: BundleDocument[] = stored.map((file) => ({
      ...file,
      path: options.documents ? `${folder}/documents/${file.documentId}/${safeName(file.filename, "file")}` : null,
    }));
    const analysisRuns = await this.analysisRunModel
      .find({ "owner.workbookId": workbookId }, { id: 1, batchId: 1, status: 1 })
      .sort({ requestedAt: 1 })
      .lean()
      .exec();
    const consequenceRuns = await this.consequenceRunModel.find({ workbookId }, { id: 1, status: 1 }).sort({ sequence: 1 }).lean().exec();
    const runPath = (id: string, status: string): string | null => (options.analysisRuns && FINISHED.has(status) ? `${folder}/runs/${id}.json` : null);
    const runs: BundleRun[] = [
      ...analysisRuns.map((run): BundleRun => ({ id: run.id, kind: "analysis", batchId: run.batchId ?? null, path: runPath(run.id, run.status) })),
      ...consequenceRuns.map((run): BundleRun => ({ id: run.id, kind: "consequence", batchId: null, path: runPath(run.id, run.status) })),
    ];
    const entry: BundleWorkbook = {
      id: workbookId,
      elementCode: workbook.elementCode,
      name: workbook.name,
      status: knownWorkbookStatus(workbook.status),
      version: workbook.version ?? 1,
      model: `${folder}/model.json`,
      documents,
      runs,
    };
    add(workbookPath(workbookId), async () => textStream(JSON.stringify(entry)));
    add(entry.model, async () => textStream(await this.modelText(workbook.elementCode, workbookId)));
    for (const document of documents) {
      if (store === undefined || document.path === null) continue;
      add(document.path, () => store.readBundleFile(workbookId, document.documentId));
    }
    for (const run of runs) {
      if (run.path === null) continue;
      add(run.path, async () => textStream(await this.runText(run)));
    }
  }

  private async modelText(elementCode: string, workbookId: string): Promise<string> {
    const adapter = this.elementRegistry.tryGet(elementCode);
    const loaded = adapter === undefined ? null : await adapter.load(workbookId);
    return JSON.stringify(loaded === null ? null : loaded.mef);
  }

  private async runText(run: BundleRun): Promise<string> {
    const record = run.kind === "analysis"
      ? await this.analysisRunModel.findOne({ id: run.id }).select("+sampleVectors").lean().exec()
      : await this.consequenceRunModel.findOne({ id: run.id }).lean().exec();
    if (record === null) throw new NotFoundException(`Run ${run.id} was not found`);
    return JSON.stringify(Object.fromEntries(Object.entries(record).filter(([key]) => !OMITTED_RECORD_KEYS.has(key))));
  }
}
