import { JSX, useEffect, useRef, useState } from "react";
import type { SyLinkedWorkbooks, SystemDefinition } from "interfaces-mef-types/sy/systems-analysis";
import { HANDOFF_ELEMENT_CODES, importedSections } from "interfaces-mef-types/technical-element-handoff";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { ReviewLines, SYSTEMS_IN_SCOPE_ID } from "./syShared";
import { SY_LINK_CODES, SY_LINK_ROUTES, systemSafetyFunctionNames } from "./syLinks";
import { useSyWorkbook, type SyLinkCode } from "./syWorkbookContext";
import { isSystemLevelModel } from "./sySelectors";
import type { SyDrawerContext } from "./syScreens";
import "./css/syScope.css";

const SYSTEM_PAGE = 10;

function SySourcesCard(): JSX.Element {
  const { sy, editable, mutateSy, upstream } = useSyWorkbook();
  const linkedIds: SyLinkedWorkbooks = sy.linkedWorkbooks ?? {};

  function onLink(code: SyLinkCode, id: string): void {
    if (!editable) return;
    mutateSy((draft) => {
      const current: SyLinkedWorkbooks = draft.linkedWorkbooks ?? {};
      const next: SyLinkedWorkbooks = {};
      SY_LINK_CODES.forEach((candidate) => {
        const value = candidate === code ? id : current[candidate];
        if (value !== undefined && value.length > 0) next[candidate] = value;
      });
      return { ...draft, linkedWorkbooks: next };
    });
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><WorkbookSectionHeading title="Sources" level={3} /></div>
      <table className="postable sy-sources" aria-label="Sources">
        <thead>
          <tr><th>Element</th><th>Workbook</th><th>SY reads</th><th><span className="sy-sources__sr-only">Open</span></th></tr>
        </thead>
        <tbody>
          {SY_LINK_CODES.map((code) => {
            const label = HANDOFF_ELEMENT_CODES[code];
            const options = upstream.options[code];
            const linkedId = linkedIds[code];
            const linked = options.find((workbook) => workbook.id === linkedId);
            const nothingToLink = options.length === 0 && linkedId === undefined;
            return (
              <tr key={code}>
                <td className="sy-sources__code">{label}</td>
                <td>
                  <select
                    className="posfield__select"
                    aria-label={`${label} workbook`}
                    value={linkedId ?? ""}
                    disabled={!editable || nothingToLink}
                    onChange={(event) => onLink(code, event.target.value)}
                  >
                    <option value="">{nothingToLink ? `No ${label} workbooks in this project` : "Not linked"}</option>
                    {options.map((workbook) => <option key={workbook.id} value={workbook.id}>{workbook.name}</option>)}
                    {linkedId !== undefined && linked === undefined && <option value={linkedId}>{linkedId.startsWith("example") ? `Example ${label} workbook` : `${label} workbook not in this project`}</option>}
                  </select>
                </td>
                <td className="sy-sources__reads">
                  {importedSections("SY", code).map((section) => <span key={section.key} className="wbhandoff__chip posmono">{section.name}</span>)}
                </td>
                <td className="sy-sources__open">
                  {linked !== undefined && <a className="posnav__btn posnav__btn--sm" href={`${SY_LINK_ROUTES[code]}/${linked.id}`} target="_blank" rel="noopener noreferrer">Open</a>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SystemsInScope({ openDrawer, focusRequested, onFocused }: {
  openDrawer: (ctx: SyDrawerContext) => void;
  focusRequested: boolean;
  onFocused?: () => void;
}): JSX.Element {
  const { sy, links, editable, mutateSy } = useSyWorkbook();
  const card = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (!focusRequested || card.current === null) return;
    card.current.scrollIntoView({ block: "start" });
    card.current.focus({ preventScroll: true });
    onFocused?.();
  }, [focusRequested, onFocused]);
  const safetyFunctions = links?.esSafetyFunctions ?? [];
  const actionLabel = editable ? "Edit" : "View";
  const total = sy.systemDefinitions.length;
  const pages = Math.max(1, Math.ceil(total / SYSTEM_PAGE));
  const current = Math.min(page, pages - 1);
  const shown = sy.systemDefinitions.slice(current * SYSTEM_PAGE, (current + 1) * SYSTEM_PAGE);

  function addSystem(): void {
    if (!editable) return;
    const uuid = crypto.randomUUID();
    const added: SystemDefinition = {
      uuid,
      name: "New system",
      boundaries: [],
      successCriteriaIds: [],
      modeledComponentsAndFailures: {},
      informationBasis: sy.plantStage === "OPERATIONAL" ? "as-built-as-operated" : "as-designed-as-intended",
      implementsSrs: [{ sr: "SY-A1", hlr: "A" }],
    };
    setPage(Math.floor(sy.systemDefinitions.length / SYSTEM_PAGE));
    mutateSy((draft) => ({ ...draft, systemDefinitions: [...draft.systemDefinitions, added] }));
    openDrawer({ kind: "system", id: uuid });
  }

  return (
    <div className="poscard sy-systems-in-scope" id={SYSTEMS_IN_SCOPE_ID} ref={card} tabIndex={-1}>
      <div className="poscard__head">
        <WorkbookSectionHeading title="Systems in scope" level={3} />
        <div className="posrow">
          {pages > 1 ? (
            <span className="sy-pager">
              <span className="possubtle">{current * SYSTEM_PAGE + 1} to {Math.min(total, (current + 1) * SYSTEM_PAGE)} of {total} systems</span>
              <button type="button" className="posnav__btn posnav__btn--sm" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
              <button type="button" className="posnav__btn posnav__btn--sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
            </span>
          ) : <span className="possubtle">{total} system{total === 1 ? "" : "s"}</span>}
          {editable && <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" onClick={addSystem}>Add system</button>}
        </div>
      </div>
      <div className="sy-review">
        {sy.systemDefinitions.length === 0 ? <p className="sy-review-empty">No systems in scope yet.</p> : (
          <table className="sy-review-table sy-scope-systems" aria-label="Systems in scope">
            <thead><tr><th scope="col">System</th><th scope="col">Safety functions</th><th scope="col">Model depth</th><th scope="col" className="sy-review-edit" aria-label="Actions" /></tr></thead>
            <tbody>
              {shown.map((def) => {
                const model = sy.systemLogicModels.find((candidate) => candidate.systemReference === def.uuid);
                const systemLevel = model !== undefined && isSystemLevelModel(model);
                const justification = model?.nonDetailedModelJustification ?? "";
                return (
                  <tr key={def.uuid}>
                    <td>
                      <span className="sy-review-name">{def.name}</span>
                      {def.abbreviation !== undefined && <span className="sy-review-sub posmono">{def.abbreviation}</span>}
                    </td>
                    <td>
                      <ReviewLines items={systemSafetyFunctionNames(def, safetyFunctions)} />
                    </td>
                    <td>
                      <span>{systemLevel ? "System-level model" : "Detailed fault tree"}</span>
                      {systemLevel && (justification.trim().length === 0
                        ? <span className="sy-error">Justification required</span>
                        : <span className="sy-review-sub">{justification}</span>)}
                    </td>
                    <td className="sy-review-edit"><button type="button" className="posnav__btn posnav__btn--sm" aria-label={`${actionLabel} ${def.name}`} onClick={() => openDrawer({ kind: "system", id: def.uuid })}>{actionLabel}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function ScopeScreen({ openDrawer, systemsFocus = false, onSystemsFocused }: {
  openDrawer: (ctx: SyDrawerContext) => void;
  systemsFocus?: boolean;
  onSystemsFocused?: () => void;
}): JSX.Element {
  return (
    <>
      <SySourcesCard />
      <SystemsInScope openDrawer={openDrawer} focusRequested={systemsFocus} onFocused={onSystemsFocused} />
    </>
  );
}

export { ScopeScreen };
