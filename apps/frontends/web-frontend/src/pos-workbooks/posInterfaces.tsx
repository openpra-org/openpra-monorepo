import { JSX, useEffect, useState } from "react";
import { HANDOFF_ELEMENT_CODES, importedSections } from "interfaces-mef-types/technical-element-handoff";
import { listWorkbooks } from "../workbooks/workbookApi";
import { EXAMPLE_PREFIX, withDaLink } from "./posDaLinks";
import { PosSectionHeading } from "./posSectionHeading";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";
import "./css/posInterfaces.css";

interface PosLinkOption {
  workbookId: string;
  name: string;
}

const DA_WORKBOOK_ROUTE = "/da-workbooks";

function PosSourcesCard({ canEdit, mefPatch }: { canEdit: boolean; mefPatch?: (mutator: Mutator) => void }): JSX.Element {
  const { pos, projectId } = usePosWorkbook();
  const [options, setOptions] = useState<PosLinkOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const code = HANDOFF_ELEMENT_CODES.DA;
  const linkedId = pos.linkedWorkbooks?.DA;
  const linked = options?.find((option) => option.workbookId === linkedId);
  const nothingToLink = options !== null && options.length === 0 && linkedId === undefined;

  useEffect(() => {
    if (projectId === undefined) return;
    let cancelled = false;
    listWorkbooks(projectId, "DA")
      .then((result) => { if (!cancelled) setOptions(result.workbooks.map((workbook) => ({ workbookId: workbook.id, name: workbook.name }))); })
      .catch((failure: Error) => { if (!cancelled) setError(failure.message); });
    return () => { cancelled = true; };
  }, [projectId]);

  function onLink(workbookId: string): void {
    if (!canEdit || mefPatch === undefined) return;
    setError(null);
    mefPatch((draft) => withDaLink(draft, workbookId));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title="Sources" /></div>
      <table className="postable pos-sources" aria-label="Sources">
        <thead>
          <tr><th>Element</th><th>Workbook</th><th>POS reads</th><th><span className="pos-sources__sr-only">Open</span></th></tr>
        </thead>
        <tbody>
          <tr>
            <td className="pos-sources__code">{code}</td>
            <td>
              <select
                className="posfield__select"
                aria-label={`${code} workbook`}
                value={linkedId ?? ""}
                disabled={!canEdit || mefPatch === undefined || options === null}
                onChange={(event) => onLink(event.target.value)}
              >
                <option value="">{nothingToLink ? "No DA workbooks in this project" : "Not linked"}</option>
                {(options ?? []).map((option) => <option key={option.workbookId} value={option.workbookId}>{option.name}</option>)}
                {linkedId !== undefined && linked === undefined && <option value={linkedId}>{linkedId.startsWith(EXAMPLE_PREFIX) ? "Example DA workbook" : options === null ? "" : "DA workbook not in this project"}</option>}
              </select>
              {error !== null && <span className="pos-sources__error" role="alert">{error}</span>}
            </td>
            <td className="pos-sources__reads">
              {importedSections("POS", "DA").map((section) => <span key={section.key} className="wbhandoff__chip posmono">{section.name}</span>)}
            </td>
            <td className="pos-sources__open">
              {linked !== undefined && <a className="posnav__btn posnav__btn--sm" href={`${DA_WORKBOOK_ROUTE}/${linked.workbookId}`} target="_blank" rel="noopener noreferrer">Open</a>}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export { PosSourcesCard };
