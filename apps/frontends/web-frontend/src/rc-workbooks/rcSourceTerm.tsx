import { useEffect, useRef, useState, type JSX } from "react";
import type { ReleaseCategoryInputs } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import { RcSourceTermValuesSchema } from "interfaces-mef-types/zod/rc/source-term";
import { rcSourceIsLinked } from "interfaces-shared-types/rc-workbooks/linked-data";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { useRcWorkbook } from "./rcWorkbookContext";
import { RCIcon } from "./rcIcons";
import { RcSignButton } from "./rcSignButton";
import { RcSourceTermReview } from "./rcSourceTermReview";

const message = (error: unknown) => error instanceof Error ? error.message : "Could not save source data";

interface RcSourceTermImportProps {
  category: ReleaseCategoryInputs;
  dirty: boolean;
  disabled: boolean;
  onLoaded: (loaded: ReleaseCategoryInputs) => void;
}

function RcSourceTermImport({ category, dirty, disabled, onLoaded }: RcSourceTermImportProps): JSX.Element | null {
  const { editable, sourceTerms } = useRcWorkbook();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<File>();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const declined = useRef(false);
  useEffect(() => {
    if (pending || !declined.current) return;
    declined.current = false;
    trigger.current?.focus();
  }, [pending]);
  if (!editable || !sourceTerms || rcSourceIsLinked(category)) return null;
  const load = async (file: File): Promise<void> => {
    setPending(undefined); setBusy(true); setError("");
    try { onLoaded(await sourceTerms.importFile(category.releaseCategory, category.sourceTerm?.revision ?? 0, file)); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  };
  return <div>
    {pending ? <div className="st-confirm" role="group" aria-label="Load the file">
      <span>Load the file and lose your edits?</span>
      <RcSignButton sign="tick" label="Load the file" disabled={disabled} onClick={() => { void load(pending); }} />
      <RcSignButton sign="cross" label="Do not load the file" focused onClick={() => { declined.current = true; setPending(undefined); }} />
    </div> : <button ref={trigger} type="button" className="posnav__btn posnav__btn--sm" disabled={disabled || busy} onClick={() => input.current?.click()}>
      {category.sourceTerm?.originalFile ? <RCIcon.Refresh /> : <RCIcon.Plus />} {busy ? "Importing…" : category.sourceTerm?.originalFile ? "Replace file" : "Import file"}
    </button>}
      <WorkbookInput ref={input} type="file" hidden accept=".inp,.txt,.dat,text/plain" disabled={busy || disabled}
        aria-label="Import source-term file" onChange={(event) => {
          const file = event.target.files?.[0]; event.target.value = "";
          if (!file) return;
          if (dirty) { setError(""); setPending(file); return; }
          void load(file);
        }} />
    {error && <p className="pws-status pws-status--error" role="alert">{error}</p>}
  </div>;
}

export function RcSourceTermEditor({ category }: { category: ReleaseCategoryInputs }): JSX.Element {
  const { editable: workbookEditable, sourceTerms, sourceTermDrafts, setSourceTermDraft } = useRcWorkbook();
  const editable = workbookEditable && !rcSourceIsLinked(category);
  const source = category.sourceTerm;
  const draft = Object.prototype.hasOwnProperty.call(sourceTermDrafts, category.releaseCategory) ? sourceTermDrafts[category.releaseCategory] : undefined;
  const [values, setValues] = useState<RcSourceTermValues>(() => draft?.values ?? source?.values ?? { groups: [], inventory: [], releases: [] });
  const [baseRevision, setBaseRevision] = useState(draft?.baseRevision ?? source?.revision ?? 0);
  const [active, setActive] = useState(Boolean(source || draft));
  const [dirty, setDirty] = useState(Boolean(draft));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const previousDraft = useRef(draft);
  useEffect(() => {
    if (draft === previousDraft.current) return;
    previousDraft.current = draft;
    if (draft) {
      setValues(draft.values); setBaseRevision(draft.baseRevision); setDirty(true); setActive(true);
    } else if (dirty) {
      setValues(source?.values ?? { groups: [], inventory: [], releases: [] });
      setBaseRevision(source?.revision ?? 0); setDirty(false); setError("");
    }
  }, [draft, source, dirty]);
  useEffect(() => {
    if (!dirty && source) {
      setValues(source.values); setBaseRevision(source.revision); setActive(true);
    }
  }, [source, dirty]);
  const dis = !editable || !sourceTerms || busy;
  const edit = (next: RcSourceTermValues) => {
    setValues(next); setDirty(true); setError("");
    setSourceTermDraft(category.releaseCategory, { baseRevision, values: next });
  };
  const discard = (): void => {
    setValues(source?.values ?? { groups: [], inventory: [], releases: [] }); setBaseRevision(source?.revision ?? 0); setDirty(false); setError("");
    setSourceTermDraft(category.releaseCategory, undefined);
  };
  const loaded = (next: ReleaseCategoryInputs): void => {
    if (!next.sourceTerm) return;
    setValues(next.sourceTerm.values); setBaseRevision(next.sourceTerm.revision); setDirty(false); setError("");
    setSourceTermDraft(category.releaseCategory, undefined);
  };
  const save = async () => {
    const parsed = RcSourceTermValuesSchema.safeParse(values);
    if (!parsed.success) { setError(parsed.error.issues.slice(0, 4).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")); return; }
    if (!sourceTerms) return;
    setBusy(true); setError("");
    try {
      const result = await sourceTerms.saveValues(category.releaseCategory, baseRevision, parsed.data);
      setValues(result.sourceTerm!.values); setBaseRevision(result.sourceTerm!.revision); setDirty(false);
      setSourceTermDraft(category.releaseCategory, undefined);
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  };
  return <RcSourceTermReview category={category} values={values} active={active} disabled={dis} dirty={dirty}
    error={source && source.revision !== baseRevision && dirty ? "Source data changed. Discard these edits to load the latest values." : error}
    canSave={!dis && dirty && (source?.revision ?? 0) === baseRevision}
    importControl={<RcSourceTermImport category={category} dirty={dirty} disabled={busy} onLoaded={loaded} />}
    edit={edit} onEnter={() => setActive(true)} onSave={() => { void save(); }} onError={setError} onDiscard={discard} />;
}
