import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { getModelToken } from "@nestjs/mongoose";
import { Test } from "@nestjs/testing";
import { ProjectsService } from "../../projects/projects.service";
import { WorkbookElementRegistry } from "../workbook-element-registry";
import { WorkbookLinkedRevisionsService } from "../workbook-linked-revisions.service";
import { WorkbookRolesService, type WorkbookRoleName } from "../workbook-roles.service";
import { WorkbookSignoff } from "../workbook-signoff.schema";
import { WorkbookWorkflowService } from "../workbook-workflow.service";
import { Workbook } from "../workbook.schema";

const WORKBOOK_ID = "507f1f77bcf86cd799439011";

interface RevisionCase {
  roles: WorkbookRoleName[];
  workflowState?: string;
  version?: string;
}

async function setUp({ roles, workflowState = "FINAL", version = "2" }: RevisionCase): Promise<{ service: WorkbookWorkflowService; save: jest.Mock; deleteMany: jest.Mock; clear: jest.Mock }> {
  const mef = { version, workflowState, workflowHistory: [{ state: workflowState, enteredAt: "2026-12-01T09:00:00.000Z", actor: "ada" }] };
  const save = jest.fn((_workbookId: string, saved: object) => Promise.resolve(saved));
  const deleteMany = jest.fn(() => ({ exec: jest.fn().mockResolvedValue(undefined) }));
  const clear = jest.fn().mockResolvedValue(undefined);
  const registry = new WorkbookElementRegistry();
  registry.register({
    elementCode: "POS",
    createBlank: jest.fn(),
    load: jest.fn().mockResolvedValue({ projectId: "project-1", ownerUsername: "ada", mef, revision: 5 }),
    save,
  });
  const moduleRef = await Test.createTestingModule({
    providers: [
      WorkbookWorkflowService,
      {
        provide: getModelToken(Workbook.name),
        useValue: {
          findById: () => ({ exec: jest.fn().mockResolvedValue({ id: WORKBOOK_ID, projectId: "project-1", elementCode: "POS" }) }),
          updateOne: () => ({ exec: jest.fn().mockResolvedValue(undefined) }),
        },
      },
      { provide: getModelToken(WorkbookSignoff.name), useValue: { deleteMany } },
      { provide: ProjectsService, useValue: { resolveAccess: jest.fn().mockResolvedValue({ doc: {}, role: "member" }) } },
      { provide: WorkbookRolesService, useValue: { resolveEffectiveRoles: jest.fn().mockResolvedValue(roles) } },
      { provide: WorkbookElementRegistry, useValue: registry },
      { provide: WorkbookLinkedRevisionsService, useValue: { clear } },
    ],
  }).compile();
  return { service: moduleRef.get(WorkbookWorkflowService), save, deleteMany, clear };
}

describe("WorkbookWorkflowService new revision", () => {
  it.each<WorkbookRoleName>(["preparer", "co_preparer"])("lets a %s open an approved workbook as the next version", async (role) => {
    const { service, save, deleteMany, clear } = await setUp({ roles: [role] });

    await expect(service.startRevision(WORKBOOK_ID, { username: "ada" })).resolves.toMatchObject({ version: "3", workflowState: "DRAFT" });

    expect(save).toHaveBeenCalledWith(WORKBOOK_ID, expect.objectContaining({ version: "3" }), 5);
    expect(deleteMany).toHaveBeenCalledWith({ workbookId: WORKBOOK_ID });
    expect(clear).toHaveBeenCalledWith(WORKBOOK_ID);
  });

  it.each<WorkbookRoleName>(["reviewer", "approver"])("does not let a %s start a revision", async (role) => {
    const { service, save, deleteMany } = await setUp({ roles: [role] });

    await expect(service.startRevision(WORKBOOK_ID, { username: "ada" })).rejects.toBeInstanceOf(ForbiddenException);

    expect(save).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it.each(["DRAFT", "INTERNAL_TECHNICAL_REVIEW", "INTERNAL_APPROVAL", "REVISION_REQUIRED"])("does not start a revision from %s", async (workflowState) => {
    const { service, save } = await setUp({ roles: ["preparer"], workflowState });

    await expect(service.startRevision(WORKBOOK_ID, { username: "ada" })).rejects.toBeInstanceOf(BadRequestException);

    expect(save).not.toHaveBeenCalled();
  });
});
