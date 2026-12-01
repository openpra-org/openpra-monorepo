import { JSX, useEffect, useState } from "react";
import { type Project } from "interfaces-shared-types";
import { CloseIcon } from "../welcome/icons";
import { Toggle } from "../settings/toggle";
import { exportProjectBundle } from "./projectBundleApi";
import "./css/exportProjectModal.css";

function ExportProjectModal({
  project,
  onClose,
  onExported,
}: {
  project: Project;
  onClose: () => void;
  onExported: () => void;
}): JSX.Element {
  const [documents, setDocuments] = useState(true);
  const [analysisRuns, setAnalysisRuns] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape" && !pending) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  }, [onClose, pending]);

  function submit(): void {
    setPending(true);
    setError("");
    exportProjectBundle(project, { documents, analysisRuns })
      .then(() => { onExported(); })
      .catch((err: Error) => { setError(err.message.length > 0 ? err.message : "Could not export the project"); })
      .finally(() => { setPending(false); });
  }

  return (
    <div
      className="modal__backdrop"
      onClick={(e) => { if (e.target === e.currentTarget && !pending) onClose(); }}
    >
      <div className="modal modal--sm" role="dialog" aria-modal="true" aria-labelledby="bx-title">
        <div className="modal__head">
          <div>
            <h2 className="modal__title" id="bx-title">Export project</h2>
          </div>
          <button type="button" className="modal__close" onClick={onClose} aria-label="Close" disabled={pending}>
            <CloseIcon />
          </button>
        </div>
        <div className="modal__body bundle-export">
          <div className="bundle-export__row">
            <span className="bundle-export__label">Documents</span>
            <Toggle checked={documents} onChange={setDocuments} label="Documents" disabled={pending} />
          </div>
          <div className="bundle-export__row">
            <span className="bundle-export__label">Analysis runs</span>
            <Toggle checked={analysisRuns} onChange={setAnalysisRuns} label="Analysis runs" disabled={pending} />
          </div>
          {error && <div className="field__error">{error}</div>}
        </div>
        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={pending}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary" onClick={submit} disabled={pending}>
            {pending ? "Exporting…" : "Export"}
          </button>
        </div>
      </div>
    </div>
  );
}

export { ExportProjectModal };
