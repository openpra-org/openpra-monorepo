import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { JSX, useId } from "react";
import { RIIcon } from "./riIcons";
import { useRiWorkbook } from "./riWorkbookContext";
import { generateRiReport } from "./riDocx";
import { useLinkedRevisionsReader } from "../workbooks/useLinkedRevisionsReader";
import { CAPABILITY_CATEGORIES, PLANT_STAGES, RI_TOC, type CapabilityCategory } from "./riViewData";
import { type CcScore } from "./riSelectors";
import { CriteriaDrawer } from "./riScreens";

function DraftScreen({ cc, scores, onSubmitDraft, canSubmit, documents }: {
  cc: CapabilityCategory;
  scores: CcScore;
  onSubmitDraft: () => void;
  canSubmit: boolean;
  documents: JSX.Element | null;
}): JSX.Element {
  const { ri, editable, mutateRi, upstream } = useRiWorkbook();
  const readLinked = useLinkedRevisionsReader();
  const ccFieldId = useId();
  const stageFieldId = useId();
  const ready = scores.blocked === 0 && scores.warn === 0;
  const stage = ri.plantStage === "OPERATIONAL" ? "operational" : "pre_operational";
  function onCcChange(id: string): void {
    if (!editable) return;
    mutateRi((draft) => ({ ...draft, capabilityCategory: id === "cc-i" ? "CC-I" : "CC-II" }));
  }
  function onStageChange(id: string): void {
    if (!editable) return;
    mutateRi((draft) => ({ ...draft, plantStage: id === "operational" ? "OPERATIONAL" : "PRE_OPERATIONAL" }));
  }
  function downloadJson(): void {
    const blob = new Blob([JSON.stringify(ri, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${ri.name} — RI Analysis.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
  return (
    <div className="ri-draft">
      <div className="posgen">
        <div className="posgen__preview" aria-hidden="true">
          <div className="posgen__preview-eyebrow">Generated preview · Word output</div>
          <h1>{ri.name}</h1>
          <h2>Preliminary Risk Integration</h2>
          <h3>Table of contents</h3>
          <div className="posgen__preview-toc">
            {RI_TOC.map(([tt, p], i) => (
              <div key={i} className="posgen__preview-toc-row"><span>{tt}</span><span>{p}</span></div>
            ))}
          </div>
        </div>

        <div className="posgen__side">
          <div className="posgen__readout">
            <WorkbookSectionHeading title="Conformance check" level={3} className="posgen__readout-h" />
            <div className="posgen__bar">
              <label className="posgen__bar-label" htmlFor={ccFieldId}>Capability category</label>
              <select id={ccFieldId} className="posfield__select ri-draft__select" value={cc.id} disabled={!editable} onChange={(e) => onCcChange(e.target.value)}>
                {CAPABILITY_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.tag}</option>)}
              </select>
            </div>
            <div className="posgen__bar">
              <label className="posgen__bar-label" htmlFor={stageFieldId}>Plant stage</label>
              <select id={stageFieldId} className="posfield__select ri-draft__select" value={stage} disabled={!editable} onChange={(e) => onStageChange(e.target.value)}>
                {PLANT_STAGES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="posgen__bar"><span className="posgen__bar-label">Items satisfied</span><span className="posmono">{scores.met} / {scores.applicable}</span></div>
            {scores.warn > 0 && <div className="posgen__bar"><span className="posgen__bar-label" style={{ color: "var(--color-warning)" }}>Needs attention</span><span className="posmono">{scores.warn}</span></div>}
            {scores.na > 0 && <div className="posgen__bar"><span className="posgen__bar-label">Not applicable</span><span className="posmono">{scores.na}</span></div>}
          </div>

          <div className="posgen__readout">
            <WorkbookSectionHeading title="Draft submission" level={3} className="posgen__readout-h" />
            <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "var(--color-text-muted)", lineHeight: 1.5 }}>
              {ready
                ? <>All applicable items pass at <strong>{cc.name}</strong>. The draft locks Steps 1 to 6 and moves to <strong>Internal Technical Review</strong>.</>
                : <>{scores.warn} item{scores.warn === 1 ? "" : "s"} need attention. A working draft is fine, but approval waits.</>}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {canSubmit && <button type="button" className="posnav__btn posnav__btn--primary" onClick={onSubmitDraft}><RIIcon.Send /> Submit draft to internal review</button>}
              <button type="button" className="posnav__btn" onClick={() => { void readLinked().then((linked) => generateRiReport(ri, false, upstream, linked)); }}><RIIcon.Download /> Download draft (.docx)</button>
              <button type="button" className="posnav__btn" onClick={downloadJson}><RIIcon.Download /> Download JSON</button>
            </div>
          </div>
        </div>
      </div>
      {documents}
    </div>
  );
}

function DrawerContent({ onClose }: { onClose: () => void }): JSX.Element {
  return <CriteriaDrawer onClose={onClose} />;
}

function PlaceholderScreen({ label }: { label: string }): JSX.Element {
  return (
    <div className="poscard">
      <div className="hrempty">
        <div className="hrempty__title">{label}</div>
        <p className="hrempty__hint">This step is part of the Risk Integration workflow.</p>
      </div>
    </div>
  );
}

export { DraftScreen, DrawerContent, PlaceholderScreen };
