import { type JSX } from "react";
import { type PosOutageType } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { type PosDaOutage } from "./posDaLinks";
import { PosNumberBox } from "./posNumberBox";
import {
  hoursPerOutage,
  linkedDaOutage,
  outageHoursPerYear,
  withOutageTypeAdded,
  withOutageTypeEdited,
  withOutageTypeFromDa,
  withOutageTypeRemoved,
  withOutageTypeTyped,
  withOutageTypes,
  withStateHours,
  yearValueText,
} from "./posOutageTypes";
import { POS_CARDS, POS_FIELDS } from "./posPlaces";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSerialCell } from "./posSerialCell";
import { PosSignButton } from "./posSignButton";
import { PosTableFoot, usePosTablePages } from "./posTablePages";
import { PosTextBox } from "./posTextBox";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";

type OutageSourceKind = "TYPED" | "DA";

interface OutageTypeRowProps {
  type: PosOutageType;
  place: number;
  hours: number;
  hoursPerYear: number;
  linked: PosDaOutage | undefined;
  choices: PosDaOutage[];
  editable: boolean;
  change: (mutator: Mutator) => void;
}

function calculatedText(value: number): string {
  return value === 0 ? "" : yearValueText(value);
}

function OutageTypeRow({ type, place, hours, hoursPerYear, linked, choices, editable, change }: OutageTypeRowProps): JSX.Element {
  const { uuid, retained } = type;
  const fromDa = type.outageSource !== undefined;

  function chooseOutage(recordId: string): void {
    const outage = choices.find((option) => option.recordIds[0] === recordId);
    if (outage !== undefined) change((draft) => withOutageTypeFromDa(draft, uuid, outage));
  }
  function chooseSource(source: OutageSourceKind): void {
    const sameName = choices.find((option) => option.name === type.name) ?? choices[0];
    if (source === "TYPED") change((draft) => withOutageTypeTyped(draft, uuid));
    else if (sameName !== undefined) change((draft) => withOutageTypeFromDa(draft, uuid, sameName));
  }

  return (
    <tr className={retained ? undefined : "pos-states__out"}>
      <PosSerialCell place={place} />
      <td>
        <input
          type="checkbox"
          className="pos-states__kept"
          aria-label={POS_FIELDS.keepOutageType(place)}
          checked={retained}
          disabled={!editable}
          onChange={(event) => {
            const kept = event.target.checked;
            change((draft) => withOutageTypeEdited(draft, uuid, { retained: kept, justification: "" }));
          }}
        />
      </td>
      <td>
        {fromDa ? (
          <div className="pos-wrapselect">
            <span className="posfield__select" aria-hidden="true">{linked?.label ?? type.name}</span>
            <select aria-label={`DA outage of type ${place}`} value={linked?.recordIds[0] ?? ""} disabled={!editable} onChange={(event) => chooseOutage(event.target.value)}>
              {linked === undefined && <option value="">{type.name}</option>}
              {choices.map((option) => <option key={option.recordIds[0]} value={option.recordIds[0]}>{option.label}</option>)}
            </select>
          </div>
        ) : (
          <PosTextBox label={POS_FIELDS.outageTypeName(place)} value={type.name} disabled={!editable} onCommit={(name) => change((draft) => withOutageTypeEdited(draft, uuid, { name }))} />
        )}
      </td>
      <td>
        <select className="posfield__select" aria-label={`Source of outage type ${place}`} value={fromDa ? "DA" : "TYPED"} disabled={!editable} onChange={(event) => chooseSource(event.target.value === "DA" ? "DA" : "TYPED")}>
          <option value="TYPED">Typed</option>
          <option value="DA" disabled={!fromDa && choices.length === 0}>DA</option>
        </select>
      </td>
      <td className="pos-states__value">
        {fromDa ? <span>{yearValueText(type.outagesPerYear ?? 0)}</span> : <PosNumberBox label={POS_FIELDS.outagesPerYear(place)} value={type.outagesPerYear} disabled={!editable} onCommit={(outagesPerYear) => change((draft) => withOutageTypeEdited(draft, uuid, { outagesPerYear }))} />}
      </td>
      <td className="pos-states__value"><span>{calculatedText(hours)}</span></td>
      <td className="pos-states__value"><span>{calculatedText(hoursPerYear)}</span></td>
      <td className="pos-states__reason">
        {!retained && <PosTextBox label={POS_FIELDS.outageTypeReason(place)} value={type.justification} disabled={!editable} onCommit={(justification) => change((draft) => withOutageTypeEdited(draft, uuid, { justification }))} />}
      </td>
      <td>{editable && <PosSignButton sign="minus" label={`Remove ${type.name.length > 0 ? type.name : `outage type ${place}`}`} onClick={() => change((draft) => withOutageTypeRemoved(draft, uuid))} />}</td>
    </tr>
  );
}

function PosOutageTypesCard({ canEdit, mefPatch }: { canEdit: boolean; mefPatch?: (mutator: Mutator) => void }): JSX.Element {
  const { pos: saved, daOutages } = usePosWorkbook();
  const outages = daOutages ?? [];
  const pos = withStateHours(withOutageTypes(saved, outages), outages);
  const types = pos.outageTypes ?? [];
  const pages = usePosTablePages("durations.outages.page", types.length);
  const editable = canEdit && mefPatch !== undefined && daOutages !== undefined;
  const linkedOutages = types.map((type) => linkedDaOutage(type, outages));

  function change(mutator: Mutator): void {
    if (!editable || mefPatch === undefined) return;
    mefPatch((draft) => mutator(withOutageTypes(draft, outages)));
  }
  function addType(): void {
    const uuid = crypto.randomUUID();
    change((draft) => withOutageTypeAdded(draft, uuid));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title={POS_CARDS.outageTypes} /></div>
      <div className="pos-tablewrap">
        <table className="postable pos-datatable pos-outages" aria-label={POS_CARDS.outageTypes}>
          <colgroup>
            <col className="pos-col--serial" />
            <col className="pos-col--kept" />
            <col />
            <col className="pos-col--from" />
            <col className="pos-col--count" />
            <col className="pos-col--hours" />
            <col className="pos-col--year" />
            <col className="pos-col--reason" />
            <col className="pos-col--remove" />
          </colgroup>
          <thead>
            <tr>
              <th aria-label="Number" />
              <th>Kept</th>
              <th>Outage type</th>
              <th>From</th>
              <th>Outages per year</th>
              <th>Hours per outage</th>
              <th>Hours per year</th>
              <th>Reason for exclusion</th>
              <th aria-label="Remove" />
            </tr>
          </thead>
          <tbody>
            {types.slice(pages.first, pages.end).map((type, offset) => {
              const linked = linkedOutages[pages.first + offset];
              const choices = outages.filter((outage) => outage === linked || !linkedOutages.includes(outage));
              return <OutageTypeRow key={type.uuid} type={type} place={pages.first + offset + 1} hours={hoursPerOutage(pos, type)} hoursPerYear={outageHoursPerYear(pos, type)} linked={linked} choices={choices} editable={editable} change={change} />;
            })}
          </tbody>
        </table>
      </div>
      <PosTableFoot pages={pages} noun="outage types" add={editable ? { label: POS_FIELDS.addOutageType, onAdd: addType } : undefined} />
    </div>
  );
}

export { PosOutageTypesCard };
