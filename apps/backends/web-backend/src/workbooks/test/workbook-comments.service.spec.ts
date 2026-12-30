import { ForbiddenException } from "@nestjs/common";
import { getModelToken } from "@nestjs/mongoose";
import { Test } from "@nestjs/testing";
import { ProjectsService } from "../../projects/projects.service";
import { WorkbookCommentsService, type UpdateCommentBody } from "../workbook-comments.service";
import { WorkbookElementRegistry } from "../workbook-element-registry";
import { WorkbookRolesService, type WorkbookRoleName } from "../workbook-roles.service";
import { Workbook } from "../workbook.schema";

const WORKBOOK_ID = "507f1f77bcf86cd799439011";

interface CommentUpdate {
  roles: WorkbookRoleName[];
  body: UpdateCommentBody;
  resolved?: boolean;
  workflowState?: string;
}

interface SavedComment {
  uuid: string;
  text: string;
  resolved: boolean;
  resolution?: string;
  resolvedBy?: string;
}

async function updated({ roles, body, resolved = false, workflowState = "DRAFT" }: CommentUpdate): Promise<SavedComment> {
  const comment: SavedComment = { uuid: "comment-1", text: "The state has no temperature.", resolved };
  const mef = { workflowState, internalReviewComments: { comments: [comment], openCount: resolved ? 0 : 1, resolvedCount: resolved ? 1 : 0 } };
  const registry = new WorkbookElementRegistry();
  registry.register({
    elementCode: "POS",
    createBlank: jest.fn(),
    load: jest.fn().mockResolvedValue({ projectId: "project-1", ownerUsername: "ada", mef, revision: 3 }),
    save: jest.fn().mockResolvedValue(mef),
  });
  const moduleRef = await Test.createTestingModule({
    providers: [
      WorkbookCommentsService,
      { provide: getModelToken(Workbook.name), useValue: { findById: () => ({ exec: jest.fn().mockResolvedValue({ id: WORKBOOK_ID, projectId: "project-1", elementCode: "POS" }) }) } },
      { provide: ProjectsService, useValue: { resolveAccess: jest.fn().mockResolvedValue({ doc: {}, role: "viewer" }) } },
      { provide: WorkbookRolesService, useValue: { resolveEffectiveRoles: jest.fn().mockResolvedValue(roles) } },
      { provide: WorkbookElementRegistry, useValue: registry },
    ],
  }).compile();
  await moduleRef.get(WorkbookCommentsService).updateComment(WORKBOOK_ID, "comment-1", body, { username: "ada" });
  return comment;
}

describe("WorkbookCommentsService resolutions", () => {
  it.each<WorkbookRoleName>(["preparer", "co_preparer"])("lets a %s write the resolution of an open comment", async (role) => {
    await expect(updated({ roles: [role], body: { resolution: "Temperature entered." } })).resolves.toMatchObject({ resolved: false, resolution: "Temperature entered." });
  });

  it.each<CommentUpdate & { name: string }>([
    { name: "resolve a comment", roles: ["preparer"], body: { resolved: true } },
    { name: "resolve a comment with a resolution", roles: ["preparer"], body: { resolved: true, resolution: "Done." } },
    { name: "change the resolution of a resolved comment", roles: ["preparer"], body: { resolution: "Done." }, resolved: true },
    { name: "change the resolution in an approved workbook", roles: ["preparer"], body: { resolution: "Done." }, workflowState: "FINAL" },
  ])("does not let a preparer $name", async (update) => {
    await expect(updated(update)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("does not let a person without a role write a resolution", async () => {
    await expect(updated({ roles: [], body: { resolution: "Done." } })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each<WorkbookRoleName>(["reviewer", "approver"])("lets a %s resolve a comment", async (role) => {
    await expect(updated({ roles: [role], body: { resolved: true, resolution: "Checked." } })).resolves.toMatchObject({ resolved: true, resolution: "Checked.", resolvedBy: "ada" });
  });
});
