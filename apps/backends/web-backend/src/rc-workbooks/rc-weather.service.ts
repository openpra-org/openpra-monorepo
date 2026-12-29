import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { createHash } from "crypto";
import { z } from "zod";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcWeatherData, RcWeatherInputs, RcWeatherModel, RcWeatherRecord, RcWeatherTrial } from "interfaces-mef-types/rc/weather";
import { RcWeatherInputsSchema, RcWeatherModelSchema, RcWeatherSettingsSchema } from "interfaces-mef-types/zod/rc/weather";
import { decodeRcText } from "interfaces-shared-types/rc-workbooks/source-term-parser";
import { parseRcWeather } from "interfaces-shared-types/rc-workbooks/weather-parser";
import { weatherChecks, weatherFileData, weatherMixingHeightRule, weatherModel, weatherPeriodsPerDay } from "interfaces-shared-types/rc-workbooks/weather";
import { defaultWeatherModel, generateWeatherTrials } from "interfaces-shared-types/rc-workbooks/weather-trials";
import { ProjectsService } from "../projects/projects.service";
import { WorkbookRolesService } from "../workbooks/workbook-roles.service";
import { RcWorkbook, type RcWorkbookDocument } from "./rc-workbook.schema";
import { RcDocumentsService } from "./rc-documents.service";

interface Actor { username: string }
interface HeldWeather { settings: RcWeatherInputs["settings"]; model?: RcWeatherModel; data?: RcWeatherData; weatherFile?: RcWeatherInputs["weatherFile"] }
const revision = z.number().int().nonnegative();
const saveBody = z.object({ baseRevision: revision, settings: RcWeatherSettingsSchema, model: RcWeatherModelSchema }).strict();
const baseName = (name: string): string => name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
function heldWeather(stored: RcWeatherInputs | undefined): HeldWeather {
  const parsed = RcWeatherInputsSchema.safeParse(stored);
  if (!parsed.success) return { settings: {} };
  const usable = weatherFileData(parsed.data) !== undefined;
  return { settings: parsed.data.settings, model: parsed.data.model, data: usable ? parsed.data.data : undefined, weatherFile: usable ? parsed.data.weatherFile : undefined };
}
function withMixingHeightRule(weather: RcWeatherInputs): RcWeatherInputs {
  if (!weather.model) return weather;
  return { ...weather, model: { ...weather.model, mixingHeight: weatherMixingHeightRule(weather) ?? weather.model.mixingHeight } };
}
function modelForFile(held: RcWeatherModel | undefined, data: RcWeatherData, records: RcWeatherRecord[]): RcWeatherModel {
  if (!held) return defaultWeatherModel(data);
  const day = held.fixedStart?.day, period = held.fixedStart?.period, periods = weatherPeriodsPerDay(data), count = held.sampling?.samplesPerDay;
  const present = day !== undefined && period !== undefined && records.some(record => record.day === day && record.period === period);
  const fits = count !== undefined && count <= periods && periods % count === 0;
  return { ...held, fixedStart: present ? held.fixedStart : { ...data.first },
    sampling: held.sampling && { ...held.sampling, samplesPerDay: fits ? count : undefined } };
}
@Injectable()
export class RcWeatherService {
  private readonly logger = new Logger(RcWeatherService.name);
  constructor(@InjectModel(RcWorkbook.name) private readonly workbooks: Model<RcWorkbookDocument>,
    private readonly projects: ProjectsService, private readonly roles: WorkbookRolesService, private readonly documents: RcDocumentsService) {}
  private async load(id: string, baseRevision: unknown, actor: Actor, write = true) {
    const doc = await this.workbooks.findOne({ workbookId: id }).exec();
    if (!doc) throw new NotFoundException("RC workbook not found");
    await this.projects.resolveAccess(doc.projectId, actor);
    const mef = doc.mef as RadiologicalConsequenceAnalysis;
    const weather = mef.meteorologicalData.weatherInputs;
    if (write) {
      if (!(await this.roles.canAuthor(id, actor.username))) throw new ForbiddenException("Only preparers can edit weather inputs");
      if (!["DRAFT", "REVISION_REQUIRED"].includes(mef.workflowState ?? "DRAFT")) throw new ForbiddenException("Weather inputs are locked during review and approval");
      if (!revision.safeParse(baseRevision).success) throw new BadRequestException("A weather-input revision is required");
      if ((weather?.revision ?? 0) !== baseRevision) throw new ConflictException("Weather inputs changed. Reload before saving");
    }
    return { doc, mef, weather };
  }
  private async persist(loaded: Awaited<ReturnType<RcWeatherService["load"]>>, weather: RcWeatherInputs) {
    const { doc, mef } = loaded, next = { ...weather, revision: doc.__v + 1 };
    const saved = await this.workbooks.updateOne({ _id: doc._id, __v: doc.__v }, { $set: { mef: JSON.parse(JSON.stringify({ ...mef,
      meteorologicalData: { ...mef.meteorologicalData, weatherInputs: next },
    })) }, $inc: { __v: 1 } }).exec();
    if (!saved.modifiedCount) throw new ConflictException("The workbook changed. Reload before saving weather inputs");
    return next;
  }
  private async readRecords(id: string, weather: RcWeatherInputs, actor: Actor): Promise<RcWeatherRecord[]> {
    if (weatherModel(weather).mode === "constant" || !weather.weatherFile) return [];
    return parseRcWeather(decodeRcText(await this.documents.readWeatherInput(id, weather.weatherFile.documentId, actor))).records;
  }
  private makeTrials(weather: RcWeatherInputs, records: RcWeatherRecord[]): RcWeatherTrial[] {
    const checks = weatherChecks(weather);
    if (checks.invalid.length) throw new BadRequestException(checks.invalid[0]);
    if (checks.missing.length) return [];
    try { return generateWeatherTrials(weather, records); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : "Could not make the weather trials"); }
  }
  async importFile(id: string, baseRevision: number, file: { buffer: Buffer; originalname: string }, actor: Actor) {
    const loaded = await this.load(id, baseRevision, actor), held = heldWeather(loaded.weather);
    if (!file.buffer.length || file.buffer.length > 8 * 1024 * 1024) throw new BadRequestException("Choose a nonempty text file up to 8 MB");
    let parsed: ReturnType<typeof parseRcWeather>;
    try { parsed = parseRcWeather(decodeRcText(file.buffer)); }
    catch (error) { throw new BadRequestException(error instanceof z.ZodError ? error.issues.map(issue => issue.message).join("; ") : error instanceof Error ? error.message : "Invalid weather file"); }
    if (parsed.data.mixingHeightMode === "missing") throw new BadRequestException("The weather file holds no mixing heights.");
    const filename = baseName(file.originalname).slice(0, 255) || "weather-input.txt";
    const original = await this.documents.upload(id, { buffer: file.buffer, originalName: filename, size: file.buffer.length, mimeType: "text/plain" }, actor, false, false, true);
    const weatherFile = { documentId: original.documentId, filename, size: file.buffer.length, uploadedAt: original.uploadedAt, sha256: createHash("sha256").update(file.buffer).digest("hex") };
    try {
      const next = withMixingHeightRule({ revision: 1, settings: held.settings, model: modelForFile(held.model, parsed.data, parsed.records), data: parsed.data, weatherFile });
      this.makeTrials(next, parsed.records);
      return await this.persist(loaded, next);
    } catch (error) {
      try { await this.documents.discardUnlinkedInputOriginal(id, original.documentId); } catch { this.logger.warn(`Could not clean up unsuccessful weather import ${original.documentId}`); }
      throw error;
    }
  }
  async save(id: string, body: unknown, actor: Actor) {
    const parsed = saveBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map(issue => issue.message).join("; "));
    const loaded = await this.load(id, parsed.data.baseRevision, actor), held = heldWeather(loaded.weather);
    const next = withMixingHeightRule({ revision: 1, settings: parsed.data.settings, model: parsed.data.model, data: held.data, weatherFile: held.weatherFile });
    const checks = weatherChecks(next);
    if (checks.invalid.length) throw new BadRequestException(checks.invalid[0]);
    if (!checks.missing.length) this.makeTrials(next, await this.readRecords(id, next, actor));
    return this.persist(loaded, next);
  }
  async trials(id: string, offset: number, limit: number, actor: Actor) {
    const { weather } = await this.load(id, undefined, actor, false);
    if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new BadRequestException("Use a nonnegative offset and a limit from 1 to 1000");
    if (!weather) return { revision: 0, total: 0, offset, trials: [] };
    const trials = this.makeTrials(weather, await this.readRecords(id, weather, actor));
    return { revision: weather.revision, total: trials.length, offset, trials: trials.slice(offset, offset + limit) };
  }
}
