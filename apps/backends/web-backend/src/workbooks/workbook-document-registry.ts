import { Injectable } from "@nestjs/common";
import type { Readable } from "stream";

export interface WorkbookBundleFile {
  documentId: string;
  filename: string;
  mimeType: string;
  size: number;
  details: Record<string, string | boolean>;
}

export interface WorkbookDocumentStore {
  readonly elementCode: string;
  readonly maxBytes: number;
  bundleFiles(workbookId: string): Promise<WorkbookBundleFile[]>;
  readBundleFile(workbookId: string, documentId: string): Promise<Readable>;
  addBundleFile(workbookId: string, file: WorkbookBundleFile, content: Buffer, uploadedBy: string): Promise<void>;
  removeAllForWorkbook(workbookId: string): Promise<void>;
}

@Injectable()
export class WorkbookDocumentRegistry {
  private readonly stores = new Map<string, WorkbookDocumentStore>();

  register(store: WorkbookDocumentStore): void {
    this.stores.set(store.elementCode, store);
  }

  tryGet(elementCode: string): WorkbookDocumentStore | undefined {
    return this.stores.get(elementCode);
  }
}
