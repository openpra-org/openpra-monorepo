import { useCallback, useEffect, useRef, useState, type FocusEvent, type JSX } from "react";
import type { RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { RcGroupVelocity, RcTransportInputs, RcTransportSettings } from "interfaces-mef-types/rc/transport";
import { RC_VELOCITY_LIMITS } from "interfaces-mef-types/zod/rc/transport";
import { decayModeNames, decayModes, groupVelocity, nobleGasGroup, transportCategory, transportSettings, velocityText } from "interfaces-shared-types/rc-workbooks/transport";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { COUNT_VIEW, TEXT_VIEW, useWorkbookView } from "../workbooks/workbookViewMemory";
import { useRcWorkbook } from "./rcWorkbookContext";
import { categoryTitle } from "./rcMsSourceTerm";
import { RCIcon } from "./rcIcons";
import { RcSignButton } from "./rcSignButton";
import "./css/rcTransport.css";

const PAGE_ROWS = 10;

type RcSourceGroup = RcSourceTermValues["groups"][number];

const accepted = (value: number | undefined): boolean =>
  value === undefined || (Number.isFinite(value) && value >= RC_VELOCITY_LIMITS.minimum && value <= RC_VELOCITY_LIMITS.maximum);
function withSettings(inputs: RcTransportInputs | undefined, categoryId: string, settings: RcTransportSettings): RcTransportInputs {
  const categories = inputs?.categories ?? [];
  const previous = categories.find((category) => category.categoryId === categoryId);
  return { revision: inputs?.revision ?? 0, categories: [...categories.filter((category) => category.categoryId !== categoryId), { ...previous, categoryId, settings }] };
}
function savedVelocities(source: RcSourceTermValues | undefined, settings: RcTransportSettings, changed?: { group: RcSourceGroup; velocity: number | undefined }): RcGroupVelocity[] {
  if (source === undefined) return [];
  return source.groups.flatMap((group) => {
    if (nobleGasGroup(source, group.id)) return [];
    const velocity = changed !== undefined && changed.group.id === group.id ? changed.velocity : groupVelocity(source, settings, group);
    return velocity === undefined ? [] : [{ groupId: group.id, name: group.name, velocity }];
  });
}

interface VelocityFieldProps {
  label: string;
  value: number | undefined;
  disabled: boolean;
  onCommit: (value: number | undefined) => void;
}

function VelocityField({ label, value, disabled, onCommit }: VelocityFieldProps): JSX.Element {
  const [text, setText] = useState(() => velocityText(value));
  useEffect(() => {
    setText(velocityText(value));
  }, [value]);
  const leave = (event: FocusEvent<HTMLInputElement>): void => {
    const typed = event.currentTarget.value.trim();
    const next = typed === "" ? undefined : Number(typed);
    if (event.currentTarget.validity.badInput || typed === velocityText(value) || next === value || !accepted(next)) {
      setText(velocityText(value));
      return;
    }
    onCommit(next);
  };
  return (
    <WorkbookInput className="posfield__input posmono" type="number" step="any" min={RC_VELOCITY_LIMITS.minimum} max={RC_VELOCITY_LIMITS.maximum} aria-label={label} disabled={disabled} value={text}
      onChange={(event) => setText(event.target.value)} onBlur={leave} />
  );
}

export function RcTransportPanel(): JSX.Element {
  const { rc, linked, editable: workbookEditable, transport: actions } = useRcWorkbook();
  const inputs = rc.atmosphericTransportAndDispersion.transportInputs;
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
  const editable = workbookEditable && actions !== undefined;
  const [pickedId, setPickedId] = useWorkbookView<string>("rc.transport.category", "", TEXT_VIEW);
  const [page, setPage] = useWorkbookView<number>("rc.transport.page", 0, COUNT_VIEW, false);
  const [held, setHeld] = useState<RcTransportInputs | undefined>(inputs);
  const [pending, setPending] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const declined = useRef(false);
  const inFlight = useRef(0);
  const refused = useRef(false);
  const shownRevision = useRef(inputs?.revision ?? 0);
  const latestInputs = useRef(inputs);
  latestInputs.current = inputs;

  const adopt = useCallback((next: RcTransportInputs | undefined): void => {
    shownRevision.current = next?.revision ?? 0;
    setHeld(next);
  }, []);

  useEffect(() => {
    if (inFlight.current > 0 || (inputs?.revision ?? 0) === shownRevision.current) return;
    adopt(inputs);
  }, [inputs, adopt]);

  useEffect(() => {
    if (pending || !declined.current) return;
    declined.current = false;
    trigger.current?.focus();
  }, [pending]);

  const category = categories.find((entry) => entry.releaseCategory === pickedId) ?? categories[0];
  const categoryId = category?.releaseCategory ?? "";
  const source = category?.sourceTerm?.values;
  const groups = source?.groups ?? [];
  const stored = transportCategory(held, categoryId);
  const settings = transportSettings(stored);
  const file = stored?.deposition?.file;
  const typedCount = savedVelocities(source, settings).length;

  const send = async (id: string, next: RcTransportSettings): Promise<void> => {
    if (actions === undefined) return;
    setError("");
    inFlight.current += 1;
    try {
      const saved = await actions.save(id, next);
      shownRevision.current = saved.revision;
    } catch (failure) {
      refused.current = true;
      setError(failure instanceof Error ? failure.message : "Could not save the atmospheric dispersion inputs");
    } finally {
      inFlight.current -= 1;
      if (inFlight.current === 0 && refused.current) {
        refused.current = false;
        adopt(latestInputs.current);
      }
    }
  };
  const store = (next: RcTransportSettings): void => {
    if (category === undefined) return;
    setHeld((current) => withSettings(current, categoryId, next));
    void send(categoryId, next);
  };
  const setVelocity = (group: RcSourceGroup, velocity: number | undefined): void => {
    store({ decayMode: settings.decayMode, groupVelocities: savedVelocities(source, settings, { group, velocity }) });
  };
  const pick = (id: string): void => {
    setPickedId(id);
    setPage(0);
    setPending(undefined);
    setError("");
  };
  const load = async (chosen: File): Promise<void> => {
    if (actions === undefined || category === undefined) return;
    setPending(undefined);
    setBusy(true);
    setError("");
    try {
      adopt(await actions.importFile(categoryId, chosen));
      setPage(0);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load the deposition file");
    } finally {
      setBusy(false);
    }
  };
  const view = async (documentId: string): Promise<void> => {
    if (actions === undefined) return;
    setError("");
    try {
      await actions.viewFile(documentId);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not open the deposition file");
    }
  };

  const count = groups.length;
  const pageCount = Math.max(1, Math.ceil(count / PAGE_ROWS));
  const pageIndex = Math.min(page, pageCount - 1);
  const offset = pageIndex * PAGE_ROWS;

  return (
    <div className="poscard rc-handoff__wide-card rc-transport">
      <div className="rc-transport__fields">
        <label>
          Release category
          <select className="posfield__select" aria-label="Release category" disabled={category === undefined} value={categoryId} onChange={(event) => pick(event.target.value)}>
            {categories.map((entry) => <option key={entry.releaseCategory} value={entry.releaseCategory}>{categoryTitle(linked, entry.releaseCategory)}</option>)}
          </select>
        </label>
        <label>
          Radioactive decay
          <select className="posfield__select" aria-label="Radioactive decay" disabled={!editable || category === undefined} value={category === undefined ? "" : settings.decayMode} onChange={(event) => {
            const decayMode = decayModes.find((mode) => mode === event.target.value);
            if (decayMode !== undefined) store({ decayMode, groupVelocities: savedVelocities(source, settings) });
          }}>
            {category !== undefined && decayModes.map((mode) => <option key={mode} value={mode}>{decayModeNames[mode]}</option>)}
          </select>
        </label>
      </div>
      {(file !== undefined || editable) && <div className="rc-transport__file">
        <div className="rc-transport__file-info">
          {file && <><span>Deposition file</span><strong>{file.filename}</strong></>}
        </div>
        <div className="rc-transport__file-actions">
          {editable && pending && (
            <div className="rc-transport__confirm" role="group" aria-label="Load the file">
              <span>{`Load the file and replace the ${typedCount} ${typedCount === 1 ? "velocity" : "velocities"}?`}</span>
              <RcSignButton sign="tick" label="Load the file" onClick={() => { void load(pending); }} />
              <RcSignButton sign="cross" label="Do not load the file" focused onClick={() => { declined.current = true; setPending(undefined); }} />
            </div>
          )}
          {editable && !pending && (
            <button ref={trigger} type="button" className="posnav__btn posnav__btn--sm" disabled={busy || groups.length === 0} onClick={() => picker.current?.click()}>
              {file ? <RCIcon.Refresh /> : <RCIcon.Plus />} {busy ? "Importing…" : file ? "Replace file" : "Import file"}
            </button>
          )}
          {file && (
            <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => { void view(file.documentId); }}>
              <RCIcon.Eye /> View file
            </button>
          )}
          {editable && (
            <WorkbookInput ref={picker} type="file" hidden accept=".inp,.txt,.dat,text/plain" disabled={busy} aria-label="Import deposition file" onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (!chosen) return;
              if (typedCount > 0) { setError(""); setPending(chosen); return; }
              void load(chosen);
            }} />
          )}
        </div>
      </div>}
      <table className="postable rc-transport__table" aria-label="Deposition velocities">
        <thead>
          <tr>
            <th>Chemical group</th>
            <th>Deposition velocity (m/s)</th>
          </tr>
        </thead>
        <tbody>
          {source !== undefined && groups.slice(offset, offset + PAGE_ROWS).map((group) => (
            <tr key={`${categoryId}:${String(group.id)}`}>
              <td>{group.name}</td>
              <td>
                {nobleGasGroup(source, group.id)
                  ? <span className="posmono rc-transport__zero">0</span>
                  : <VelocityField label={`Deposition velocity of ${group.name}`} value={groupVelocity(source, settings, group)} disabled={!editable} onCommit={(value) => setVelocity(group, value)} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {count > PAGE_ROWS && (
        <div className="rc-transport__pager">
          <span>{`${offset + 1}–${Math.min(offset + PAGE_ROWS, count)} of ${count} groups`}</span>
          <div>
            <button type="button" className="posnav__btn posnav__btn--sm" disabled={pageIndex === 0} aria-label="Previous groups" onClick={() => setPage(pageIndex - 1)}>Previous</button>
            <button type="button" className="posnav__btn posnav__btn--sm" disabled={pageIndex >= pageCount - 1} aria-label="Next groups" onClick={() => setPage(pageIndex + 1)}>Next</button>
          </div>
        </div>
      )}
      {error && <p className="rc-transport__error" role="alert">{error}</p>}
    </div>
  );
}
