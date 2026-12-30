import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Client } from "minio";
import { Model } from "mongoose";
import { randomUUID } from "crypto";
import { ProjectsService } from "../projects/projects.service";
import type { Readable } from "stream";
import { WorkbookRolesService, type WorkbookRoleName } from "../workbooks/workbook-roles.service";
import { WorkbookDocumentRegistry, type WorkbookBundleFile, type WorkbookDocumentStore } from "../workbooks/workbook-document-registry";
import { PosWorkbook, type PosWorkbookDocument } from "./pos-workbook.schema";
import { PosWorkbookFile, type PosWorkbookDocumentDocument } from "./pos-workbook-document.schema";

const ALLOWED_MIME_TYPES = new Set<string>([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/msword",
  "text/plain",
  "text/csv",
  "image/png",
  "image/jpeg",
]);

const MAX_BYTES = 50 * 1024 * 1024;

export interface PosDocumentEntry {
  documentId: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
  notes: string;
}

interface UploadInput {
  buffer: Buffer;
  mimeType: string;
  size: number;
  originalName: string;
}

interface ActingUser {
  username: string;
}

export interface PosByteRange {
  start: number;
  end: number;
}

export interface PosDocumentContent {
  stream: Readable;
  mimeType: string;
  size: number;
  range: PosByteRange | null;
}

export function byteRange(header: string | undefined, size: number): PosByteRange | null {
  if (header === undefined || !header.startsWith("bytes=") || size <= 0) return null;
  const spec = (header.slice("bytes=".length).split(",")[0] ?? "").trim();
  const dash = spec.indexOf("-");
  if (dash < 0) return null;
  const startText = spec.slice(0, dash).trim();
  const endText = spec.slice(dash + 1).trim();
  if (startText.length === 0) {
    const suffix = Number(endText);
    if (endText.length === 0 || !Number.isInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(startText);
  const end = endText.length === 0 ? size - 1 : Math.min(Number(endText), size - 1);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end) return null;
  return { start, end };
}

@Injectable()
export class PosDocumentsService implements OnModuleInit, WorkbookDocumentStore {
  readonly elementCode = "POS";
  readonly maxBytes = MAX_BYTES;
  private readonly logger = new Logger(PosDocumentsService.name);
  private client!: Client;
  private bucket!: string;

  constructor(
    @InjectModel(PosWorkbook.name) private readonly posWorkbookModel: Model<PosWorkbookDocument>,
    @InjectModel(PosWorkbookFile.name) private readonly posDocModel: Model<PosWorkbookDocumentDocument>,
    private readonly projectsService: ProjectsService,
    private readonly rolesService: WorkbookRolesService,
    private readonly documentRegistry: WorkbookDocumentRegistry,
  ) {}

  onModuleInit(): void {
    const endpoint = process.env["MINIO_ENDPOINT"];
    const portRaw = process.env["MINIO_PORT"];
    const useSslRaw = process.env["MINIO_USE_SSL"];
    const accessKey = process.env["MINIO_ACCESS_KEY"];
    const secretKey = process.env["MINIO_SECRET_KEY"];
    const bucket = process.env["MINIO_POS_DOCUMENTS_BUCKET"] ?? "pos-workbook-documents";

    if (!endpoint) throw new Error("MINIO_ENDPOINT is required but not set");
    if (!accessKey) throw new Error("MINIO_ACCESS_KEY is required but not set");
    if (!secretKey) throw new Error("MINIO_SECRET_KEY is required but not set");

    const port = portRaw !== undefined && portRaw.length > 0 ? Number(portRaw) : undefined;
    const useSSL = useSslRaw === "true";

    this.client = new Client({ endPoint: endpoint, port, useSSL, accessKey, secretKey });
    this.bucket = bucket;
    this.documentRegistry.register(this);
    void this.ensureBucket();
  }

  private async ensureBucket(): Promise<void> {
    try {
      const exists = await this.client.bucketExists(this.bucket);
      if (!exists) {
        await this.client.makeBucket(this.bucket, "us-east-1");
        this.logger.log(`Created bucket: ${this.bucket}`);
      }
    } catch (err) {
      this.logger.error(`Bucket bootstrap failed for "${this.bucket}"`, err);
    }
  }

  private async loadAuthorize(workbookId: string, acting: ActingUser, requireWrite: boolean): Promise<{ myRoles: WorkbookRoleName[] }> {
    const wb = await this.posWorkbookModel.findOne({ workbookId }).exec();
    if (!wb) throw new NotFoundException("POS workbook not found");
    const { role } = await this.projectsService.resolveAccess(wb.projectId, acting, workbookId);
    if (requireWrite && role === "viewer") throw new ForbiddenException("You cannot modify documents on this workbook");
    const myRoles = await this.rolesService.resolveEffectiveRoles(workbookId, acting.username);
    return { myRoles };
  }

  async list(workbookId: string, acting: ActingUser): Promise<PosDocumentEntry[]> {
    await this.loadAuthorize(workbookId, acting, false);
    const docs = await this.posDocModel.find({ workbookId }).sort({ createdAt: 1 }).exec();
    return docs.map((d) => ({
      documentId: d.documentId,
      filename: d.filename,
      mimeType: d.mimeType,
      size: d.size,
      uploadedBy: d.uploadedBy,
      uploadedAt: d.createdAt.toISOString(),
      notes: d.notes ?? "",
    }));
  }

  async upload(workbookId: string, input: UploadInput, acting: ActingUser): Promise<PosDocumentEntry> {
    const { myRoles } = await this.loadAuthorize(workbookId, acting, true);
    if (!myRoles.includes("preparer") && !myRoles.includes("co_preparer") && !(await this.rolesService.canAuthor(workbookId, acting.username))) throw new ForbiddenException("Only preparers can upload documents");
    if (!ALLOWED_MIME_TYPES.has(input.mimeType)) throw new BadRequestException(`Unsupported file type: ${input.mimeType}`);
    if (input.size > MAX_BYTES) throw new BadRequestException(`File exceeds ${MAX_BYTES} bytes`);
    if (input.size <= 0) throw new BadRequestException("Empty file");

    const documentId = randomUUID();
    const minioKey = `${workbookId}/${documentId}-${input.originalName}`;
    await this.client.putObject(this.bucket, minioKey, input.buffer, input.size, { "Content-Type": input.mimeType });
    const created = await this.posDocModel.create({
      documentId,
      workbookId,
      filename: input.originalName,
      mimeType: input.mimeType,
      size: input.size,
      minioKey,
      uploadedBy: acting.username,
    });
    return {
      documentId,
      filename: input.originalName,
      mimeType: input.mimeType,
      size: input.size,
      uploadedBy: acting.username,
      uploadedAt: created.createdAt.toISOString(),
      notes: "",
    };
  }

  async update(workbookId: string, documentId: string, fields: { name?: string; notes?: string }, acting: ActingUser): Promise<PosDocumentEntry> {
    const { myRoles } = await this.loadAuthorize(workbookId, acting, true);
    if (!myRoles.includes("preparer") && !myRoles.includes("co_preparer") && !(await this.rolesService.canAuthor(workbookId, acting.username))) throw new ForbiddenException("Only preparers can edit documents");
    const doc = await this.posDocModel.findOne({ workbookId, documentId }).exec();
    if (!doc) throw new NotFoundException("Document not found");
    if (fields.name !== undefined) {
      const name = fields.name.trim();
      if (name.length === 0) throw new BadRequestException("Document name cannot be empty");
      doc.filename = name;
    }
    if (fields.notes !== undefined) doc.notes = fields.notes;
    await doc.save();
    return {
      documentId: doc.documentId,
      filename: doc.filename,
      mimeType: doc.mimeType,
      size: doc.size,
      uploadedBy: doc.uploadedBy,
      uploadedAt: doc.createdAt.toISOString(),
      notes: doc.notes ?? "",
    };
  }

  async remove(workbookId: string, documentId: string, acting: ActingUser): Promise<void> {
    const { myRoles } = await this.loadAuthorize(workbookId, acting, true);
    if (!myRoles.includes("preparer") && !myRoles.includes("co_preparer") && !(await this.rolesService.canAuthor(workbookId, acting.username))) throw new ForbiddenException("Only preparers can delete documents");
    const doc = await this.posDocModel.findOne({ workbookId, documentId }).exec();
    if (!doc) throw new NotFoundException("Document not found");
    try {
      await this.client.removeObject(this.bucket, doc.minioKey);
    } catch (err) {
      this.logger.warn(`Failed to remove object ${doc.minioKey}`, err);
    }
    await doc.deleteOne();
  }

  async presignedDownload(workbookId: string, documentId: string, acting: ActingUser): Promise<{ url: string; filename: string }> {
    await this.loadAuthorize(workbookId, acting, false);
    const doc = await this.posDocModel.findOne({ workbookId, documentId }).exec();
    if (!doc) throw new NotFoundException("Document not found");
    const url = await this.client.presignedGetObject(this.bucket, doc.minioKey, 60 * 5);
    return { url, filename: doc.filename };
  }

  async content(workbookId: string, documentId: string, acting: ActingUser, rangeHeader?: string): Promise<PosDocumentContent> {
    await this.loadAuthorize(workbookId, acting, false);
    const doc = await this.posDocModel.findOne({ workbookId, documentId }).exec();
    if (!doc) throw new NotFoundException("Document not found");
    const range = byteRange(rangeHeader, doc.size);
    const stream = range === null
      ? await this.client.getObject(this.bucket, doc.minioKey)
      : await this.client.getPartialObject(this.bucket, doc.minioKey, range.start, range.end - range.start + 1);
    return { stream, mimeType: doc.mimeType, size: doc.size, range };
  }

  async bundleFiles(workbookId: string): Promise<WorkbookBundleFile[]> {
    const docs = await this.posDocModel.find({ workbookId }).sort({ createdAt: 1 }).exec();
    return docs.map((d) => ({ documentId: d.documentId, filename: d.filename, mimeType: d.mimeType, size: d.size, details: { notes: d.notes ?? "" } }));
  }

  async readBundleFile(workbookId: string, documentId: string): Promise<Readable> {
    const doc = await this.posDocModel.findOne({ workbookId, documentId }).exec();
    if (!doc) throw new NotFoundException("Document not found");
    return this.client.getObject(this.bucket, doc.minioKey);
  }

  async addBundleFile(workbookId: string, file: WorkbookBundleFile, content: Buffer, uploadedBy: string): Promise<void> {
    const minioKey = `${workbookId}/${file.documentId}-${file.filename}`;
    await this.client.putObject(this.bucket, minioKey, content, content.length, { "Content-Type": file.mimeType });
    await this.posDocModel.create({ documentId: file.documentId, workbookId, filename: file.filename, mimeType: file.mimeType, size: content.length, minioKey, uploadedBy, notes: typeof file.details["notes"] === "string" ? file.details["notes"] : "" });
  }

  async removeAllForWorkbook(workbookId: string): Promise<void> {
    const docs = await this.posDocModel.find({ workbookId }).exec();
    for (const d of docs) {
      try { await this.client.removeObject(this.bucket, d.minioKey); } catch (err) { this.logger.warn(`Failed to remove ${d.minioKey}`, err); }
    }
    await this.posDocModel.deleteMany({ workbookId }).exec();
  }
}
