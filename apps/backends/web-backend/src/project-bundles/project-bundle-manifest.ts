import { z } from "zod";
import { PageLayoutSchema, RiskModeSchema, WorkbookStatusSchema } from "interfaces-shared-types";

const PROJECT_BUNDLE_FORMAT = "openpra-project-bundle";
const PROJECT_BUNDLE_FORMAT_VERSION = 1;
const MANIFEST_PATH = "manifest.json";
const PROJECT_PATH = "project.json";
const FINISHED_RUN_STATUSES = ["SUCCEEDED", "FAILED", "CANCELLED", "SKIPPED"] as const;
const LOWER_HEX_DIGITS = "0123456789abcdef";
const UUID_PART_LENGTHS = [8, 4, 4, 4, 12];

function isLowerHex(text: string): boolean {
  return text.length > 0 && Array.from(text).every((character) => LOWER_HEX_DIGITS.includes(character));
}

function isObjectIdText(text: string): boolean {
  return text.length === 24 && isLowerHex(text);
}

function isUuidText(text: string): boolean {
  const parts = text.split("-");
  return parts.length === UUID_PART_LENGTHS.length && parts.every((part, index) => part.length === UUID_PART_LENGTHS[index] && isLowerHex(part));
}

const ObjectIdTextSchema = z.string().refine(isObjectIdText, "Expected a 24 character hexadecimal id");
const UuidTextSchema = z.string().refine(isUuidText, "Expected a UUID");
const Sha256TextSchema = z.string().refine((text) => text.length === 64 && isLowerHex(text), "Expected a SHA-256 checksum");
const BundlePathSchema = z.string().min(1);

const BundleFileSchema = z.object({
  path: BundlePathSchema,
  size: z.number().int().nonnegative(),
  sha256: Sha256TextSchema,
});

const BundleHeaderSchema = z.object({
  format: z.string(),
  formatVersion: z.number().int(),
});

const BundleManifestSchema = z.object({
  format: z.literal(PROJECT_BUNDLE_FORMAT),
  formatVersion: z.literal(PROJECT_BUNDLE_FORMAT_VERSION),
  application: z.object({ name: z.string(), version: z.string() }),
  exportedAt: z.string(),
  includes: z.object({ documents: z.boolean(), analysisRuns: z.boolean() }),
  files: z.array(BundleFileSchema),
});

const BundleProjectSchema = z.object({
  id: ObjectIdTextSchema,
  name: z.string().trim().min(1),
  mode: RiskModeSchema,
  pageLayout: PageLayoutSchema,
  workbookIds: z.array(ObjectIdTextSchema),
});

const BundleDocumentSchema = z.object({
  documentId: UuidTextSchema,
  filename: z.string().min(1),
  mimeType: z.string().min(1),
  size: z.number().int().nonnegative(),
  details: z.record(z.string(), z.union([z.string(), z.boolean()])),
  path: BundlePathSchema.nullable(),
});

const BundleRunKindSchema = z.enum(["analysis", "consequence"]);

const BundleRunSchema = z.object({
  id: UuidTextSchema,
  kind: BundleRunKindSchema,
  batchId: UuidTextSchema.nullable(),
  path: BundlePathSchema.nullable(),
});

const BundleWorkbookSchema = z.object({
  id: ObjectIdTextSchema,
  elementCode: z.string().min(1),
  name: z.string().min(1),
  status: WorkbookStatusSchema,
  version: z.number().int().positive(),
  model: BundlePathSchema,
  documents: z.array(BundleDocumentSchema),
  runs: z.array(BundleRunSchema),
});

type BundleFile = z.infer<typeof BundleFileSchema>;
type BundleManifest = z.infer<typeof BundleManifestSchema>;
type BundleProject = z.infer<typeof BundleProjectSchema>;
type BundleDocument = z.infer<typeof BundleDocumentSchema>;
type BundleRun = z.infer<typeof BundleRunSchema>;
type BundleWorkbook = z.infer<typeof BundleWorkbookSchema>;

interface ProjectBundleOptions {
  documents: boolean;
  analysisRuns: boolean;
}

function workbookFolder(workbookId: string): string {
  return `workbooks/${workbookId}`;
}

function workbookPath(workbookId: string): string {
  return `${workbookFolder(workbookId)}/workbook.json`;
}

export {
  BundleHeaderSchema,
  BundleManifestSchema,
  BundleProjectSchema,
  BundleWorkbookSchema,
  FINISHED_RUN_STATUSES,
  MANIFEST_PATH,
  PROJECT_BUNDLE_FORMAT,
  PROJECT_BUNDLE_FORMAT_VERSION,
  PROJECT_PATH,
  workbookFolder,
  workbookPath,
};
export type {
  BundleDocument,
  BundleFile,
  BundleManifest,
  BundleProject,
  BundleRun,
  BundleWorkbook,
  ProjectBundleOptions,
};
