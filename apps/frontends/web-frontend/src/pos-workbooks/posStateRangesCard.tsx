import { Fragment, useMemo, type JSX } from "react";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { decayHeatMw, isAtPower } from "./posDecayHeat";
import { reasonsNotKept } from "./posOperatingStates";
import { restOfYearState, stateYears, yearValueText } from "./posOutageTypes";
import { PosRangeCells } from "./posRangeCells";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSerialCell } from "./posSerialCell";
import { excludedHours, hoursInYear, stateRanges, type PosRangeQuantity } from "./posStateRanges";
import { PosTableFoot, usePosTablePages } from "./posTablePages";

interface StateRow {
  uuid: string;
  place: number;
  name: string;
  isOperation: boolean;
  means: Record<PosRangeQuantity, number | undefined>;
}

const QUANTITIES: readonly PosRangeQuantity[] = ["hours", "entries", "decayHeat"];

const QUANTITY_NAMES: Record<PosRangeQuantity, string> = {
  hours: "Hours per year",
  entries: "Entries per year",
  decayHeat: "Decay heat (MW)",
};

const NO_VALUE = "—";

function stateRows(pos: PlantOperatingStatesAnalysis): StateRow[] {
  const reasons = reasonsNotKept(pos);
  const years = stateYears(pos);
  const rest = restOfYearState(pos)?.uuid;
  const rows = pos.plantOperatingStates
    .map((state, index) => ({ state, place: index + 1 }))
    .filter(({ state }) => !reasons.has(state.uuid))
    .map(({ state, place }): StateRow => {
      const year = years.get(state.uuid);
      const means = { hours: year?.hours, entries: state.uuid === rest ? undefined : year?.entries, decayHeat: decayHeatMw(pos, state) };
      return { uuid: state.uuid, place, name: state.name, isOperation: isAtPower(state), means };
    });
  return [...rows.filter(({ isOperation }) => isOperation), ...rows.filter(({ isOperation }) => !isOperation)];
}

function MeanCell({ mean, hasGap }: { mean: number | undefined; hasGap: boolean }): JSX.Element {
  const isOver = mean !== undefined && mean < 0;
  return <td className={`pos-states__value${hasGap ? " pos-ranges__gap" : ""}${isOver ? " pos-ranges__over" : ""}`}><span>{mean === undefined ? NO_VALUE : yearValueText(mean)}</span></td>;
}

function PosStateRangesCard({ pos }: { pos: PlantOperatingStatesAnalysis }): JSX.Element | null {
  const ranges = useMemo(() => stateRanges(pos), [pos]);
  const rows = useMemo(() => stateRows(pos), [pos]);
  const pages = usePosTablePages("uncertainty.states.page", rows.length);
  const quantities = QUANTITIES.filter((quantity) => ranges[quantity].size > 0 || (quantity === "hours" && ranges.excludedHours !== undefined));
  if (quantities.length === 0) return null;

  const shown = rows.slice(pages.first, pages.end);
  const groups = [
    { name: "Operation", states: shown.filter(({ isOperation }) => isOperation) },
    { name: "Outages", states: shown.filter(({ isOperation }) => !isOperation) },
  ].filter(({ states }) => states.length > 0);
  const hoursOut = excludedHours(pos);
  const otherColumns = 3 * (quantities.length - 1);

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title="Range of each state" /></div>
      <div className="pos-tablewrap">
        <table className={`postable pos-datatable pos-ranges pos-ranges--${quantities.length}`} aria-label="Range of each state">
          <colgroup>
            <col className="pos-col--serial" />
            <col />
            {quantities.map((quantity) => <Fragment key={quantity}><col className="pos-col--number" /><col className="pos-col--number" /><col className="pos-col--number" /></Fragment>)}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2} aria-label="Number" />
              <th rowSpan={2}>State</th>
              {quantities.map((quantity, column) => <th key={quantity} colSpan={3} className={column > 0 ? "pos-ranges__gap" : undefined}>{QUANTITY_NAMES[quantity]}</th>)}
            </tr>
            <tr>
              {quantities.map((quantity, column) => <Fragment key={quantity}><th className={column > 0 ? "pos-ranges__gap" : undefined}>Mean</th><th>5th</th><th>95th</th></Fragment>)}
            </tr>
          </thead>
          <tbody>
            {groups.map(({ name, states }) => (
              <Fragment key={name}>
                <tr className="pos-ranges__group"><td /><td colSpan={1 + 3 * quantities.length}><span>{name}</span></td></tr>
                {states.map(({ uuid, place, name: stateName, means }) => (
                  <tr key={uuid}>
                    <PosSerialCell place={place} />
                    <td className="pos-states__value"><span>{stateName}</span></td>
                    {quantities.map((quantity, column) => (
                      <Fragment key={quantity}>
                        <MeanCell mean={means[quantity]} hasGap={column > 0} />
                        <PosRangeCells request={ranges[quantity].get(uuid)} none={NO_VALUE} />
                      </Fragment>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
          {quantities[0] === "hours" && (
            <tfoot>
              {hoursOut > 0 && (
                <tr className="pos-ranges__excluded">
                  <td />
                  <td className="pos-states__value"><span>Excluded</span></td>
                  <MeanCell mean={hoursOut} hasGap={false} />
                  <PosRangeCells request={ranges.excludedHours} none={NO_VALUE} />
                  {otherColumns > 0 && <td colSpan={otherColumns} />}
                </tr>
              )}
              <tr className="pos-ranges__total">
                <td />
                <td className="pos-states__value"><span>Total</span></td>
                <td className="pos-states__value" colSpan={3}><span>{yearValueText(hoursInYear(pos))}</span></td>
                {otherColumns > 0 && <td colSpan={otherColumns} />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <PosTableFoot pages={pages} noun="states" />
    </div>
  );
}

export { PosStateRangesCard };
