import { useState, type JSX } from "react";
import { type PlantOperatingState, type PosDecayHeatMethod } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { openBarriers, sourceBarriers } from "./posBarriers";
import {
  DECAY_HEAT_METHODS,
  DECAY_HEAT_METHOD_NAMES,
  canCalculateDecayHeat,
  decayHeatMethod,
  decayHeatMw,
  hasDecayHeat,
  isAtPower,
  withDaysAtPower,
  withDecayHeat,
  withDecayHeatCalculated,
  withDecayHeatMethod,
  withHoursAfterShutdown,
} from "./posDecayHeat";
import { PosNumberBox } from "./posNumberBox";
import { PosOpenBarriersField } from "./posOpenBarriersField";
import {
  OPERATING_MODES,
  OPERATING_MODE_NAMES,
  TEMPERATURE_UNITS,
  reasonsNotKept,
  stateTemperature,
  temperatureUnit,
  withBarrierOpen,
  withOperatingMode,
  withReasonNotKept,
  withStateAdded,
  withStateEdited,
  withStateKept,
  withStateRemoved,
  withTemperature,
} from "./posOperatingStates";
import { POS_CARDS, POS_FIELDS } from "./posPlaces";
import { radioactiveSources } from "./posRadioactiveSources";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSerialCell } from "./posSerialCell";
import { PosSignButton } from "./posSignButton";
import { PosTableFoot, usePosTablePages } from "./posTablePages";
import { PosTextBox } from "./posTextBox";
import { typedValueRange, valueRangeText } from "./posValueRange";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";

interface OperatingStateRowProps {
  state: PlantOperatingState;
  place: number;
  barriers: string[];
  reason: string | undefined;
  calculated: boolean;
  editable: boolean;
  change: (mutator: Mutator) => void;
}

function OperatingStateRow({ state, place, barriers, reason, calculated, editable, change }: OperatingStateRowProps): JSX.Element {
  const { pos } = usePosWorkbook();
  const { uuid } = state;
  const unit = temperatureUnit(pos);
  const temperature = valueRangeText(stateTemperature(state, unit));
  const decayHeat = decayHeatMw(pos, state);
  const atPower = isAtPower(state);
  const kept = reason === undefined;

  return (
    <tr className={kept ? undefined : "pos-states__out"}>
      <PosSerialCell place={place} />
      <td><input type="checkbox" className="pos-states__kept" aria-label={POS_FIELDS.keepState(place)} checked={kept} disabled={!editable} onChange={(event) => { const next = event.target.checked; change((draft) => withStateKept(draft, uuid, next)); }} /></td>
      <td><PosTextBox label={POS_FIELDS.stateName(place)} value={state.name} disabled={!editable} onCommit={(name) => change((draft) => withStateEdited(draft, uuid, { name }))} /></td>
      <td>
        <select
          className="posfield__select"
          aria-label={`Mode of state ${place}`}
          value={state.operatingMode}
          disabled={!editable}
          onChange={(event) => {
            const mode = OPERATING_MODES.find((option) => option === event.target.value);
            if (mode !== undefined) change((draft) => withOperatingMode(draft, uuid, mode));
          }}
        >
          {OPERATING_MODES.map((mode) => <option key={mode} value={mode}>{OPERATING_MODE_NAMES[mode]}</option>)}
        </select>
      </td>
      <td>
        <PosTextBox
          label={POS_FIELDS.stateTemperature(place)}
          value={temperature}
          disabled={!editable}
          read={(text) => typedValueRange(text, temperature)}
          onCommit={(text) => change((draft) => withTemperature(draft, uuid, text, unit))}
        />
      </td>
      <td><PosOpenBarriersField label={`Open barriers of state ${place}`} barriers={barriers} open={openBarriers(state)} disabled={!editable} onToggle={(barrier, open) => change((draft) => withBarrierOpen(draft, uuid, barrier, open))} /></td>
      {calculated && (
        <td className="pos-states__value">
          {atPower ? <span>—</span> : <PosNumberBox label={POS_FIELDS.stateShutdownHours(place)} value={state.meanTimeAfterShutdownHours} disabled={!editable} onCommit={(hours) => change((draft) => withHoursAfterShutdown(draft, uuid, hours))} />}
        </td>
      )}
      <td className="pos-states__value">
        {atPower && <span>—</span>}
        {!atPower && calculated && <span>{decayHeat}</span>}
        {!atPower && !calculated && <PosNumberBox label={POS_FIELDS.stateDecayHeat(place)} value={decayHeat} disabled={!editable} allowZero onCommit={(mw) => change((draft) => withDecayHeat(draft, uuid, mw))} />}
      </td>
      <td className="pos-states__reason">{!kept && <PosTextBox label={POS_FIELDS.stateReason(place)} value={reason} disabled={!editable} onCommit={(text) => change((draft) => withReasonNotKept(draft, uuid, text))} />}</td>
      <td>{editable && <PosSignButton sign="minus" label={`Remove ${state.name.length > 0 ? state.name : `state ${place}`}`} onClick={() => change((draft) => withStateRemoved(draft, uuid))} />}</td>
    </tr>
  );
}

function PosOperatingStatesCard({ canEdit, mefPatch }: { canEdit: boolean; mefPatch?: (mutator: Mutator) => void }): JSX.Element {
  const { pos } = usePosWorkbook();
  const [askedMethod, setAskedMethod] = useState<PosDecayHeatMethod>();
  const states = pos.plantOperatingStates;
  const pages = usePosTablePages("states.page", states.length);
  const editable = canEdit && mefPatch !== undefined;
  const unit = temperatureUnit(pos);
  const method = decayHeatMethod(pos);
  const calculated = method !== "TYPED";
  const barriers = sourceBarriers(radioactiveSources(pos));
  const reasons = reasonsNotKept(pos);

  function change(mutator: Mutator): void {
    if (!canEdit || mefPatch === undefined) return;
    mefPatch(mutator);
  }
  function addState(): void {
    const uuid = crypto.randomUUID();
    change((draft) => withStateAdded(draft, uuid));
  }
  function setMethod(next: PosDecayHeatMethod): void {
    setAskedMethod(undefined);
    if (next !== method) change((draft) => withDecayHeatMethod(draft, next));
  }
  function chooseMethod(next: PosDecayHeatMethod): void {
    if (!calculated && next !== method && hasDecayHeat(pos)) setAskedMethod(next);
    else setMethod(next);
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title={POS_CARDS.states} /></div>
      <div className="pos-toolbar">
        <label className="pos-toolbar__field">
          Temperature unit
          <select
            className="posfield__select"
            value={unit}
            disabled={!editable}
            onChange={(event) => {
              const next = TEMPERATURE_UNITS.find((option) => option === event.target.value);
              if (next !== undefined) change((draft) => ({ ...draft, temperatureUnit: next }));
            }}
          >
            {TEMPERATURE_UNITS.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <label className="pos-toolbar__field">
          Decay heat
          <select
            className="posfield__select"
            value={askedMethod ?? method}
            disabled={!editable}
            onChange={(event) => {
              const next = DECAY_HEAT_METHODS.find((option) => option === event.target.value);
              if (next !== undefined) chooseMethod(next);
            }}
          >
            {DECAY_HEAT_METHODS.map((option) => <option key={option} value={option}>{DECAY_HEAT_METHOD_NAMES[option]}</option>)}
          </select>
        </label>
        {method === "WIGNER_WAY" && (
          <div className="pos-toolbar__field">
            {POS_FIELDS.daysAtPower}
            <PosNumberBox label={POS_FIELDS.daysAtPower} value={pos.decayHeatOperatingDays} disabled={!editable} onCommit={(days) => change((draft) => withDaysAtPower(draft, days))} />
          </div>
        )}
        {calculated && editable && <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" disabled={!canCalculateDecayHeat(pos)} onClick={() => change(withDecayHeatCalculated)}>{POS_FIELDS.calculateDecayHeat}</button>}
        {askedMethod !== undefined && (
          <div className="pos-toolbar__confirm" role="group" aria-label="Replace the typed values">
            <span>Replace the typed values?</span>
            <PosSignButton sign="tick" label="Replace the values" onClick={() => setMethod(askedMethod)} />
            <PosSignButton sign="cross" label="Keep the values" focused onClick={() => setAskedMethod(undefined)} />
          </div>
        )}
      </div>
      <div className="pos-tablewrap">
        <table className={`postable pos-datatable pos-states${calculated ? " pos-states--calculated" : ""}`} aria-label={POS_CARDS.states}>
          <colgroup>
            <col className="pos-col--serial" />
            <col className="pos-col--kept" />
            <col />
            <col className="pos-col--mode" />
            <col className="pos-col--temperature" />
            <col className="pos-col--barriers" />
            {calculated && <col className="pos-col--hours" />}
            <col className="pos-col--heat" />
            <col className="pos-col--reason" />
            <col className="pos-col--remove" />
          </colgroup>
          <thead>
            <tr>
              <th aria-label="Number" />
              <th>Kept</th>
              <th>State</th>
              <th>Mode</th>
              <th>Temp ({unit})</th>
              <th>Open barriers</th>
              {calculated && <th>Hours after shut{"\u00ad"}down</th>}
              <th>Decay heat (MW)</th>
              <th>Reason for exclusion</th>
              <th aria-label="Remove" />
            </tr>
          </thead>
          <tbody>
            {states.slice(pages.first, pages.end).map((state, offset) => (
              <OperatingStateRow key={state.uuid} state={state} place={pages.first + offset + 1} barriers={barriers} reason={reasons.get(state.uuid)} calculated={calculated} editable={editable} change={change} />
            ))}
          </tbody>
        </table>
      </div>
      <PosTableFoot pages={pages} noun="states" add={editable ? { label: POS_FIELDS.addState, onAdd: addState } : undefined} />
    </div>
  );
}

export { PosOperatingStatesCard };
