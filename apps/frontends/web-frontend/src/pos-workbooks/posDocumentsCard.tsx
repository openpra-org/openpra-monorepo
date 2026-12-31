import { useRef, useState, type ChangeEvent, type JSX } from "react";
import { type ExampleDocumentRef, type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { evidenceCountText, evidencesOfDocument, withoutDocumentEvidences } from "./posDocumentEvidences";
import { PosDocumentEditor } from "./posDocumentEditor";
import { type PosPageFile } from "./posDocumentPages";
import { POSIcon } from "./posIcons";
import { POS_CARDS, POS_FIELDS } from "./posPlaces";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSignButton } from "./posSignButton";
import { POS_DOCUMENTS } from "./posViewData";
import { type PosDocumentEntry } from "./posWorkbookApi";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";

type PosDocumentKind = ExampleDocumentRef["kind"];

interface PosUploads {
  list: PosDocumentEntry[];
  canUpload: boolean;
  contentPath: (documentId: string) => string;
  onUpload: (file: File) => Promise<void>;
  onDelete: (documentId: string) => Promise<void>;
  onDownload: (documentId: string) => Promise<void>;
}

interface PosDocumentsCardProps {
  uploads?: PosUploads;
  canEdit: boolean;
  mefPatch?: (mutator: Mutator) => void;
  onAction: (message: string) => void;
}

interface PosListedDocument {
  id: string;
  name: string;
  kind: PosDocumentKind;
  details: string;
  isUpload: boolean;
  sourceUrl?: string;
  pages?: PosPageFile;
}

interface PosDocumentRowProps {
  document: PosListedDocument;
  evidenceCount: number;
  canEdit: boolean;
  canRemove: boolean;
  onOpen: () => void;
  onDownload: () => void;
  onRemove: () => void;
}

const DOCUMENT_ICONS: Record<PosDocumentKind, () => JSX.Element> = { doc: POSIcon.Doc, sheet: POSIcon.Sheet, image: POSIcon.Image };

const PAGE_KINDS: Partial<Record<string, PosPageFile["kind"]>> = { "application/pdf": "pdf", "image/png": "image", "image/jpeg": "image" };

function documentKind(mimeType: string): PosDocumentKind {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType === "text/csv" || mimeType.includes("spreadsheet") || mimeType.includes("excel")) return "sheet";
  return "doc";
}

function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function uploadedDocument({ documentId: id, filename: name, mimeType, size, uploadedBy }: PosDocumentEntry, contentPath: PosUploads["contentPath"]): PosListedDocument {
  const pageKind = PAGE_KINDS[mimeType];
  return {
    id,
    name,
    kind: documentKind(mimeType),
    details: `${sizeText(size)} · uploaded by @${uploadedBy}`,
    isUpload: true,
    pages: pageKind === undefined ? undefined : { id, name, kind: pageKind, url: contentPath(id) },
  };
}

function exampleDocument({ id, name, kind, sizeLabel, uploadedLabel, url }: Pick<ExampleDocumentRef, "id" | "name" | "kind" | "sizeLabel" | "uploadedLabel" | "url">): PosListedDocument {
  return {
    id,
    name,
    kind,
    details: `${sizeLabel} · ${uploadedLabel}`,
    isUpload: false,
    sourceUrl: url,
    pages: url === undefined || kind === "sheet" ? undefined : { id, name, kind: kind === "image" ? "image" : "pdf", url },
  };
}

function listedDocuments(pos: PlantOperatingStatesAnalysis, uploads: PosUploads | undefined): PosListedDocument[] {
  const examples = pos.exampleDocuments ?? [];
  if (uploads === undefined && examples.length === 0) {
    return POS_DOCUMENTS.map(({ size, uploaded, ...example }) => exampleDocument({ ...example, sizeLabel: size, uploadedLabel: uploaded }));
  }
  const uploaded = uploads === undefined ? [] : uploads.list.map((upload) => uploadedDocument(upload, uploads.contentPath));
  const shownExamples = examples.filter(({ id }) => uploaded.length === 0 || evidencesOfDocument(pos, id).length > 0);
  return [...uploaded, ...shownExamples.map(exampleDocument)];
}

function PosDocumentRow({ document, evidenceCount, canEdit, canRemove, onOpen, onDownload, onRemove }: PosDocumentRowProps): JSX.Element {
  const [isRemoving, setIsRemoving] = useState(false);
  const { name, kind, details, isUpload, sourceUrl, pages } = document;
  const Icon = DOCUMENT_ICONS[kind];

  return (
    <div className="posdoc">
      <div className="posdoc__icon"><Icon /></div>
      <div className="posdoc__main">
        <div className="posdoc__name">{name}</div>
        <div className="posdoc__meta">{evidenceCount === 0 ? details : `${details} · ${evidenceCountText(evidenceCount)}`}</div>
      </div>
      {isRemoving ? (
        <div className="pos-toolbar__confirm" role="group" aria-label="Remove the document">
          <span>{`Remove the document and its ${evidenceCountText(evidenceCount)}?`}</span>
          <PosSignButton sign="tick" label="Remove the document" onClick={onRemove} />
          <PosSignButton sign="cross" label="Keep the document" focused onClick={() => setIsRemoving(false)} />
        </div>
      ) : (
        <div className="posdoc__actions">
          {pages !== undefined && canEdit && (
            <button type="button" className="posnav__btn posnav__btn--sm" onClick={onOpen}><POSIcon.Pencil /> {POS_FIELDS.editDocument}</button>
          )}
          {pages !== undefined && !canEdit && evidenceCount > 0 && (
            <button type="button" className="posnav__btn posnav__btn--sm" onClick={onOpen}><POSIcon.Eye /> View evidences</button>
          )}
          {isUpload && (
            <button type="button" className="posnav__btn posnav__btn--sm" onClick={onDownload}><POSIcon.Eye /> Download</button>
          )}
          {isUpload && canRemove && (
            <button type="button" className="posnav__btn posnav__btn--sm" onClick={evidenceCount === 0 ? onRemove : () => setIsRemoving(true)}><POSIcon.Close /> Remove</button>
          )}
          {sourceUrl !== undefined && (
            <a className="posnav__btn posnav__btn--sm" href={sourceUrl} target="_blank" rel="noopener noreferrer"><POSIcon.Eye /> View source</a>
          )}
        </div>
      )}
    </div>
  );
}

function PosDocumentsCard({ uploads, canEdit, mefPatch, onAction }: PosDocumentsCardProps): JSX.Element {
  const { pos } = usePosWorkbook();
  const fileInput = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [openedId, setOpenedId] = useState<string>();
  const documents = listedDocuments(pos, uploads);
  const openedPages = documents.find(({ id }) => id === openedId)?.pages;
  const canUpload = uploads?.canUpload === true && canEdit;
  const patch = canEdit ? mefPatch : undefined;

  function reportProblem(text: string): (error: Error) => void {
    return (error) => onAction(error.message.length > 0 ? error.message : text);
  }
  function upload(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    if (file === undefined || uploads === undefined) return;
    setIsUploading(true);
    uploads.onUpload(file)
      .then(() => onAction("Document uploaded"), reportProblem("Upload failed"))
      .finally(() => {
        setIsUploading(false);
        if (fileInput.current !== null) fileInput.current.value = "";
      });
  }
  function remove(documentId: string): void {
    uploads?.onDelete(documentId).then(() => {
      patch?.((draft) => withoutDocumentEvidences(draft, documentId));
      onAction("Document removed");
    }, reportProblem("Delete failed"));
  }
  function download(documentId: string): void {
    uploads?.onDownload(documentId).catch(reportProblem("Download failed"));
  }

  return (
    <>
      <div className="poscard">
        <div className="poscard__head">
          <PosSectionHeading title={POS_CARDS.documents} />
          {canUpload && (
            <>
              <WorkbookInput ref={fileInput} type="file" hidden onChange={upload} />
              <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" disabled={isUploading} onClick={() => fileInput.current?.click()}>
                <POSIcon.Plus /> {isUploading ? "Uploading…" : POS_FIELDS.uploadDocument}
              </button>
            </>
          )}
        </div>
        <div className="posdoc-list">
          {documents.length === 0 && <p className="posmuted">No documents uploaded yet.</p>}
          {documents.map((document) => (
            <PosDocumentRow
              key={document.id}
              document={document}
              evidenceCount={evidencesOfDocument(pos, document.id).length}
              canEdit={patch !== undefined}
              canRemove={canUpload}
              onOpen={() => setOpenedId(document.id)}
              onDownload={() => download(document.id)}
              onRemove={() => remove(document.id)}
            />
          ))}
        </div>
      </div>
      {openedPages !== undefined && <PosDocumentEditor key={openedPages.id} file={openedPages} mefPatch={patch} onClose={() => setOpenedId(undefined)} />}
    </>
  );
}

export { PosDocumentsCard, type PosUploads };
