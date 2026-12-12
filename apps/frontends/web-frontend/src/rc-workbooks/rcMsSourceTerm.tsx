import { useId, useState, type JSX, type ReactNode } from "react";
import type { ReleaseCategoryInputs } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { rcMsInventoryIds } from "interfaces-shared-types/rc-workbooks/ms-source-term";
import { rcCategoryIsListed, rcSourceIsLinked, rcSourceLink, rcSourceStandsIn, rcWithSourceChoice, rcWithSourceLinked, rcWithSourceReason, type RcSourceChoice } from "interfaces-shared-types/rc-workbooks/linked-data";
import { rcFamilyReferenceMatches } from "interfaces-shared-types/rc-workbooks/step-checks";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { useRcWorkbook } from "./rcWorkbookContext";
import { RcSourceTermEditor } from "./rcSourceTerm";
import { DrawerHead, RcAreaField, RcSelectField, RcTextField } from "./rcFields";
import { RCIcon } from "./rcIcons";
import type { RcDrawerContext } from "./rcScreens";
import "./css/rcSourceTerm.css";

const categoryNumber = (id: string) => {
  const value = id.startsWith("RC-") ? Number(id.slice(3)) : 0;
  return Number.isInteger(value) && value > 0 ? value : 0;
};

function RcSourceChoice({ category, reference }: { category: ReleaseCategoryInputs; reference: ReactNode }): JSX.Element | null {
  const { editable, mutateRc, linked, sourceTerms, setSourceTermDraft } = useRcWorkbook();
  const ms = linked.ms;
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const fromId = useId(), sourceId = useId(), reasonId = useId();
  if (ms === undefined) return null;
  const categoryId = category.releaseCategory;
  const typed = rcSourceStandsIn(category, linked);
  const read = rcSourceIsLinked(category);
  const link = typed ? undefined : rcSourceLink(category, ms.analysis);
  const current: RcSourceChoice = link?.choice ?? { sourceTermId: "", inventoryIds: rcMsInventoryIds(ms.analysis, categoryId) };
  const choose = (next: RcSourceChoice): void => mutateRc((draft) => rcWithSourceChoice(draft, categoryId, next));
  const typeOver = async (): Promise<void> => {
    const values = category.sourceTerm?.values;
    if (values === undefined || !sourceTerms) return;
    setBusy(true); setError("");
    try { await sourceTerms.typeOver(categoryId, values); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Could not switch to a typed source term"); }
    finally { setBusy(false); }
  };
  const readFromMs = (): void => {
    setSourceTermDraft(categoryId, undefined);
    mutateRc((draft) => rcWithSourceLinked(draft, categoryId));
  };
  return <>
    <div className="posfield-grid">
      {(read || typed) && <div className="posfield">
        <label className="posfield__label" htmlFor={fromId}>Source term from</label>
        <select id={fromId} className="posfield__select" value={typed ? "typed" : "ms"} disabled={!editable || busy || !sourceTerms} onChange={(event) => { if (event.target.value === "typed") void typeOver(); else readFromMs(); }}>
          <option value="ms">MS</option>
          <option value="typed">Typed in RC</option>
        </select>
      </div>}
      {typed ? <div className="posfield">
        <label className="posfield__label" htmlFor={reasonId}>Reason</label>
        <WorkbookInput id={reasonId} className="posfield__input" value={category.sourceTermOverrideReason ?? ""} disabled={!editable} onChange={(event) => mutateRc((draft) => rcWithSourceReason(draft, categoryId, event.target.value))} />
      </div> : <div className="posfield">
        <label className="posfield__label" htmlFor={sourceId}>MS source term</label>
        <select id={sourceId} className="posfield__select" value={current.sourceTermId} disabled={!editable || busy} onChange={(event) => choose({ ...current, sourceTermId: event.target.value })}>
          {!ms.analysis.sourceTermDefinitions.some((entry) => entry.uuid === current.sourceTermId) && <option value={current.sourceTermId}>{ms.analysis.sourceTermDefinitions.length ? "No MS source term" : "No source terms in the MS workbook"}</option>}
          {ms.analysis.sourceTermDefinitions.map((entry) => <option key={entry.uuid} value={entry.uuid}>{entry.uuid} · {entry.releaseCategoryReference}</option>)}
        </select>
      </div>}
      {reference}
    </div>
    {!typed && <fieldset className="rc-category-inventories" disabled={!editable || busy || current.sourceTermId.length === 0}>
      <legend className="posfield__label">Inventories</legend>
      {ms.analysis.sourceInventories.map((inventory) => <label key={inventory.uuid}>
        <input type="checkbox" checked={current.inventoryIds.includes(inventory.uuid)} onChange={(event) => choose({ ...current,
          inventoryIds: event.target.checked ? ms.analysis.sourceInventories.map((entry) => entry.uuid).filter((id) => id === inventory.uuid || current.inventoryIds.includes(id)) : current.inventoryIds.filter((id) => id !== inventory.uuid) })} />
        {inventory.name || inventory.uuid}
      </label>)}
    </fieldset>}
    {!!link?.issues.length && <ul className="rc-category-errors" role="status">{link.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
    {error && <p className="rc-category-errors" role="alert">{error}</p>}
  </>;
}

function sourceTermText(category: ReleaseCategoryInputs): string {
  const source = category.sourceTerm;
  if (source === undefined) return "—";
  return source.msSource?.sourceTermId ?? "Typed in RC";
}

export function RcSourceTermsCard({ openDrawer }: { openDrawer: (context: RcDrawerContext) => void }): JSX.Element {
  const { rc, editable, mutateRc, linked } = useRcWorkbook();
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
  const listedByEs = (rc.linkedWorkbooks?.ES ?? "").length > 0;
  const nameOf = (id: string): string | undefined => linked.ms?.analysis.releaseCategories.find((entry) => entry.uuid === id)?.name
    ?? linked.es?.analysis.releaseCategoryMappings?.find((entry) => entry.releaseCategoryId === id)?.name;
  const addCategory = (): void => {
    const releaseCategory = `RC-${Math.max(0, ...categories.map((c) => categoryNumber(c.releaseCategory))) + 1}`;
    mutateRc((draft) => ({ ...draft, releaseCategoryToConsequence: { ...draft.releaseCategoryToConsequence,
      releaseCategoryInputs: [...draft.releaseCategoryToConsequence.releaseCategoryInputs, {
        releaseCategory, releaseCharacteristics: { importantRadionuclides: [], radionuclideGroupFractions: [], releasePhaseTimings: [] },
      }],
    } }));
    openDrawer({ kind: "category", id: releaseCategory });
  };
  return (
    <div className="poscard rc-handoff__wide-card rc-categories">
      <div className="poscard__head"><WorkbookSectionHeading title="Source terms" level={3} /></div>
      {categories.length > 0 && <div className="rc-categories__table-wrap">
        <table className="postable rc-categories__table" aria-label="Source terms">
          <thead><tr><th>Release category</th><th>Source term</th></tr></thead>
          <tbody>{categories.map((category) => {
            const name = nameOf(category.releaseCategory);
            return (
              <tr key={category.releaseCategory}>
                <td><button type="button" className="rc-categories__name" onClick={() => openDrawer({ kind: "category", id: category.releaseCategory })}>{name ? `${category.releaseCategory} · ${name}` : category.releaseCategory}</button></td>
                <td>{sourceTermText(category)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>}
      {editable && !listedByEs && <div className="rc-categories__add">
        <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" onClick={addCategory}><RCIcon.Plus /> Add category</button>
      </div>}
    </div>
  );
}

export function RcCategoryWindow({ id, onClose }: { id: string; onClose: () => void }): JSX.Element | null {
  const { rc, editable, mutateRc, links, linked, sourceTermDrafts, setSourceTermDraft } = useRcWorkbook();
  const [categoryId, setCategoryId] = useState(id);
  const [idField, setIdField] = useState(0);
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
  const c = categories.find((x) => x.releaseCategory === categoryId);
  if (c === undefined) return null;
  const dis = !editable;
  const patch = (next: Partial<ReleaseCategoryInputs>): void => mutateRc((d) => ({ ...d, releaseCategoryToConsequence: { ...d.releaseCategoryToConsequence, releaseCategoryInputs: d.releaseCategoryToConsequence.releaseCategoryInputs.map((x) => (x.releaseCategory === c.releaseCategory ? { ...x, ...next } : x)) } }));
  const bounding = c.boundingMember ?? { sequenceId: "", basis: "" };
  const esId = rc.linkedWorkbooks?.ES;
  const members = esId && links.es ? links.es.eventSequenceFamilies.filter((family) => (c.eventSequenceFamilyReferences ?? []).some((entry) => rcFamilyReferenceMatches(entry, esId, family.uuid))) : [];
  const listedByEs = rcCategoryIsListed(c.releaseCategory, linked);
  const linkedSource = rcSourceIsLinked(c);
  const typedOverMs = rcSourceStandsIn(c, linked);
  const idEditable = editable && !listedByEs && c.sourceTerm === undefined;
  const reference = editable && !linkedSource ? <RcTextField label="Source-term reference" value={c.sourceTermDefinitionRef ?? ""} onChange={(v) => patch({ sourceTermDefinitionRef: v })} disabled={dis} /> : null;
  const topReference = typedOverMs ? null : reference;
  const rename = (value: string): void => {
    const next = value.trim();
    if (next.length === 0 || categories.some((x) => x.releaseCategory === next)) { setIdField((count) => count + 1); return; }
    const draft = Object.prototype.hasOwnProperty.call(sourceTermDrafts, c.releaseCategory) ? sourceTermDrafts[c.releaseCategory] : undefined;
    if (draft !== undefined) { setSourceTermDraft(next, draft); setSourceTermDraft(c.releaseCategory, undefined); }
    patch({ releaseCategory: next });
    setCategoryId(next);
  };
  const remove = (): void => { setSourceTermDraft(c.releaseCategory, undefined); mutateRc((d) => ({ ...d, releaseCategoryToConsequence: { ...d.releaseCategoryToConsequence, releaseCategoryInputs: d.releaseCategoryToConsequence.releaseCategoryInputs.filter((x) => x.releaseCategory !== c.releaseCategory) } })); onClose(); };
  return (
    <>
      <DrawerHead cap="Release category" title={c.releaseCategory} onClose={onClose} centered />
      <div className="modal__body">
        {(idEditable || topReference !== null) && <div className="posfield-grid">
          {idEditable && <RcTextField key={idField} label="Category ID" value={c.releaseCategory} onChange={rename} disabled={dis} />}
          {topReference}
        </div>}
        <RcSourceChoice key={c.releaseCategory} category={c} reference={typedOverMs ? reference : null} />
        <div className="posfield-grid">
          {members.length ? <RcSelectField label="Bounding sequence" value={bounding.sequenceId} disabled={dis}
            options={[["", "Choose a sequence"], ...(bounding.sequenceId && !members.some((family) => family.memberSequenceIds.includes(bounding.sequenceId)) ? [[bounding.sequenceId, bounding.sequenceId] as [string, string]] : []),
              ...members.flatMap((family) => family.memberSequenceIds.map((member): [string, string] => [member, `${member} · ${family.uuid}`]))]}
            onChange={(v) => patch({ boundingMember: { ...bounding, sequenceId: v } })} />
            : <RcTextField label="Bounding sequence" value={bounding.sequenceId} onChange={(v) => patch({ boundingMember: { ...bounding, sequenceId: v } })} disabled={dis} />}
        </div>
        <RcAreaField label="Screening basis" value={bounding.basis} rows={2} disabled={dis} onChange={(v) => patch({ boundingMember: { ...bounding, basis: v } })} />
        <section className="rc-category-source" aria-label="Source term">
          <div className="posfield__label">Source term</div>
          <RcSourceTermEditor key={`${c.releaseCategory}:${linkedSource ? "ms" : "own"}`} category={c} />
        </section>
        {editable && !listedByEs && <button type="button" className="posnav__btn posnav__btn--sm rcbtn-remove" onClick={remove}>Remove category</button>}
      </div>
    </>
  );
}
