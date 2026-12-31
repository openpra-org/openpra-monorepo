import { useEffect, useRef, type JSX } from "react";
import { type PosEvidenceInput, type PosDocumentEvidence } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { PosEvidenceInputsField } from "./posEvidenceInputsField";
import { evidenceInputsText } from "./posDocumentEvidences";
import { PosSignButton } from "./posSignButton";
import { PosTableFoot, type PosTablePages } from "./posTablePages";

interface PosEvidencesTableProps {
  evidences: readonly PosDocumentEvidence[];
  pages: PosTablePages;
  hasPages: boolean;
  selectedId: string | undefined;
  editable: boolean;
  onShow: (evidence: PosDocumentEvidence) => void;
  onToggle: (uuid: string, input: PosEvidenceInput, supported: boolean) => void;
  onRemove: (uuid: string) => void;
}

function PosEvidencesTable({ evidences, pages, hasPages, selectedId, editable, onShow, onToggle, onRemove }: PosEvidencesTableProps): JSX.Element {
  const selectedRow = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  return (
    <>
      <div className="pos-evidencetable">
        <div className="pos-tablewrap">
          <table className="postable pos-datatable pos-evidences" aria-label="Evidences">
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
              {evidences.slice(pages.first, pages.end).map((evidence) => {
                const { uuid, number, page, inputs } = evidence;
                const isSelected = uuid === selectedId;
                return (
                  <tr key={uuid} ref={isSelected ? selectedRow : undefined} className={isSelected ? "pos-evidences__on" : undefined} onClick={() => onShow(evidence)}>
                    <td><button type="button" className="pos-docnumber" aria-label={`Show evidence ${number}`} aria-pressed={isSelected}>{number}</button></td>
                    {hasPages && <td className="pos-states__value"><span>{page}</span></td>}
                    <td className="pos-states__value">
                      {editable
                        ? <PosEvidenceInputsField label={`Inputs of evidence ${number}`} inputs={inputs} onToggle={(input, supported) => onToggle(uuid, input, supported)} />
                        : <span>{inputs.length === 0 ? "None" : evidenceInputsText(inputs)}</span>}
                    </td>
                    {editable && (
                      <td onClick={(event) => event.stopPropagation()}>
                        <PosSignButton sign="minus" label={`Remove evidence ${number}`} onClick={() => onRemove(uuid)} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <PosTableFoot pages={pages} noun="evidences" />
    </>
  );
}

export { PosEvidencesTable };
