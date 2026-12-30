import { type CSSProperties, type JSX } from "react";
import { type PlantOperatingState, type PosOutageType } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { PosNumberBox } from "./posNumberBox";
import { reasonsNotKept } from "./posOperatingStates";
import { NO_REST_STATE, restOfYearState, stateYears, withHoursInState, withOutageTypes, withStateHours, yearValueText } from "./posOutageTypes";
import { OUTAGE_TYPES_PER_PAGE, POS_CARDS, POS_FIELDS, nameOr } from "./posPlaces";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSerialCell } from "./posSerialCell";
import { PosTableFoot, usePosTablePages } from "./posTablePages";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";

interface HoursCellProps {
  state: PlantOperatingState;
  type: PosOutageType;
  label: string;
  editable: boolean;
  change: (mutator: Mutator) => void;
}

function HoursCell({ state, type, label, editable, change }: HoursCellProps): JSX.Element {
  const entry = type.stateHours.find(({ posId }) => posId === state.uuid);
  if (entry?.valueFrom === "DA") return <span>{yearValueText(entry.hours)}</span>;
  return <PosNumberBox label={label} value={entry?.hours} disabled={!editable} onCommit={(hours) => change((draft) => withHoursInState(draft, type.uuid, state.uuid, hours))} />;
}

function PosStateHoursCard({ canEdit, mefPatch }: { canEdit: boolean; mefPatch?: (mutator: Mutator) => void }): JSX.Element {
  const { pos: saved, daOutages } = usePosWorkbook();
  const outages = daOutages ?? [];
  const pos = withStateHours(withOutageTypes(saved, outages), outages);
  const states = pos.plantOperatingStates;
  const types = pos.outageTypes ?? [];
  const pages = usePosTablePages("durations.states.page", states.length);
  const typePages = usePosTablePages("durations.types.page", types.length, OUTAGE_TYPES_PER_PAGE);
  const editable = canEdit && mefPatch !== undefined && daOutages !== undefined;
  const shownTypes = types.slice(typePages.first, typePages.end);
  const years = stateYears(pos);
  const reasons = reasonsNotKept(pos);
  const rest = restOfYearState(pos);
  const columnCount: CSSProperties & { "--pos-types": number } = { "--pos-types": shownTypes.length };
  const headRows = shownTypes.length > 0 ? 2 : 1;

  function change(mutator: Mutator): void {
    if (!editable || mefPatch === undefined) return;
    mefPatch((draft) => mutator(withOutageTypes(draft, outages)));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title={POS_CARDS.stateHours} /></div>
      <div className="pos-toolbar">
        <label className="pos-toolbar__field">
          Rest of the year
          <select className="posfield__select" value={rest?.uuid ?? NO_REST_STATE} disabled={!editable} onChange={(event) => { const restOfYearStateId = event.target.value; change((draft) => ({ ...draft, restOfYearStateId })); }}>
            <option value={NO_REST_STATE}>None</option>
            {states.map((state, index) => <option key={state.uuid} value={state.uuid}>{nameOr(state.name, `State ${index + 1}`)}</option>)}
          </select>
        </label>
      </div>
      <div className="pos-tablewrap">
        <table className="postable pos-datatable pos-hours" aria-label={POS_CARDS.stateHours} style={columnCount}>
          <colgroup>
            <col className="pos-col--serial" />
            <col />
            {shownTypes.map((type) => <col key={type.uuid} className="pos-col--type" />)}
            <col className="pos-col--year" />
            <col className="pos-col--entries" />
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={headRows} aria-label="Number" />
              <th rowSpan={headRows}>State</th>
              {shownTypes.length > 0 && <th className="pos-hours__group" colSpan={shownTypes.length}>Hours per outage</th>}
              <th rowSpan={headRows}>Hours per year</th>
              <th rowSpan={headRows}>Entries per year</th>
            </tr>
            {shownTypes.length > 0 && (
              <tr>{shownTypes.map((type) => <th key={type.uuid} className={`pos-hours__type${type.retained ? "" : " pos-hours__out"}`}>{type.name}</th>)}</tr>
            )}
          </thead>
          <tbody>
            {states.slice(pages.first, pages.end).map((state, offset) => {
              const place = pages.first + offset + 1;
              const isRest = state.uuid === rest?.uuid;
              const year = years.get(state.uuid) ?? { hours: 0, entries: 0 };
              return (
                <tr key={state.uuid} className={reasons.has(state.uuid) ? "pos-states__out" : undefined}>
                  <PosSerialCell place={place} />
                  <td className="pos-states__value"><span>{state.name}</span></td>
                  {shownTypes.map((type, column) => (
                    <td key={type.uuid} className={`pos-states__value${type.retained ? "" : " pos-hours__out"}`}>
                      {isRest ? <span>—</span> : <HoursCell state={state} type={type} label={POS_FIELDS.stateHours(nameOr(state.name, `state ${place}`), nameOr(type.name, `outage type ${typePages.first + column + 1}`))} editable={editable} change={change} />}
                    </td>
                  ))}
                  <td className={`pos-states__value${year.hours < 0 ? " pos-hours__over" : ""}`}><span>{yearValueText(year.hours)}</span></td>
                  <td className="pos-states__value"><span>{isRest ? "—" : yearValueText(year.entries)}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PosTableFoot pages={pages} noun="states" columns={{ pages: typePages, noun: "outage types" }} />
    </div>
  );
}

export { PosStateHoursCard };
