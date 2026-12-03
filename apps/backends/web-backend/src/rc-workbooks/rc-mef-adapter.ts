import { BadRequestException, ConflictException, Injectable, OnModuleInit } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { RadiologicalConsequenceAnalysisSchema } from "interfaces-mef-types/zod/rc/radiological-consequence-analysis";
import { WorkbookElementRegistry, type WorkbookElementAdapter, type WorkbookExampleVariant } from "../workbooks/workbook-element-registry";
import { RC_EXAMPLES, exampleWorkbookName } from "../example-workbooks/seeds";
import { RcWorkbooksService } from "./rc-workbooks.service";
import { RcWorkbook, type RcWorkbookDocument } from "./rc-workbook.schema";
import { createBlankRc } from "./blank-rc";
import { stripNulls } from "../pos-workbooks/mef-normalize";

@Injectable()
export class RcMefAdapter implements WorkbookElementAdapter, OnModuleInit {
  readonly elementCode = "RC";

  constructor(
    @InjectModel(RcWorkbook.name) private readonly rcWorkbookModel: Model<RcWorkbookDocument>,
    private readonly registry: WorkbookElementRegistry,
    private readonly rcWorkbooksService: RcWorkbooksService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async createBlank(workbookId: string, projectId: string, name: string, ownerUsername: string): Promise<void> {
    const mef = createBlankRc(name, ownerUsername);
    await this.rcWorkbookModel.create({ workbookId, projectId, ownerUsername, mef });
  }

  async remove(workbookId: string): Promise<void> {
    await this.rcWorkbookModel.deleteOne({ workbookId }).exec();
  }

  async load(workbookId: string): Promise<{ projectId: string; ownerUsername: string; mef: unknown; revision: number } | null> {
    const doc = await this.rcWorkbookModel.findOne({ workbookId }).exec();
    if (!doc) return null;
    return { projectId: doc.projectId, ownerUsername: doc.ownerUsername, mef: doc.mef, revision: doc.__v + 1 };
  }

  async save(workbookId: string, mef: unknown, expectedRevision?: number): Promise<unknown> {
    const doc = await this.rcWorkbookModel.findOne({ workbookId }).exec();
    if (!doc) throw new BadRequestException("RC workbook not found");
    if (expectedRevision !== undefined && expectedRevision !== doc.__v + 1)
      throw new ConflictException("The workbook changed. Reload before completing this review action");
    const parsed = RadiologicalConsequenceAnalysisSchema.safeParse(stripNulls(mef));
    if (!parsed.success) throw new BadRequestException(`Invalid RC workbook payload: ${parsed.error.message}`);
    doc.mef = JSON.parse(JSON.stringify(parsed.data));
    try { await doc.save(); } catch (error) {
      if (error instanceof Error && error.name === "VersionError") throw new ConflictException("The workbook changed. Reload before completing this review action");
      throw error;
    }
    return parsed.data;
  }

  exampleVariants(): WorkbookExampleVariant[] {
    return RC_EXAMPLES.map((e) => ({ exampleId: e.id, label: e.label, workbookName: exampleWorkbookName(e.slug) }));
  }

  async loadExample(workbookId: string, acting: { username: string }, exampleId: string): Promise<void> {
    await this.rcWorkbooksService.loadExample(workbookId, acting, exampleId);
  }
}
