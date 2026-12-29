import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { createHash, randomUUID } from "crypto";
import type { Model } from "mongoose";
import type { z } from "zod";
import type {
  RcCaseData,
  RcCaseOutputFile,
  RcCaseRecords,
  RcCaseSnapshot,
  RcCategoryResult,
  RcResultCalculation,
  RcResultProfileRow,
  RcResultStatistics,
} from "interfaces-mef-types/rc/case-records";
import type { RcConsequenceMetric } from "interfaces-mef-types/rc/metrics";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcWeatherInputs, RcWeatherRecord, RcWeatherTrial } from "interfaces-mef-types/rc/weather";
import { RcCaseRecordsSchema } from "interfaces-mef-types/zod/rc/case-records";
import { caseSnapshotMetrics, currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { rcWithoutReplacedConsequences, withRcFamilyConsequences } from "interfaces-shared-types/rc-workbooks/family-consequences";
import { rcDerivesFamilyConsequences } from "interfaces-shared-types/rc-workbooks/linked-data";
import { rcMissingRunInputs, rcMissingRunInputsText, rcRunDistances } from "interfaces-shared-types/rc-workbooks/run-inputs";
import { decodeRcText } from "interfaces-shared-types/rc-workbooks/source-term-parser";
import { weatherModel } from "interfaces-shared-types/rc-workbooks/weather";
import { parseRcWeather } from "interfaces-shared-types/rc-workbooks/weather-parser";
import { generateWeatherTrials } from "interfaces-shared-types/rc-workbooks/weather-trials";
import { ProjectsService } from "../projects/projects.service";
import { WorkbookRolesService } from "../workbooks/workbook-roles.service";
import { RcDocumentsService } from "./rc-documents.service";
import { RcLinkedSourcesService } from "./rc-linked-sources.service";
import { RcWorkbook, type RcWorkbookDocument } from "./rc-workbook.schema";

interface Actor {
  username: string;
}

interface LoadedRc {
  doc: RcWorkbookDocument;
  mef: RadiologicalConsequenceAnalysis;
  records: RcCaseRecords;
}

interface RcRunInputs {
  data: RcCaseData;
  metric: RcConsequenceMetric;
  windowSeconds: number;
  distancesMetres: number[];
  heightMetres: number;
  trials: RcWeatherTrial[];
}

interface RcRunValues {
  snapshotId: string;
  categoryId: string;
  metricId: string;
  unit: string;
  statistics: RcResultStatistics;
  profile?: RcResultProfileRow[];
  calculation: RcResultCalculation;
  version: string;
  reference: string;
  filename: string;
  outputText: string;
}

type RecordsEdit = (mef: RadiologicalConsequenceAnalysis, records: RcCaseRecords) => RadiologicalConsequenceAnalysis;

const SAVE_ATTEMPTS = 3;
const EDITABLE_STATES: readonly string[] = ["DRAFT", "REVISION_REQUIRED"];
const NO_RECORDS: RcCaseRecords = { revision: 1, snapshots: [], results: [] };

const hashOf = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

const issueText = (error: z.ZodError): string =>
  error.issues
    .slice(0, 5)
    .map((issue) => issue.message)
    .join("; ");

const withRecords = (mef: RadiologicalConsequenceAnalysis, caseRecords: RcCaseRecords): RadiologicalConsequenceAnalysis => ({
  ...mef,
  consequenceQuantification: { ...mef.consequenceQuantification, caseRecords },
});

@Injectable()
class RcCaseRecordsService {
  private readonly logger = new Logger(RcCaseRecordsService.name);

  constructor(
    @InjectModel(RcWorkbook.name) private readonly workbooks: Model<RcWorkbookDocument>,
    private readonly projects: ProjectsService,
    private readonly roles: WorkbookRolesService,
    private readonly documents: RcDocumentsService,
    private readonly linkedSources: RcLinkedSourcesService,
  ) {}

  private async load(id: string, actor: Actor, write: boolean): Promise<LoadedRc> {
    const doc = await this.workbooks.findOne({ workbookId: id }).exec();
    if (doc === null) throw new NotFoundException("RC workbook not found");
    await this.projects.resolveAccess(doc.projectId, actor);
    const mef = doc.mef as RadiologicalConsequenceAnalysis;
    if (write) {
      if (!(await this.roles.canAuthor(id, actor.username))) throw new ForbiddenException("Only preparers can change the values of record");
      if (!EDITABLE_STATES.includes(mef.workflowState ?? "DRAFT")) throw new ForbiddenException("The values of record are locked during review and approval");
    }
    return { doc, mef, records: mef.consequenceQuantification.caseRecords ?? NO_RECORDS };
  }

  private async save(id: string, actor: Actor, edit: RecordsEdit): Promise<RcCaseRecords | undefined> {
    for (let attempt = 1; ; attempt += 1) {
      const { doc, mef, records } = await this.load(id, actor, true);
      const edited = edit(mef, records);
      if (edited === mef) return undefined;
      const parsed = RcCaseRecordsSchema.safeParse({ ...edited.consequenceQuantification.caseRecords, revision: doc.__v + 1 });
      if (!parsed.success) throw new BadRequestException(issueText(parsed.error));
      const recorded = withRecords(edited, parsed.data);
      const next = rcDerivesFamilyConsequences(recorded, {}) ? withRcFamilyConsequences(recorded) : recorded;
      const changed = await this.workbooks
        .updateOne({ _id: doc._id, __v: doc.__v }, { $set: { mef: JSON.parse(JSON.stringify(next)) }, $inc: { __v: 1 } })
        .exec();
      if (changed.modifiedCount > 0) return parsed.data;
      if (attempt >= SAVE_ATTEMPTS) throw new ConflictException("The workbook changed during this action. Try again");
    }
  }

  private async store(id: string, filename: string, text: string, actor: Actor): Promise<RcCaseSnapshot["file"]> {
    const bytes = Buffer.from(text, "utf8");
    const entry = await this.documents.upload(id, { buffer: bytes, originalName: filename, mimeType: "text/plain", size: bytes.length }, actor, false, false, false, false, true);
    return { documentId: entry.documentId, filename, sha256: hashOf(bytes), size: bytes.length, uploadedAt: entry.uploadedAt };
  }

  private async discard(id: string, documentIds: Iterable<string>): Promise<void> {
    for (const documentId of new Set(documentIds)) {
      await this.documents.discardUnlinkedInputOriginal(id, documentId).catch(() => this.logger.warn(`Could not remove the unused file ${documentId}`));
    }
  }

  private async drop(id: string, actor: Actor, removed: (result: RcCategoryResult) => boolean, spareSnapshotId?: string): Promise<RcCaseRecords | undefined> {
    let files: string[] = [];
    const saved = await this.save(id, actor, (mef, records) => {
      const results = records.results.filter((result) => !removed(result));
      const snapshots = records.snapshots.filter((snapshot) => snapshot.id !== spareSnapshotId || results.some((result) => result.snapshotId === snapshot.id));
      files = [...records.results.filter(removed), ...records.snapshots.filter((snapshot) => !snapshots.includes(snapshot))].map((entry) => entry.file.documentId);
      return files.length === 0 ? mef : withRecords(mef, { ...records, snapshots, results });
    });
    await this.discard(id, files);
    return saved;
  }

  private async weatherTrials(id: string, weather: RcWeatherInputs, actor: Actor): Promise<RcWeatherTrial[]> {
    const file = weatherModel(weather).mode === "constant" ? undefined : weather.weatherFile;
    let records: RcWeatherRecord[] = [];
    if (file !== undefined) {
      const bytes = await this.documents.readWeatherInput(id, file.documentId, actor);
      if (hashOf(bytes) !== file.sha256) throw new BadRequestException("The stored weather file changed. Import it again");
      records = parseRcWeather(decodeRcText(bytes)).records;
    }
    return generateWeatherTrials(weather, records);
  }

  async runInputs(id: string, categoryId: string, metricId: string, actor: Actor): Promise<RcRunInputs> {
    const { doc, mef } = await this.load(id, actor, true);
    const data = currentRcCase(await this.linkedSources.viewFor(mef, doc.projectId, categoryId), categoryId);
    const metric = data.metrics?.find((entry) => entry.id === metricId);
    const missing = rcMissingRunInputs(data, metric);
    const windowSeconds = metric?.window?.seconds;
    const heightMetres = data.site?.settings.receptorHeightMetres;
    if (missing.length > 0 || metric === undefined || windowSeconds === undefined || heightMetres === undefined || data.weather === undefined) {
      throw new BadRequestException(rcMissingRunInputsText(missing));
    }
    try {
      const trials = await this.weatherTrials(id, data.weather, actor);
      return { data, metric, windowSeconds, distancesMetres: rcRunDistances(data, metric), heightMetres, trials };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(`OpenRC cannot use the weather inputs: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async keepRunInputs(id: string, data: RcCaseData, actor: Actor): Promise<{ records: RcCaseRecords; snapshotId: string }> {
    const inputHash = hashOf(Buffer.from(JSON.stringify(data), "utf8"));
    const { records } = await this.load(id, actor, true);
    const held = records.snapshots.find((snapshot) => snapshot.inputHash === inputHash);
    if (held !== undefined) return { records, snapshotId: held.id };
    const label = `Case ${String(records.snapshots.length + 1).padStart(2, "0")}`;
    const file = await this.store(id, `${label.split(" ").join("-")}-inputs.json`, JSON.stringify({ inputs: data }, null, 2), actor);
    const snapshot: RcCaseSnapshot = { id: file.documentId, label, categoryId: data.categoryId, file, inputHash, createdBy: actor.username, metrics: caseSnapshotMetrics(data) };
    try {
      const saved = await this.save(id, actor, (mef, current) => withRecords(mef, { ...current, snapshots: [...current.snapshots, snapshot] }));
      return { records: saved ?? records, snapshotId: snapshot.id };
    } catch (error) {
      await this.discard(id, [file.documentId]);
      throw error;
    }
  }

  async recordRun(id: string, values: RcRunValues, actor: Actor): Promise<RcCaseRecords> {
    const { records } = await this.load(id, actor, true);
    if (!records.snapshots.some((snapshot) => snapshot.id === values.snapshotId)) {
      throw new ConflictException("This workbook no longer holds the inputs of this run. Run OpenRC again");
    }
    const { filename, outputText, ...result } = values;
    const file = await this.store(id, filename, outputText, actor);
    const replaced = (entry: { categoryId: string; metricId: string }): boolean => entry.categoryId === values.categoryId && entry.metricId === values.metricId;
    let files: string[] = [];
    try {
      const saved = await this.save(id, actor, (mef, current) => {
        files = current.results.filter(replaced).map((entry) => entry.file.documentId);
        const next: RcCategoryResult = { ...result, id: randomUUID(), confirmed: true, file, recordedBy: actor.username, valueSource: "calculated" };
        return withRecords(rcWithoutReplacedConsequences(mef, values), { ...current, results: [...current.results.filter((entry) => !replaced(entry)), next] });
      });
      await this.discard(id, files);
      return saved ?? records;
    } catch (error) {
      await this.discard(id, [file.documentId]);
      throw error;
    }
  }

  async dropRun(id: string, runId: string, spareSnapshotId: string | undefined, actor: Actor): Promise<RcCaseRecords | undefined> {
    return this.drop(id, actor, (result) => result.calculation?.runId === runId, spareSnapshotId);
  }

  async removeResult(id: string, resultId: string, actor: Actor): Promise<RcCaseRecords> {
    const { records } = await this.load(id, actor, true);
    const picked = records.results.find((result) => result.id === resultId);
    if (picked === undefined) throw new NotFoundException("These values of record are no longer in the workbook");
    return (await this.drop(id, actor, (result) => result.categoryId === picked.categoryId && result.metricId === picked.metricId)) ?? records;
  }

  async output(id: string, resultId: string, actor: Actor): Promise<RcCaseOutputFile> {
    const { records } = await this.load(id, actor, false);
    const result = records.results.find((entry) => entry.id === resultId);
    if (result === undefined) throw new NotFoundException("These values of record are no longer in the workbook");
    const bytes = await this.documents.readCaseArtifact(id, result.file.documentId, actor);
    if (hashOf(bytes) !== result.file.sha256) throw new BadRequestException("The stored output changed after it was recorded");
    return { filename: result.file.filename, text: decodeRcText(bytes) };
  }
}

export { RcCaseRecordsService };
export type { RcRunInputs, RcRunValues };
