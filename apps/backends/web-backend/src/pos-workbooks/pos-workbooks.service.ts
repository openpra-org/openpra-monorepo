import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { PlantOperatingStatesAnalysisSchema } from "interfaces-mef-types/zod/pos/plant-operating-state-analysis";
import { ProjectsService } from "../projects/projects.service";
import { ExampleWorkbooksService } from "../example-workbooks/example-workbooks.service";
import { WorkbookRolesService, type WorkbookRoleName } from "../workbooks/workbook-roles.service";
import { recordWorkbookStatus } from "../workbooks/workbook-status";
import { WorkbookSignoff, type WorkbookSignoffDocument } from "../workbooks/workbook-signoff.schema";
import { PosWorkbook, type PosWorkbookDocument } from "./pos-workbook.schema";
import { PosDocumentsService } from "./pos-documents.service";
import { createBlankPos } from "./blank-pos";
import { stripNulls } from "./mef-normalize";
import { healMef } from "./mef-heal";
import { mergeWorkbookPatch } from "../workbooks/workbook-mef-patch";

export interface PosWorkbookResponse {
  workbookId: string;
  projectId: string;
  ownerUsername: string;
  mef: unknown;
  myRoles: WorkbookRoleName[];
  hasPreviousMef: boolean;
  updatedAt: string;
}

interface ActingUser {
  username: string;
}

function toResponse(doc: PosWorkbookDocument, myRoles: WorkbookRoleName[]): PosWorkbookResponse {
  return {
    workbookId: doc.workbookId,
    projectId: doc.projectId,
    ownerUsername: doc.ownerUsername,
    mef: doc.mef,
    myRoles,
    hasPreviousMef: typeof doc.previousMefJson === "string" && doc.previousMefJson.length > 0,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function withoutUploadEvidences(mef: PlantOperatingStatesAnalysis): PlantOperatingStatesAnalysis {
  if (mef.documentEvidences === undefined) return mef;
  const exampleIds = (mef.exampleDocuments ?? []).map(({ id }) => id);
  return { ...mef, documentEvidences: mef.documentEvidences.filter(({ documentId }) => exampleIds.includes(documentId)) };
}

@Injectable()
export class PosWorkbooksService {
  constructor(
    @InjectModel(PosWorkbook.name) private readonly posWorkbookModel: Model<PosWorkbookDocument>,
    @InjectModel(WorkbookSignoff.name) private readonly signoffModel: Model<WorkbookSignoffDocument>,
    private readonly projectsService: ProjectsService,
    private readonly exampleWorkbooksService: ExampleWorkbooksService,
    private readonly posDocumentsService: PosDocumentsService,
    private readonly rolesService: WorkbookRolesService,
  ) {}

  private async loadMyRoles(workbookId: string, username: string): Promise<WorkbookRoleName[]> {
    return this.rolesService.resolveEffectiveRoles(workbookId, username);
  }

  async findOne(workbookId: string, acting: ActingUser): Promise<PosWorkbookResponse> {
    const doc = await this.posWorkbookModel.findOne({ workbookId }).exec();
    if (!doc) throw new NotFoundException("POS workbook not found");
    await this.projectsService.resolveAccess(doc.projectId, acting);
    const myRoles = await this.loadMyRoles(workbookId, acting.username);
    return toResponse(doc, myRoles);
  }

  async patchMef(workbookId: string, operations: unknown, acting: ActingUser): Promise<PosWorkbookResponse> {
    const doc = await this.posWorkbookModel.findOne({ workbookId }).exec();
    if (!doc) throw new NotFoundException("POS workbook not found");
    const { role } = await this.projectsService.resolveAccess(doc.projectId, acting, workbookId);
    if (role === "viewer") throw new ForbiddenException("You cannot edit this POS workbook");
    const parsed = PlantOperatingStatesAnalysisSchema.safeParse(stripNulls(mergeWorkbookPatch(doc.mef, operations)));
    if (!parsed.success) {
      throw new ForbiddenException(`Invalid POS workbook payload: ${parsed.error.message}`);
    }
    doc.mef = parsed.data;
    await doc.save();
    const myRoles = await this.loadMyRoles(workbookId, acting.username);
    return toResponse(doc, myRoles);
  }

  async loadExample(workbookId: string, acting: ActingUser, exampleId?: string): Promise<PosWorkbookResponse> {
    const doc = await this.posWorkbookModel.findOne({ workbookId }).exec();
    if (!doc) throw new NotFoundException("POS workbook not found");
    await this.projectsService.resolveAccess(doc.projectId, acting);
    const myRoles = await this.loadMyRoles(workbookId, acting.username);
    if (!myRoles.includes("preparer") && !myRoles.includes("co_preparer")) throw new ForbiddenException("Only preparers can load the example");
    const state = (doc.mef as { workflowState?: string }).workflowState ?? "DRAFT";
    if (state !== "DRAFT" && state !== "REVISION_REQUIRED") {
      throw new ForbiddenException(`Cannot overwrite a workbook in state ${state}`);
    }
    const example = await this.exampleWorkbooksService.getPosBundle(exampleId);
    const parsed = PlantOperatingStatesAnalysisSchema.safeParse(stripNulls(example.pos.mef));
    if (!parsed.success) throw new ForbiddenException(`Example MEF failed validation: ${parsed.error.message}`);
    const exampleDa = parsed.data.plantOperatingStates.find((state) => state.outageSource?.workbookId.startsWith("example-da-") === true)?.outageSource?.workbookId;
    const cleaned = {
      ...parsed.data,
      ...(exampleDa === undefined || parsed.data.linkedWorkbooks?.DA !== undefined ? {} : { linkedWorkbooks: { ...parsed.data.linkedWorkbooks, DA: exampleDa } }),
      workflowState: "DRAFT",
      workflowHistory: [{ state: "DRAFT", enteredAt: new Date().toISOString(), actor: acting.username, note: "Loaded from example workbook" }],
    };
    if (typeof doc.previousMefJson !== "string" || doc.previousMefJson.length === 0) doc.previousMefJson = JSON.stringify(withoutUploadEvidences(doc.mef as PlantOperatingStatesAnalysis));
    doc.mef = cleaned;
    await doc.save();
    await recordWorkbookStatus(this.posWorkbookModel.db, workbookId, (doc.mef as { workflowState?: string }).workflowState);
    await this.signoffModel.deleteMany({ workbookId }).exec();
    await this.posDocumentsService.removeAllForWorkbook(workbookId);
    return toResponse(doc, myRoles);
  }

  async unloadExample(workbookId: string, acting: ActingUser): Promise<PosWorkbookResponse> {
    const doc = await this.posWorkbookModel.findOne({ workbookId }).exec();
    if (!doc) throw new NotFoundException("POS workbook not found");
    await this.projectsService.resolveAccess(doc.projectId, acting);
    const myRoles = await this.loadMyRoles(workbookId, acting.username);
    if (!myRoles.includes("preparer") && !myRoles.includes("co_preparer")) throw new ForbiddenException("Only preparers can unload the example");
    if (typeof doc.previousMefJson !== "string" || doc.previousMefJson.length === 0) {
      throw new ForbiddenException("This workbook has no prior contents to restore");
    }
    const state = (doc.mef as { workflowState?: string }).workflowState ?? "DRAFT";
    if (state !== "DRAFT" && state !== "REVISION_REQUIRED") {
      throw new ForbiddenException(`Cannot unload from state ${state}`);
    }
    const restored: unknown = JSON.parse(doc.previousMefJson);
    const restoredObj = restored as { name?: string; owner?: string };
    const template = createBlankPos(restoredObj.name ?? "POS Workbook", restoredObj.owner ?? acting.username);
    const healed = healMef(restored, template);
    const parsed = PlantOperatingStatesAnalysisSchema.safeParse(healed);
    if (!parsed.success) throw new ForbiddenException(`Stored prior MEF failed validation: ${parsed.error.message}`);
    doc.mef = parsed.data;
    doc.previousMefJson = null;
    await doc.save();
    await recordWorkbookStatus(this.posWorkbookModel.db, workbookId, (doc.mef as { workflowState?: string }).workflowState);
    return toResponse(doc, myRoles);
  }
}
