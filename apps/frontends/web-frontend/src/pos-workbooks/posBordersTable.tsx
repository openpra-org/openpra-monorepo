import { useEffect, useRef, type JSX } from "react";
import { type PosBorderInput, type PosDocumentBorder } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { PosBorderInputsField } from "./posBorderInputsField";
import { borderInputsText } from "./posDocumentBorders";
import { PosSignButton } from "./posSignButton";
import { PosTableFoot, type PosTablePages } from "./posTablePages";

interface PosBordersTableProps {
  borders: readonly PosDocumentBorder[];
  pages: PosTablePages;
  hasPages: boolean;
  selectedId: string | undefined;
  editable: boolean;
  onShow: (border: PosDocumentBorder) => void;
  onToggle: (uuid: string, input: PosBorderInput, supported: boolean) => void;
  onRemove: (uuid: string) => void;
}

function PosBordersTable({ borders, pages, hasPages, selectedId, editable, onShow, onToggle, onRemove }: PosBordersTableProps): JSX.Element {
  const selectedRow = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  return (
    <>
      <div className="pos-bordertable">
        <div className="pos-tablewrap">
          <table className="postable pos-datatable pos-borders" aria-label="Borders">
            <colgroup>
              <col className="pos-col--number" />
              {hasPages && <col className="pos-col--page" />}
              <col />
              {editable && <col className="pos-col--remove" />}
            </colgroup>
            <thead>
              <tr>
                <th>No.</th>
                {hasPages && <th>Page</th>}
                <th>Inputs</th>
                {editable && <th aria-label="Remove" />}
              </tr>
            </thead>
            <tbody>
              {borders.slice(pages.first, pages.end).map((border) => {
                const { uuid, number, page, inputs } = border;
                const isSelected = uuid === selectedId;
                return (
                  <tr key={uuid} ref={isSelected ? selectedRow : undefined} className={isSelected ? "pos-borders__on" : undefined} onClick={() => onShow(border)}>
                    <td><button type="button" className="pos-docnumber" aria-label={`Show border ${number}`} aria-pressed={isSelected}>{number}</button></td>
                    {hasPages && <td className="pos-states__value"><span>{page}</span></td>}
                    <td className="pos-states__value">
                      {editable
                        ? <PosBorderInputsField label={`Inputs of border ${number}`} inputs={inputs} onToggle={(input, supported) => onToggle(uuid, input, supported)} />
                        : <span>{inputs.length === 0 ? "None" : borderInputsText(inputs)}</span>}
                    </td>
                    {editable && (
                      <td onClick={(event) => event.stopPropagation()}>
                        <PosSignButton sign="minus" label={`Remove border ${number}`} onClick={() => onRemove(uuid)} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <PosTableFoot pages={pages} noun="borders" />
    </>
  );
}

export { PosBordersTable };
