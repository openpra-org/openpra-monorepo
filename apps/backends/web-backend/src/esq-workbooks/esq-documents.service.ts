import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Client } from "minio";
import { Model } from "mongoose";
import { randomUUID } from "crypto";
import { ProjectsService } from "../projects/projects.service";
import type { Readable } from "stream";
import { WorkbookRolesService, type WorkbookRoleName } from "../workbooks/workbook-roles.service";
import { WorkbookDocumentRegistry, type WorkbookBundleFile, type WorkbookDocumentStore } from "../workbooks/workbook-document-registry";
import { EsqWorkbook, type EsqWorkbookDocument } from "./esq-workbook.schema";
import { EsqWorkbookFile, type EsqWorkbookDocumentDocument } from "./esq-workbook-document.schema";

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

export interface EsqDocumentEntry {
  documentId: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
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

@Injectable()
export class EsqDocumentsService implements OnModuleInit, WorkbookDocumentStore {
  readonly elementCode = "ESQ";
  readonly maxBytes = MAX_BYTES;
  private readonly logger = new Logger(EsqDocumentsService.name);
  private client!: Client;
  private bucket!: string;

  constructor(
    @InjectModel(EsqWorkbook.name) private readonly esqWorkbookModel: Model<EsqWorkbookDocument>,
    @InjectModel(EsqWorkbookFile.name) private readonly esqDocModel: Model<EsqWorkbookDocumentDocument>,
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
    const bucket = process.env["MINIO_ESQ_DOCUMENTS_BUCKET"] ?? "esq-workbook-documents";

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
    const wb = await this.esqWorkbookModel.findOne({ workbookId }).exec();
    if (!wb) throw new NotFoundException("ESQ workbook not found");
    const { role } = await this.projectsService.resolveAccess(wb.projectId, acting, workbookId);
    if (requireWrite && role === "viewer") throw new ForbiddenException("You cannot modify documents on this workbook");
    const myRoles = await this.rolesService.resolveEffectiveRoles(workbookId, acting.username);
    return { myRoles };
  }

  async list(workbookId: string, acting: ActingUser): Promise<EsqDocumentEntry[]> {
    await this.loadAuthorize(workbookId, acting, false);
    const docs = await this.esqDocModel.find({ workbookId }).sort({ createdAt: 1 }).exec();
    return docs.map((d) => ({
      documentId: d.documentId,
      filename: d.filename,
      mimeType: d.mimeType,
      size: d.size,
      uploadedBy: d.uploadedBy,
      uploadedAt: d.createdAt.toISOString(),
    }));
  }

  async upload(workbookId: string, input: UploadInput, acting: ActingUser): Promise<EsqDocumentEntry> {
    const { myRoles } = await this.loadAuthorize(workbookId, acting, true);
    if (!myRoles.includes("preparer") && !myRoles.includes("co_preparer") && !(await this.rolesService.canAuthor(workbookId, acting.username))) throw new ForbiddenException("Only preparers can upload documents");
    if (!ALLOWED_MIME_TYPES.has(input.mimeType)) throw new BadRequestException(`Unsupported file type: ${input.mimeType}`);
    if (input.size > MAX_BYTES) throw new BadRequestException(`File exceeds ${MAX_BYTES} bytes`);
    if (input.size <= 0) throw new BadRequestException("Empty file");

    const documentId = randomUUID();
    const minioKey = `${workbookId}/${documentId}-${input.originalName}`;
    await this.client.putObject(this.bucket, minioKey, input.buffer, input.size, { "Content-Type": input.mimeType });
    const created = await this.esqDocModel.create({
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
    };
  }

  async remove(workbookId: string, documentId: string, acting: ActingUser): Promise<void> {
    const { myRoles } = await this.loadAuthorize(workbookId, acting, true);
    if (!myRoles.includes("preparer") && !myRoles.includes("co_preparer") && !(await this.rolesService.canAuthor(workbookId, acting.username))) throw new ForbiddenException("Only preparers can delete documents");
    const doc = await this.esqDocModel.findOne({ workbookId, documentId }).exec();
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
    const doc = await this.esqDocModel.findOne({ workbookId, documentId }).exec();
    if (!doc) throw new NotFoundException("Document not found");
    const url = await this.client.presignedGetObject(this.bucket, doc.minioKey, 60 * 5);
    return { url, filename: doc.filename };
  }

  async bundleFiles(workbookId: string): Promise<WorkbookBundleFile[]> {
    const docs = await this.esqDocModel.find({ workbookId }).sort({ createdAt: 1 }).exec();
    return docs.map((d) => ({ documentId: d.documentId, filename: d.filename, mimeType: d.mimeType, size: d.size, details: {} }));
  }

  async readBundleFile(workbookId: string, documentId: string): Promise<Readable> {
    const doc = await this.esqDocModel.findOne({ workbookId, documentId }).exec();
    if (!doc) throw new NotFoundException("Document not found");
    return this.client.getObject(this.bucket, doc.minioKey);
  }

  async addBundleFile(workbookId: string, file: WorkbookBundleFile, content: Buffer, uploadedBy: string): Promise<void> {
    const minioKey = `${workbookId}/${file.documentId}-${file.filename}`;
    await this.client.putObject(this.bucket, minioKey, content, content.length, { "Content-Type": file.mimeType });
    await this.esqDocModel.create({ documentId: file.documentId, workbookId, filename: file.filename, mimeType: file.mimeType, size: content.length, minioKey, uploadedBy });
  }

  async removeAllForWorkbook(workbookId: string): Promise<void> {
    const docs = await this.esqDocModel.find({ workbookId }).exec();
    for (const d of docs) {
      try { await this.client.removeObject(this.bucket, d.minioKey); } catch (err) { this.logger.warn(`Failed to remove ${d.minioKey}`, err); }
    }
    await this.esqDocModel.deleteMany({ workbookId }).exec();
  }
}
