import { useEffect, useId, useMemo, useRef, useState, type JSX, type PointerEvent, type RefObject } from "react";
import { type PosEvidenceInput, type PosEvidenceRegion, type PosDocumentEvidence } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { COUNT_VIEW, useWorkbookView } from "../workbooks/workbookViewMemory";
import { PosEvidencesTable } from "./posEvidencesTable";
import { evidencesOfDocument, withEvidenceAdded, withEvidenceInput, withEvidenceRegion, withoutEvidence } from "./posDocumentEvidences";
import { PAGE_WIDTH_ZOOM, PosPageControls, PosZoomControls, ZOOM_STEPS } from "./posDocumentControls";
import { PosDocumentPage, type PosPageTarget } from "./posDocumentPage";
import { closePages, openPages, type PosPageFile, type PosPageSource } from "./posDocumentPages";
import { PosDocumentSearch } from "./posDocumentSearch";
import { POSIcon } from "./posIcons";
import { downloadMarkedPages } from "./posMarkedPages";
import { usePosTablePages } from "./posTablePages";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";
import "../welcome/css/newProjectModal.css";
import "./css/posDocumentEditor.css";

interface PosDocumentEditorProps {
  file: PosPageFile;
  mefPatch?: (mutator: Mutator) => void;
  onClose: () => void;
}

interface PosOpenedPages {
  source?: PosPageSource;
  problem?: string;
}

interface PosMarkedPagesState {
  isRunning: boolean;
  problem?: string;
}

const CONTROLS = "button:not(:disabled), input:not(:disabled), [tabindex='0']";

function useOpenedPages({ kind, url }: PosPageFile): PosOpenedPages {
  const [opened, setOpened] = useState<PosOpenedPages>({});
  useEffect(() => {
    let isCurrent = true;
    const opening = openPages({ kind, url });
    opening.then(
      (source) => { if (isCurrent) setOpened({ source }); },
      (error: Error) => { if (isCurrent) setOpened({ problem: error.message }); },
    );
    return () => {
      isCurrent = false;
      void opening.then(closePages, () => undefined);
    };
  }, [kind, url]);
  return opened;
}

function useDialog(dialog: RefObject<HTMLElement>, onClose: () => void): void {
  useEffect(() => {
    const opener = document.activeElement;
    const { overflow } = document.body.style;
    dialog.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [dialog]);

  useEffect(() => {
    function keepFocusInside(event: KeyboardEvent): void {
      const controls = [...(dialog.current?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])].filter((control) => control.getClientRects().length > 0);
      const place = controls.findIndex((control) => control === document.activeElement);
      const isAtEnd = place < 0 || place === (event.shiftKey ? 0 : controls.length - 1);
      if (!isAtEnd) return;
      event.preventDefault();
      controls.at(event.shiftKey ? -1 : 0)?.focus();
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
      else if (event.key === "Tab") keepFocusInside(event);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dialog, onClose]);
}

function PosDocumentEditor({ file, mefPatch, onClose }: PosDocumentEditorProps): JSX.Element {
  const { pos } = usePosWorkbook();
  const dialog = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const isBackdropPressed = useRef(false);
  const titleId = useId();
  const evidences = useMemo(() => evidencesOfDocument(pos, file.id), [pos, file.id]);
  const { source, problem } = useOpenedPages(file);
  const [firstPage] = useState(() => evidences.at(0)?.page ?? 1);
  const [savedPage, setSavedPage] = useWorkbookView(`draft.document.${file.id}.page`, firstPage, COUNT_VIEW);
  const [savedZoom, setSavedZoom] = useWorkbookView("draft.document.zoom", PAGE_WIDTH_ZOOM, COUNT_VIEW);
  const pages = usePosTablePages(`draft.document.${file.id}.evidences.page`, evidences.length);
  const [target, setTarget] = useState<PosPageTarget>(() => ({ region: evidences.find((evidence) => evidence.page === savedPage)?.region }));
  const [selectedId, setSelectedId] = useState<string>();
  const [markedPages, setMarkedPages] = useState<PosMarkedPagesState>({ isRunning: false });
  const page = Math.min(Math.max(1, savedPage), source?.pageCount ?? savedPage);
  const zoom = ZOOM_STEPS.includes(savedZoom) ? savedZoom : PAGE_WIDTH_ZOOM;
  const editable = mefPatch !== undefined;
  const isPdf = file.kind === "pdf";

  useDialog(dialog, onClose);

  useEffect(() => {
    if (document.activeElement === document.body) dialog.current?.focus();
  }, [evidences.length]);

  function showPage(next: number, nextTarget: PosPageTarget = {}): void {
    setSavedPage(next);
    setTarget(nextTarget);
  }
  function turnTo(next: number): void {
    setSelectedId(undefined);
    showPage(next);
  }
  function select(uuid: string | undefined): void {
    const place = evidences.findIndex((evidence) => evidence.uuid === uuid);
    setSelectedId(uuid);
    if (place >= 0) pages.show(Math.floor(place / pages.size));
  }
  function showEvidence(evidence: PosDocumentEvidence): void {
    setSelectedId(evidence.uuid);
    showPage(evidence.page, { region: evidence.region });
  }
  function draw(region: PosEvidenceRegion): void {
    const uuid = crypto.randomUUID();
    mefPatch?.((draft) => withEvidenceAdded(draft, { uuid, documentId: file.id, page, region }));
    setSelectedId(uuid);
    pages.show(Math.floor(evidences.length / pages.size));
  }
  function change(uuid: string, region: PosEvidenceRegion): void {
    mefPatch?.((draft) => withEvidenceRegion(draft, uuid, region));
  }
  function toggle(uuid: string, input: PosEvidenceInput, supported: boolean): void {
    mefPatch?.((draft) => withEvidenceInput(draft, uuid, input, supported));
  }
  function remove(uuid: string): void {
    mefPatch?.((draft) => withoutEvidence(draft, uuid));
    if (uuid === selectedId) setSelectedId(undefined);
  }
  function download(): void {
    if (source === undefined) return;
    setMarkedPages({ isRunning: true });
    downloadMarkedPages(file, source, evidences).then(
      () => setMarkedPages({ isRunning: false }),
      () => setMarkedPages({ isRunning: false, problem: "The marked pages could not be made." }),
    );
  }

  function onBackdropPress(event: PointerEvent<HTMLDivElement>): void {
    isBackdropPressed.current = event.target === event.currentTarget;
  }
  function onBackdropClick(): void {
    if (isBackdropPressed.current) onClose();
    isBackdropPressed.current = false;
  }

  return (
    <div className="modal__backdrop" onPointerDownCapture={onBackdropPress} onClick={onBackdropClick}>
      <div ref={dialog} className="modal pos-doceditor" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="pos-doceditor__head">
          <h2 id={titleId} className="pos-doceditor__title">{file.name}</h2>
          <button type="button" className="modal__close" aria-label="Close" title="Close" onClick={onClose}><POSIcon.Close /></button>
        </div>
        <div className="pos-doceditor__body">
          <div className="pos-doceditor__document">
            {source === undefined ? (
              <div className="pos-docview pos-docview--empty">
                {problem === undefined ? <p className="posmuted">Opening the document</p> : <p className="pos-doceditor__problem" role="alert">{problem}</p>}
              </div>
            ) : (
              <>
                <div className="pos-docbar">
                  {isPdf && <PosDocumentSearch source={source} onShow={(hit) => { setSelectedId(undefined); showPage(hit.page, { region: hit.region, isFoundText: true }); }} />}
                  {isPdf && <PosPageControls page={page} pageCount={source.pageCount} onShow={turnTo} />}
                  <PosZoomControls zoom={zoom} onZoom={setSavedZoom} />
                </div>
                <PosDocumentPage
                  view={view}
                  source={source}
                  page={page}
                  zoom={zoom}
                  target={target}
                  evidences={evidences.filter((evidence) => evidence.page === page)}
                  selectedId={selectedId}
                  editable={editable}
                  onPress={() => setTarget({})}
                  onSelect={select}
                  onDraw={draw}
                  onChange={change}
                  onRemove={remove}
                />
              </>
            )}
          </div>
          <div className="pos-doceditor__evidences">
            <div className="pos-doceditor__evidenceshead">
              <h3>Evidences</h3>
              <button type="button" className="posnav__btn" disabled={source === undefined || evidences.length === 0 || markedPages.isRunning} onClick={download}>
                <POSIcon.Download /> {markedPages.isRunning ? "Preparing the pages" : "Download marked pages"}
              </button>
            </div>
            {markedPages.problem !== undefined && <p className="pos-doceditor__problem" role="alert">{markedPages.problem}</p>}
            <PosEvidencesTable
              evidences={evidences}
              pages={pages}
              hasPages={isPdf}
              selectedId={selectedId}
              editable={editable}
              onShow={showEvidence}
              onToggle={toggle}
              onRemove={remove}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export { PosDocumentEditor };
