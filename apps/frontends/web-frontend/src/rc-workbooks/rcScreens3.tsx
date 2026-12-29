import { JSX, useId } from "react";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { useLinkedRevisionsReader } from "../workbooks/useLinkedRevisionsReader";
import { generateRcReport } from "./rcDocx";
import { RCIcon } from "./rcIcons";
import { RcQuantificationPanel } from "./rcQuantification";
import { type CcScore } from "./rcSelectors";
import {
  CAPABILITY_CATEGORIES,
  PLANT_STAGES,
  RC_TOC,
  type CapabilityCategory,
  type ConformanceItem,
} from "./rcViewData";
import { useRcWorkbook } from "./rcWorkbookContext";

function QuantifyScreen({ onOpenStep }: { onOpenStep: (id: string) => void }): JSX.Element {
  return <RcQuantificationPanel onOpenStep={onOpenStep} />;
}

function DraftScreen({ cc, scores, conformance, onSubmitDraft, canSubmit, documents }: {
  cc: CapabilityCategory;
  scores: CcScore;
  conformance: ConformanceItem[];
  onSubmitDraft: () => void;
  canSubmit: boolean;
  documents: JSX.Element | null;
}): JSX.Element {
  const { rc, editable, mutateRc } = useRcWorkbook();
  const readLinked = useLinkedRevisionsReader();
  const ccFieldId = useId();
  const stageFieldId = useId();
  const stage = rc.plantStage === "OPERATIONAL" ? "operational" : "pre_operational";
  function onCcChange(id: string): void {
    if (!editable) return;
    mutateRc((draft) => ({ ...draft, capabilityCategory: id === "cc-i" ? "CC-I" : "CC-II" }));
  }
  function onStageChange(id: string): void {
    if (!editable) return;
    mutateRc((draft) => ({ ...draft, plantStage: id === "operational" ? "OPERATIONAL" : "PRE_OPERATIONAL" }));
  }
  function downloadJson(): void {
    const blob = new Blob([JSON.stringify(rc, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${rc.name} — RC Analysis.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
  return (
    <div className="rc-draft">
      <div className="posgen">
        <div className="posgen__preview" aria-hidden="true">
          <div className="posgen__preview-eyebrow">Generated preview · Word output</div>
          <h1>{rc.name}</h1>
          <h2>Preliminary Radiological Consequence Analysis</h2>
          <h3>Table of contents</h3>
          <div className="posgen__preview-toc">
            {RC_TOC.map(([tt, p], i) => (
              <div key={i} className="posgen__preview-toc-row"><span>{tt}</span><span>{p}</span></div>
            ))}
          </div>
        </div>

        <div className="posgen__side">
          <div className="posgen__readout">
            <WorkbookSectionHeading title="Conformance check" level={3} className="posgen__readout-h" />
            <div className="posgen__bar rc-draft__field">
              <label className="posgen__bar-label" htmlFor={ccFieldId}>Capability category</label>
              <select id={ccFieldId} className="posfield__select rc-draft__select" value={cc.id} disabled={!editable} onChange={(e) => onCcChange(e.target.value)}>
                {CAPABILITY_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.tag}</option>)}
              </select>
            </div>
            <div className="posgen__bar rc-draft__field">
              <label className="posgen__bar-label" htmlFor={stageFieldId}>Plant stage</label>
              <select id={stageFieldId} className="posfield__select rc-draft__select" value={stage} disabled={!editable} onChange={(e) => onStageChange(e.target.value)}>
                {PLANT_STAGES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="posgen__bar"><span className="posgen__bar-label">Items satisfied</span><span className="posmono">{scores.met} / {scores.total}</span></div>
            {scores.warn > 0 && <div className="posgen__bar"><span className="posgen__bar-label" style={{ color: "var(--color-warning)" }}>Needs attention</span><span className="posmono">{scores.warn}</span></div>}
          </div>

          <div className="posgen__readout">
            <WorkbookSectionHeading title="Draft submission" level={3} className="posgen__readout-h" />
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {canSubmit && <button type="button" className="posnav__btn posnav__btn--primary" onClick={onSubmitDraft}><RCIcon.Send /> Submit draft to internal review</button>}
              <button type="button" className="posnav__btn" onClick={() => { void readLinked().then((linked) => generateRcReport(rc, false, conformance, linked)); }}><RCIcon.Download /> Download draft (.docx)</button>
              <button type="button" className="posnav__btn" onClick={downloadJson}><RCIcon.Download /> Download JSON</button>
            </div>
          </div>
        </div>
      </div>
      {documents}
    </div>
  );
}

function PlaceholderScreen({ label }: { label: string }): JSX.Element {
  return (
    <div className="poscard">
      <div className="hrempty">
        <div className="hrempty__title">{label}</div>
      </div>
    </div>
  );
}

export { QuantifyScreen, DraftScreen, PlaceholderScreen };
