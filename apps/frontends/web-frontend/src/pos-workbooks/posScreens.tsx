import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { JSX, useId, useMemo, useState } from "react";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { type PlantIdentity } from "interfaces-mef-types/technical-element";
import { type Mutator } from "./useMefPatch";
import { requirementsMetText, type PosConformance } from "./posConformance";
import { POSIcon } from "./posIcons";
import { POS_CARDS, POS_FIELDS } from "./posPlaces";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSourcesCard } from "./posInterfaces";
import { PosRadioactiveSourcesCard } from "./posRadioactiveSourcesCard";
import { PosTextBox } from "./posTextBox";
import { PosOperatingStatesCard } from "./posOperatingStatesCard";
import { PosDecayHeatCurveCard } from "./posDecayHeatCurveCard";
import { PosAssumptionsCard } from "./posAssumptionsCard";
import { PosOutageTypesCard } from "./posOutageTypesCard";
import { PosStateHoursCard } from "./posStateHoursCard";
import { PosUncertainInputsCard } from "./posUncertainInputsCard";
import { PosStateRangesCard } from "./posStateRangesCard";
import { PosRiskEffectCard } from "./posRiskEffectCard";
import { withOutageTypes, withStateHours } from "./posOutageTypes";
import { decayHeatMethod, withDecayHeatInputChanged } from "./posDecayHeat";
import { THERMAL_POWER_UNIT, thermalPowerAmount } from "./posThermalPower";
import {
  CAPABILITY_CATEGORIES,
  INPUT_STEP_COUNT,
  PLANT_STAGES,
  ccIdToMef,
  stageToMef,
  type CapabilityCategory,
} from "./posViewData";
import { type Stage } from "./posSelectors";
import { usePosWorkbook } from "./posWorkbookContext";
import { computePosReportToc } from "./posDocx";
import "./css/posScreens.css";
import "./css/posStates.css";
import "./css/posDurations.css";
import "./css/posUncertainty.css";

interface ScreenProps {
  ccId: string;
  setCcId: (id: string) => void;
  stage: Stage;
  setStage: (s: Stage) => void;
  onAction: (msg: string) => void;
  mefPatch?: (mutator: Mutator) => void;
  mefPatchDebounced?: (mutator: Mutator) => void;
  canEdit: boolean;
}

function blankPlantIdentity(): PlantIdentity {
  return { name: "", vendor: "", reactorType: "", thermalPower: "", primaryCoolant: "" };
}

function setPlantIdentityField<K extends keyof PlantIdentity>(
  pos: PlantOperatingStatesAnalysis,
  key: K,
  value: PlantIdentity[K],
): PlantOperatingStatesAnalysis {
  const current = pos.metadata.plantIdentity ?? blankPlantIdentity();
  return {
    ...pos,
    metadata: {
      ...pos.metadata,
      plantIdentity: { ...current, [key]: value },
    },
  };
}

function ThermalPowerField({ id, value, disabled, onCommit }: {
  id: string;
  value: string;
  disabled: boolean;
  onCommit: (value: string) => void;
}): JSX.Element {
  const [resets, setResets] = useState(0);
  const amount = thermalPowerAmount(value);

  function commit(text: string): void {
    const typed = text.split(",").join("").trim();
    const power = Number(typed);
    const accepted = typed.length === 0 || (power > 0 && Number.isFinite(power));
    if (typed === amount || !accepted) setResets((count) => count + 1);
    else onCommit(typed.length === 0 ? "" : `${typed} ${THERMAL_POWER_UNIT}`);
  }

  return (
    <div className="pos-plant__power">
      <WorkbookInput key={resets} id={id} className="posfield__input" inputMode="decimal" value={amount} disabled={disabled} onChange={(e) => commit(e.target.value)} />
      <span className="pos-plant__unit">{THERMAL_POWER_UNIT}</span>
    </div>
  );
}

function SetupScreen({ mefPatch, mefPatchDebounced, canEdit }: ScreenProps): JSX.Element {
  const { pos } = usePosWorkbook();
  const reactorTypeId = useId();
  const thermalPowerId = useId();
  const plant = pos.metadata.plantIdentity ?? blankPlantIdentity();
  const editable = canEdit && mefPatchDebounced !== undefined;

  function onPlantChange(key: "reactorType" | "thermalPower", value: string): void {
    if (!canEdit || mefPatchDebounced === undefined) return;
    mefPatchDebounced((draft) => {
      const next = setPlantIdentityField(draft, key, value);
      return key === "thermalPower" ? withDecayHeatInputChanged(next) : next;
    });
  }

  return (
    <fieldset className="possetup" disabled={!canEdit}>
      {!canEdit && (
        <div className="poscard" style={{ background: "var(--color-bg-to)" }}>
          <p className="poscard__sub" style={{ margin: 0 }}>Steps 1 through {INPUT_STEP_COUNT} are read only in this view.</p>
        </div>
      )}
      <PosSourcesCard canEdit={canEdit} mefPatch={mefPatch} />
      <div className="poscard">
        <div className="poscard__head"><PosSectionHeading title={POS_CARDS.plant} /></div>
        <div className="pos-plant">
          <div className="posfield">
            <label className="posfield__label" htmlFor={reactorTypeId}>Reactor type</label>
            <PosTextBox id={reactorTypeId} value={plant.reactorType} disabled={!editable} onCommit={(value) => onPlantChange("reactorType", value)} />
          </div>
          <div className="posfield">
            <label className="posfield__label" htmlFor={thermalPowerId}>{POS_FIELDS.thermalPower}</label>
            <ThermalPowerField id={thermalPowerId} value={plant.thermalPower} disabled={!editable} onCommit={(value) => onPlantChange("thermalPower", value)} />
          </div>
        </div>
      </div>
      <PosRadioactiveSourcesCard canEdit={canEdit} mefPatch={mefPatch} />
    </fieldset>
  );
}

function StatesScreen({ canEdit, mefPatch }: ScreenProps): JSX.Element {
  const { pos } = usePosWorkbook();
  return (
    <>
      <PosOperatingStatesCard canEdit={canEdit} mefPatch={mefPatch} />
      {decayHeatMethod(pos) === "PLANT_CURVE" && <PosDecayHeatCurveCard canEdit={canEdit} mefPatch={mefPatch} />}
      <PosAssumptionsCard canEdit={canEdit} mefPatch={mefPatch} />
    </>
  );
}

function DurationsScreen({ canEdit, mefPatch }: ScreenProps): JSX.Element {
  const { pos } = usePosWorkbook();
  return (
    <>
      <PosOutageTypesCard canEdit={canEdit} mefPatch={mefPatch} />
      {pos.plantOperatingStates.length > 0 && <PosStateHoursCard canEdit={canEdit} mefPatch={mefPatch} />}
    </>
  );
}

function UncertaintyScreen({ canEdit, mefPatch }: ScreenProps): JSX.Element {
  const { pos: saved, daOutages } = usePosWorkbook();
  const pos = useMemo(() => withStateHours(withOutageTypes(saved, daOutages ?? []), daOutages ?? []), [saved, daOutages]);
  return (
    <>
      <PosUncertainInputsCard pos={pos} canEdit={canEdit} mefPatch={mefPatch} />
      <PosStateRangesCard pos={pos} />
      <PosRiskEffectCard />
    </>
  );
}

function DraftScreen({
  cc,
  conformance,
  stage,
  setCcId,
  setStage,
  mefPatch,
  canEdit,
  onShowConformance,
  onGenerate,
  onSubmitDraft,
  canSubmit,
  documents,
}: {
  cc: CapabilityCategory;
  conformance: PosConformance;
  stage: Stage;
  setCcId: (id: string) => void;
  setStage: (s: Stage) => void;
  mefPatch?: (mutator: Mutator) => void;
  canEdit: boolean;
  onShowConformance: () => void;
  onGenerate: (final: boolean) => void;
  onSubmitDraft: () => void;
  canSubmit: boolean;
  documents: JSX.Element;
}): JSX.Element {
  const { pos } = usePosWorkbook();
  const ccFieldId = useId();
  const stageFieldId = useId();
  const hazardFieldId = useId();
  const openChecks = conformance.checks.filter(({ isMet }) => !isMet);
  const isReady = openChecks.every(({ place }) => place.stepId === "review");
  const notMet = conformance.requirements.filter(({ isMet }) => !isMet).length;
  const toc = computePosReportToc(pos);
  function onCcChange(id: string): void {
    if (!canEdit) return;
    setCcId(id);
    if (mefPatch === undefined) return;
    mefPatch((draft) => ({ ...draft, capabilityCategory: ccIdToMef(id) }));
  }
  function onStageChange(id: string): void {
    const next = PLANT_STAGES.find((option) => option.id === id);
    if (!canEdit || next === undefined) return;
    setStage(next.id);
    if (mefPatch === undefined) return;
    mefPatch((draft) => ({ ...draft, plantStage: stageToMef(next.id) }));
  }
  function onHazardChange(included: boolean): void {
    if (!canEdit || mefPatch === undefined) return;
    mefPatch((draft) => ({ ...draft, includesNonInternalHazardGroups: included }));
  }
  function downloadJson(): void {
    const blob = new Blob([JSON.stringify(pos, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${pos.name} — POS Analysis.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
  return (
    <div className="pos-draft">
      <div className="posgen">
        <div className="poscard" aria-hidden="true">
          <div className="pos-eyebrow">Generated preview · Word output</div>
          <div className="poscard__title">{pos.name}</div>
          <div className="posmuted">Plant Operating States Analysis</div>
          <div className="pos-eyebrow pos-preview__head">Table of contents</div>
          <div className="pos-preview__contents">
            {toc.map((entry) => (
              <div key={entry.title} className={`pos-preview__entry${entry.indent === 1 ? " pos-preview__entry--inner" : ""}`}>
                <span>{entry.title}</span>
                <span>{entry.page}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="posgen__side">
          <div className="poscard">
            <div className="poscard__head"><PosSectionHeading title={POS_CARDS.conformanceCheck} /></div>
            <div className="pos-facts">
              <div className="pos-fact">
                <label className="pos-fact__name" htmlFor={ccFieldId}>{POS_FIELDS.capabilityCategory}</label>
                <select id={ccFieldId} className="posfield__select pos-draft__select" value={cc.id} disabled={!canEdit} onChange={(e) => onCcChange(e.target.value)}>
                  {CAPABILITY_CATEGORIES.map((option) => <option key={option.id} value={option.id}>{option.name} · {option.tag}</option>)}
                </select>
              </div>
              <div className="pos-fact">
                <label className="pos-fact__name" htmlFor={stageFieldId}>{POS_FIELDS.plantStage}</label>
                <select id={stageFieldId} className="posfield__select pos-draft__select" value={stage} disabled={!canEdit} onChange={(e) => onStageChange(e.target.value)}>
                  {PLANT_STAGES.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              </div>
              <div className="pos-fact">
                <label className="pos-fact__name" htmlFor={hazardFieldId}>{POS_FIELDS.otherHazards}</label>
                <WorkbookInput id={hazardFieldId} type="checkbox" checked={pos.includesNonInternalHazardGroups} disabled={!canEdit || mefPatch === undefined} onChange={(e) => onHazardChange(e.target.checked)} />
              </div>
              <div className="pos-fact">
                <span className="pos-fact__name">Requirements met</span>
                <span className="pos-draft__met">
                  {requirementsMetText(conformance)}
                  {notMet > 0 && <button type="button" className="posnav__btn posnav__btn--sm" onClick={onShowConformance}>Show</button>}
                </span>
              </div>
            </div>
          </div>

          <div className="poscard">
            <div className="poscard__head"><PosSectionHeading title={canSubmit ? "Draft submission" : "Read-only draft preview"} /></div>
            <p className="pos-draft__note">
              {canSubmit ? (
                <>
                  {notMet > 0 && `${notMet} requirement${notMet === 1 ? " is" : "s are"} not met yet. `}
                  Producing the draft locks Steps 1–{INPUT_STEP_COUNT} and advances the workbook to <strong>Internal Technical Review</strong>.
                </>
              ) : (
                "Only the preparer or a co-preparer can submit the draft for internal review."
              )}
            </p>
            <div className="pos-draft__actions">
              {canSubmit && (
                <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" onClick={onSubmitDraft}>
                  <POSIcon.Send /> {isReady ? "Submit draft to internal review" : "Submit working draft to review"}
                </button>
              )}
              <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => onGenerate(notMet === 0)}>
                <POSIcon.Download /> Download draft (.docx)
              </button>
              <button type="button" className="posnav__btn posnav__btn--sm" onClick={downloadJson}>
                <POSIcon.Download /> Download JSON
              </button>
            </div>
          </div>
        </div>
      </div>
      {documents}
    </div>
  );
}

export {
  type ScreenProps,
  SetupScreen,
  StatesScreen,
  DurationsScreen,
  UncertaintyScreen,
  DraftScreen,
};
