import { type JSX } from "react";
import { decayHeatCurve, decayHeatMarks, usableCurve, withDecayHeatCurve, type DecayHeatPoint } from "./posDecayHeat";
import { PosDecayHeatPlot } from "./posDecayHeatPlot";
import { PosNumberBox } from "./posNumberBox";
import { POS_CARDS, POS_FIELDS } from "./posPlaces";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSerialCell } from "./posSerialCell";
import { PosSignButton } from "./posSignButton";
import { PosTableFoot, usePosTablePages } from "./posTablePages";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";

function PosDecayHeatCurveCard({ canEdit, mefPatch }: { canEdit: boolean; mefPatch?: (mutator: Mutator) => void }): JSX.Element {
  const { pos } = usePosWorkbook();
  const points = decayHeatCurve(pos);
  const pages = usePosTablePages("states.curve.page", points.length);
  const editable = canEdit && mefPatch !== undefined;

  function change(next: (saved: DecayHeatPoint[]) => DecayHeatPoint[]): void {
    if (!canEdit || mefPatch === undefined) return;
    mefPatch((draft) => withDecayHeatCurve(draft, next));
  }
  function edit(index: number, value: Partial<DecayHeatPoint>): void {
    change((saved) => saved.map((point, other) => (other === index ? { ...point, ...value } : point)));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title={POS_CARDS.decayHeatCurve} /></div>
      <div className="pos-tablewrap">
        <div className="pos-curve">
          <div>
            <table className="postable pos-datatable pos-curve__points" aria-label={POS_CARDS.decayHeatCurve}>
              <colgroup>
                <col className="pos-col--serial" />
                <col />
                <col />
                <col className="pos-col--remove" />
              </colgroup>
              <thead>
                <tr><th aria-label="Number" /><th>Hours after shutdown</th><th>Fraction of full power</th><th aria-label="Remove" /></tr>
              </thead>
              <tbody>
                {points.slice(pages.first, pages.end).map(({ hours, fractionOfPower }, offset) => {
                  const index = pages.first + offset;
                  return (
                    <tr key={index}>
                      <PosSerialCell place={index + 1} />
                      <td><PosNumberBox label={`Hours of point ${index + 1}`} value={hours > 0 ? hours : undefined} disabled={!editable} onCommit={(value) => edit(index, { hours: value ?? 0 })} /></td>
                      <td><PosNumberBox label={`Fraction of point ${index + 1}`} value={fractionOfPower > 0 ? fractionOfPower : undefined} disabled={!editable} onCommit={(value) => edit(index, { fractionOfPower: value ?? 0 })} /></td>
                      <td>{editable && <PosSignButton sign="minus" label={`Remove point ${index + 1}`} onClick={() => change((saved) => saved.filter((_, other) => other !== index))} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <PosTableFoot pages={pages} noun="points" add={editable ? { label: POS_FIELDS.addCurvePoint, onAdd: () => change((saved) => [...saved, { hours: 0, fractionOfPower: 0 }]) } : undefined} />
          </div>
          {usableCurve(points).length > 1 && <PosDecayHeatPlot points={points} marks={decayHeatMarks(pos)} />}
        </div>
      </div>
    </div>
  );
}

export { PosDecayHeatCurveCard };
