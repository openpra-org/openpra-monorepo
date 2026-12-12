import { stringifyJson } from "interfaces-shared-types/json";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { JSX, useId } from "react";
import { ESQIcon } from "./esqIcons";
import { useEsqWorkbook } from "./esqWorkbookContext";
import { generateEsqReport } from "./esqDocx";
import { useLinkedRevisionsReader } from "../workbooks/useLinkedRevisionsReader";
import { CAPABILITY_CATEGORIES, ESQ_TOC, PLANT_STAGES, type Stage, type CapabilityCategory } from "./esqViewData";
import { type CcScore } from "./esqSelectors";

function DraftScreen({ cc, scores, stage, setCcId, setStage, onSubmitDraft, canSubmit, documents }: {
  cc: CapabilityCategory;
  scores: CcScore;
  stage: Stage;
  setCcId: (id: string) => void;
  setStage: (stage: Stage) => void;
  onSubmitDraft: () => void;
  canSubmit: boolean;
  documents: JSX.Element | null;
}): JSX.Element {
  const { esq, editable, mutateEsq } = useEsqWorkbook();
  const readLinked = useLinkedRevisionsReader();
  const ccFieldId = useId();
  const stageFieldId = useId();
  const ready = scores.blocked === 0 && scores.warn === 0;
  function onCcChange(id: string): void {
    if (!editable) return;
    setCcId(id);
    mutateEsq((draft) => ({ ...draft, capabilityCategory: id === "cc-i" ? "CC-I" : "CC-II" }));
  }
  function onStageChange(id: string): void {
    if (!editable) return;
    const next: Stage = id === "operational" ? "operational" : "pre_operational";
    setStage(next);
    mutateEsq((draft) => ({ ...draft, plantStage: next === "operational" ? "OPERATIONAL" : "PRE_OPERATIONAL" }));
  }
  function downloadJson(): void {
    const blob = new Blob([stringifyJson(esq, 2)!], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${esq.name} — ESQ Analysis.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
  return (
    <div className="esq-draft">
      <div className="posgen">
        <div className="posgen__preview" aria-hidden="true">
          <div className="posgen__preview-eyebrow">Generated preview · Word output</div>
          <h1>{esq.name}</h1>
          <h2>Preliminary Event Sequence Quantification</h2>
          <h3>Table of contents</h3>
          <div className="posgen__preview-toc">
            {ESQ_TOC.map(([tt, p], i) => (
              <div key={i} className="posgen__preview-toc-row"><span>{tt}</span><span>{p}</span></div>
            ))}
          </div>
        </div>

        <div className="posgen__side">
          <div className="posgen__readout">
            <WorkbookSectionHeading title="Conformance check" level={3} className="posgen__readout-h" />
            <div className="posgen__bar">
              <label className="posgen__bar-label" htmlFor={ccFieldId}>Capability category</label>
              <select id={ccFieldId} className="posfield__select esq-draft__select" value={cc.id} disabled={!editable} onChange={(event) => onCcChange(event.target.value)}>
                {CAPABILITY_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.name} · {category.tag}</option>)}
              </select>
            </div>
            <div className="posgen__bar">
              <label className="posgen__bar-label" htmlFor={stageFieldId}>Plant stage</label>
              <select id={stageFieldId} className="posfield__select esq-draft__select" value={stage} disabled={!editable} onChange={(event) => onStageChange(event.target.value)}>
                {PLANT_STAGES.map((option) => <option key={option.id} value={option.id}>{option.title}</option>)}
              </select>
            </div>
            <div className="posgen__bar"><span className="posgen__bar-label">Items satisfied</span><span className="posmono">{scores.met} / {scores.applicable}</span></div>
            {scores.warn > 0 && <div className="posgen__bar"><span className="posgen__bar-label" style={{ color: "var(--color-warning)" }}>Needs attention</span><span className="posmono">{scores.warn}</span></div>}
            {scores.na > 0 && <div className="posgen__bar"><span className="posgen__bar-label">Not applicable, stage</span><span className="posmono">{scores.na}</span></div>}
          </div>

          <div className="posgen__readout">
            <WorkbookSectionHeading title="Draft submission" level={3} className="posgen__readout-h" />
            <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "var(--color-text-muted)", lineHeight: 1.5 }}>
              {ready
                ? <>All applicable items pass at <strong>{cc.name}</strong>. The draft locks Steps 1 to 10 and moves to <strong>Internal Technical Review</strong>.</>
                : <>{scores.warn} item{scores.warn === 1 ? "" : "s"} need attention. A working draft is fine, but approval waits.</>}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {canSubmit && <button type="button" className="posnav__btn posnav__btn--primary" onClick={onSubmitDraft}><ESQIcon.Send /> Submit draft to internal review</button>}
              <button type="button" className="posnav__btn" onClick={() => { void readLinked().then((linked) => generateEsqReport(esq, false, linked)); }}><ESQIcon.Download /> Download draft (.docx)</button>
              <button type="button" className="posnav__btn" onClick={downloadJson}><ESQIcon.Download /> Download JSON</button>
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
        <p className="hrempty__hint">This step is part of the Event Sequence Quantification workflow.</p>
      </div>
    </div>
  );
}

export { DraftScreen, PlaceholderScreen };
