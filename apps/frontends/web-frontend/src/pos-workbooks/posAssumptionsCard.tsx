import { type JSX } from "react";
import {
  IMPACTS,
  IMPACT_NAMES,
  assumptionClosure,
  assumptionStateId,
  posAssumptions,
  withAssumptionAdded,
  withAssumptionEdited,
  withAssumptionRemoved,
} from "./posAssumptions";
import { POS_CARDS, POS_FIELDS } from "./posPlaces";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSerialCell } from "./posSerialCell";
import { PosSignButton } from "./posSignButton";
import { PosTableFoot, usePosTablePages } from "./posTablePages";
import { PosTextBox } from "./posTextBox";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";

function PosAssumptionsCard({ canEdit, mefPatch }: { canEdit: boolean; mefPatch?: (mutator: Mutator) => void }): JSX.Element {
  const { pos } = usePosWorkbook();
  const assumptions = posAssumptions(pos);
  const pages = usePosTablePages("states.assumptions.page", assumptions.length);
  const editable = canEdit && mefPatch !== undefined;
  const states = pos.plantOperatingStates;

  function change(mutator: Mutator): void {
    if (!canEdit || mefPatch === undefined) return;
    mefPatch(mutator);
  }
  function addAssumption(): void {
    const uuid = crypto.randomUUID();
    change((draft) => withAssumptionAdded(draft, uuid));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title={POS_CARDS.assumptions} /></div>
      <div className="pos-tablewrap">
        <table className="postable pos-datatable pos-assumptions" aria-label={POS_CARDS.assumptions}>
          <colgroup>
            <col className="pos-col--serial" />
            <col className="pos-col--state" />
            <col />
            <col className="pos-col--closure" />
            <col className="pos-col--impact" />
            <col className="pos-col--remove" />
          </colgroup>
          <thead>
            <tr><th aria-label="Number" /><th>State</th><th>Assumption</th><th>Closure</th><th>Impact</th><th aria-label="Remove" /></tr>
          </thead>
          <tbody>
            {assumptions.slice(pages.first, pages.end).map((assumption, offset) => {
              const place = pages.first + offset + 1;
              const { uuid } = assumption;
              const state = states.find((option) => option.uuid === assumptionStateId(assumption));
              return (
                <tr key={uuid}>
                  <PosSerialCell place={place} />
                  <td>
                    <div className="pos-wrapselect">
                      <span className="posfield__select" aria-hidden="true">{state?.name}</span>
                      <select
                        aria-label={`State of assumption ${place}`}
                        value={state?.uuid ?? ""}
                        disabled={!editable || states.length === 0}
                        onChange={(event) => {
                          const stateId = event.target.value;
                          change((draft) => withAssumptionEdited(draft, uuid, { affectedElementIds: stateId.length === 0 ? [] : [stateId] }));
                        }}
                      >
                        <option value="" />
                        {states.map((option) => <option key={option.uuid} value={option.uuid}>{option.name}</option>)}
                      </select>
                    </div>
                  </td>
                  <td><PosTextBox label={POS_FIELDS.assumption(place)} value={assumption.description} disabled={!editable} onCommit={(description) => change((draft) => withAssumptionEdited(draft, uuid, { description }))} /></td>
                  <td><PosTextBox label={`Closure of assumption ${place}`} value={assumptionClosure(assumption)} disabled={!editable} onCommit={(text) => change((draft) => withAssumptionEdited(draft, uuid, { plannedClosureActions: text.length === 0 ? [] : [text] }))} /></td>
                  <td>
                    <select
                      className="posfield__select"
                      aria-label={`Impact of assumption ${place}`}
                      value={assumption.riskImpact}
                      disabled={!editable}
                      onChange={(event) => {
                        const riskImpact = IMPACTS.find((option) => option === event.target.value);
                        if (riskImpact !== undefined) change((draft) => withAssumptionEdited(draft, uuid, { riskImpact }));
                      }}
                    >
                      {IMPACTS.map((option) => <option key={option} value={option}>{IMPACT_NAMES[option]}</option>)}
                    </select>
                  </td>
                  <td>{editable && <PosSignButton sign="minus" label={`Remove assumption ${place}`} onClick={() => change((draft) => withAssumptionRemoved(draft, uuid))} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PosTableFoot pages={pages} noun="assumptions" add={editable ? { label: POS_FIELDS.addAssumption, onAdd: addAssumption } : undefined} />
    </div>
  );
}

export { PosAssumptionsCard };
