import { JSX, useEffect, useState } from "react";
import { HANDOFF_ELEMENT_CODES, importedSections } from "interfaces-mef-types/technical-element-handoff";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { listWorkbooks } from "../workbooks/workbookApi";
import { EXAMPLE_PREFIX, withDaLink } from "./ieDaLinks";
import { useIeWorkbook } from "./ieWorkbookContext";
import "./css/ieInterfaces.css";

type IeLinkCode = "POS" | "DA";

interface IeLinkOption {
  workbookId: string;
  name: string;
}

interface IePosLinkActions {
  available: () => Promise<IeLinkOption[]>;
  link: (workbookId: string) => Promise<void>;
  unlink: () => Promise<void>;
}

interface IeLinkOptions {
  options: IeLinkOption[] | null;
  loadError: string | null;
}

interface IeSourceRow {
  code: IeLinkCode;
  linkedId: string | undefined;
  unlistedName: string;
  options: IeLinkOption[] | null;
  disabled: boolean;
  error: string | null;
  onLink: (workbookId: string) => void;
}

const IE_LINK_ROUTES: Record<IeLinkCode, string> = {
  POS: "/pos-workbooks",
  DA: "/da-workbooks",
};

const NOT_LOADED: IeLinkOptions = { options: null, loadError: null };

function IeSourceRowView({ row }: { row: IeSourceRow }): JSX.Element {
  const { code, linkedId, unlistedName, options, disabled, error, onLink } = row;
  const linked = options?.find((option) => option.workbookId === linkedId);
  return (
    <tr>
      <td className="ie-sources__code">{HANDOFF_ELEMENT_CODES[code]}</td>
      <td>
        <select
          className="posfield__select"
          aria-label={`${code} workbook`}
          value={linkedId ?? ""}
          disabled={disabled}
          onChange={(event) => onLink(event.target.value)}
        >
          <option value="">{options !== null && options.length === 0 && linkedId === undefined ? `No ${code} workbooks in this project` : "Not linked"}</option>
          {(options ?? []).map((option) => <option key={option.workbookId} value={option.workbookId}>{option.name}</option>)}
          {linkedId !== undefined && linked === undefined && <option value={linkedId}>{unlistedName}</option>}
        </select>
        {error !== null && <span className="ie-sources__error" role="alert">{error}</span>}
      </td>
      <td className="ie-sources__reads">
        {importedSections("IE", code).map((section) => <span key={section.key} className="wbhandoff__chip posmono">{section.name}</span>)}
      </td>
      <td className="ie-sources__open">
        {linked !== undefined && <a className="posnav__btn posnav__btn--sm" href={`${IE_LINK_ROUTES[code]}/${linked.workbookId}`} target="_blank" rel="noopener noreferrer">Open</a>}
      </td>
    </tr>
  );
}

function IeSourcesCard({ posLinks }: { posLinks?: IePosLinkActions }): JSX.Element {
  const { ie, posLink, projectId, editable, mutateIe } = useIeWorkbook();
  const [posOptions, setPosOptions] = useState<IeLinkOptions>(NOT_LOADED);
  const [daOptions, setDaOptions] = useState<IeLinkOptions>(NOT_LOADED);
  const [busy, setBusy] = useState(false);
  const [posError, setPosError] = useState<string | null>(null);

  useEffect(() => {
    if (posLinks === undefined) return;
    let cancelled = false;
    posLinks.available()
      .then((found) => { if (!cancelled) setPosOptions({ options: found, loadError: null }); })
      .catch((failure: Error) => { if (!cancelled) setPosOptions({ options: null, loadError: failure.message }); });
    return () => { cancelled = true; };
  }, [posLinks]);

  useEffect(() => {
    if (projectId === undefined) return;
    let cancelled = false;
    listWorkbooks(projectId, "DA")
      .then((result) => { if (!cancelled) setDaOptions({ options: result.workbooks.map((workbook) => ({ workbookId: workbook.id, name: workbook.name })), loadError: null }); })
      .catch((failure: Error) => { if (!cancelled) setDaOptions({ options: null, loadError: failure.message }); });
    return () => { cancelled = true; };
  }, [projectId]);

  function onPosLink(workbookId: string): void {
    if (posLinks === undefined || !editable) return;
    setBusy(true);
    setPosError(null);
    (workbookId.length === 0 ? posLinks.unlink() : posLinks.link(workbookId))
      .catch((failure: Error) => setPosError(failure.message))
      .finally(() => setBusy(false));
  }

  function onDaLink(workbookId: string): void {
    if (!editable) return;
    mutateIe((draft) => withDaLink(draft, workbookId));
  }

  const posId = posLink.linkedPosWorkbookId ?? undefined;
  const daId = ie.linkedWorkbooks?.DA;
  const rows: IeSourceRow[] = [
    {
      code: "POS",
      linkedId: posId,
      unlistedName: posLink.linkedName ?? (posId !== undefined && posId.startsWith("example") ? "Example POS workbook" : posOptions.options === null ? "" : "POS workbook not in this project"),
      options: posOptions.options,
      disabled: !editable || posLinks === undefined || busy || posOptions.options === null,
      error: posError ?? posOptions.loadError,
      onLink: onPosLink,
    },
    {
      code: "DA",
      linkedId: daId,
      unlistedName: daId !== undefined && daId.startsWith(EXAMPLE_PREFIX) ? "Example DA workbook" : daOptions.options === null ? "" : "DA workbook not in this project",
      options: daOptions.options,
      disabled: !editable || daOptions.options === null,
      error: daOptions.loadError,
      onLink: onDaLink,
    },
  ];

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Sources" level={3} /></div>
      <table className="postable ie-sources" aria-label="Sources">
        <thead>
          <tr><th>Element</th><th>Workbook</th><th>IE reads</th><th><span className="ie-sources__sr-only">Open</span></th></tr>
        </thead>
        <tbody>
          {rows.map((row) => <IeSourceRowView key={row.code} row={row} />)}
        </tbody>
      </table>
    </div>
  );
}

export { IeSourcesCard };
export type { IePosLinkActions };
