import { useCallback, useEffect, useRef, useState, type FocusEvent, type JSX } from "react";
import type { RcSiteReceptors, RcSiteSettings } from "interfaces-mef-types/rc/site-receptors";
import { RC_RECEPTOR_LIMIT } from "interfaces-mef-types/zod/rc/site-receptors";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { useRcWorkbook } from "./rcWorkbookContext";
import { RCIcon } from "./rcIcons";
import { RcSignButton } from "./rcSignButton";
import "./css/rcSiteReceptors.css";

const PAGE_ROWS = 8;

interface ReceptorRow {
  key: number;
  distance: number | undefined;
}

const shown = (value: number | undefined): string => (value === undefined ? "" : String(value));
const settingsOf = (site: RcSiteReceptors | undefined): RcSiteSettings => ({ boundaryDistanceMetres: site?.settings.boundaryDistanceMetres, receptorHeightMetres: site?.settings.receptorHeightMetres });
const distancesOf = (rows: ReceptorRow[]): number[] => rows.flatMap((row) => (row.distance === undefined ? [] : [row.distance]));
const positive = (value: number | undefined): boolean => value !== undefined && Number.isFinite(value) && value > 0;
const positiveOrEmpty = (value: number | undefined): boolean => value === undefined || positive(value);
const zeroOrMoreOrEmpty = (value: number | undefined): boolean => value === undefined || (Number.isFinite(value) && value >= 0);

interface ReceptorNumberProps {
  label: string;
  value: number | undefined;
  disabled: boolean;
  focusTurn?: number;
  accepts: (value: number | undefined) => boolean;
  onCommit: (value: number | undefined) => void;
}

function ReceptorNumber({ label, value, disabled, focusTurn, accepts, onCommit }: ReceptorNumberProps): JSX.Element {
  const [text, setText] = useState(() => shown(value));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setText(shown(value));
  }, [value]);
  useEffect(() => {
    if (focusTurn !== undefined) input.current?.focus();
  }, [focusTurn]);
  const leave = (event: FocusEvent<HTMLInputElement>): void => {
    const typed = event.currentTarget.value.trim();
    const next = typed === "" ? undefined : Number(typed);
    if (event.currentTarget.validity.badInput || next === value || !accepts(next)) {
      setText(shown(value));
      return;
    }
    onCommit(next);
  };
  return (
    <WorkbookInput ref={input} className="posfield__input posmono" type="number" step="any" min={0} aria-label={label} disabled={disabled} value={text}
      onChange={(event) => setText(event.target.value)} onBlur={leave} />
  );
}

export function RcSiteReceptorsPanel(): JSX.Element {
  const { rc, editable: workbookEditable, siteReceptors: actions } = useRcWorkbook();
  const site = rc.protectiveActionParameters.siteAndReceptors;
  const editable = workbookEditable && actions !== undefined;
  const nextKey = useRef(0);
  const rowsOf = useCallback((distances: number[], held: ReceptorRow[]): ReceptorRow[] => distances.map((distance, index) => {
    const key = held[index]?.key ?? nextKey.current++;
    return { key, distance };
  }), []);
  const [settings, setSettings] = useState<RcSiteSettings>(() => settingsOf(site));
  const [rows, setRows] = useState<ReceptorRow[]>(() => rowsOf(site?.distancesMetres ?? [], []));
  const [page, setPage] = useState(0);
  const [added, setAdded] = useState<{ key: number; turn: number }>();
  const [pending, setPending] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const declined = useRef(false);
  const turns = useRef(0);
  const inFlight = useRef(0);
  const refused = useRef(false);
  const shownRevision = useRef(site?.revision ?? 0);
  const latestSite = useRef(site);
  latestSite.current = site;

  const adopt = useCallback((next: RcSiteReceptors | undefined, keepsNewRows: boolean): void => {
    shownRevision.current = next?.revision ?? 0;
    setSettings(settingsOf(next));
    setRows((held) => {
      const saved = rowsOf(next?.distancesMetres ?? [], held.filter((row) => row.distance !== undefined));
      return keepsNewRows ? [...saved, ...held.filter((row) => row.distance === undefined)] : saved;
    });
  }, [rowsOf]);

  useEffect(() => {
    if (inFlight.current > 0 || (site?.revision ?? 0) === shownRevision.current) return;
    adopt(site, true);
  }, [site, adopt]);

  useEffect(() => {
    if (pending || !declined.current) return;
    declined.current = false;
    trigger.current?.focus();
  }, [pending]);

  const send = async (nextSettings: RcSiteSettings, nextRows: ReceptorRow[]): Promise<void> => {
    if (actions === undefined) return;
    setError("");
    inFlight.current += 1;
    try {
      const saved = await actions.save(nextSettings, distancesOf(nextRows));
      shownRevision.current = saved.revision;
    } catch (failure) {
      refused.current = true;
      setError(failure instanceof Error ? failure.message : "Could not save the receptors");
    } finally {
      inFlight.current -= 1;
      if (inFlight.current === 0 && refused.current) {
        refused.current = false;
        adopt(latestSite.current, true);
      }
    }
  };

  const setSetting = (change: Partial<RcSiteSettings>): void => {
    const next = { ...settings, ...change };
    setSettings(next);
    void send(next, rows);
  };
  const setDistance = (key: number, distance: number | undefined): void => {
    const next = rows.map((row) => (row.key === key ? { ...row, distance } : row));
    setRows(next);
    setAdded(undefined);
    void send(settings, next);
  };
  const remove = (key: number): void => {
    const next = rows.filter((row) => row.key !== key);
    setRows(next);
    setAdded(undefined);
    if (distancesOf(next).length !== distancesOf(rows).length) void send(settings, next);
  };
  const focusRow = (key: number): void => {
    turns.current += 1;
    setAdded({ key, turn: turns.current });
  };
  const add = (): void => {
    const open = rows.findIndex((row) => row.distance === undefined);
    if (open >= 0) {
      setPage(Math.floor(open / PAGE_ROWS));
      focusRow(rows[open].key);
      return;
    }
    if (rows.length >= RC_RECEPTOR_LIMIT) {
      setError(`A workbook holds at most ${RC_RECEPTOR_LIMIT} receptors`);
      return;
    }
    const key = nextKey.current++;
    setError("");
    setRows([...rows, { key, distance: undefined }]);
    setPage(Math.floor(rows.length / PAGE_ROWS));
    focusRow(key);
  };
  const load = async (file: File): Promise<void> => {
    if (actions === undefined) return;
    setPending(undefined);
    setBusy(true);
    setError("");
    try {
      adopt(await actions.importFile(file), false);
      setPage(0);
      setAdded(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load the site file");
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
      setError(failure instanceof Error ? failure.message : "Could not open the site file");
    }
  };

  const file = site?.siteFile;
  const count = rows.length;
  const pageCount = Math.max(1, Math.ceil(count / PAGE_ROWS));
  const pageIndex = Math.min(page, pageCount - 1);
  const offset = pageIndex * PAGE_ROWS;
  const range = count === 0 ? "0 receptors" : `${offset + 1}–${Math.min(offset + PAGE_ROWS, count)} of ${count} ${count === 1 ? "receptor" : "receptors"}`;
  const savedCount = distancesOf(rows).length;

  return (
    <div className="poscard rc-handoff__wide-card rc-receptors">
      <div className="rc-receptors__fields">
        <label>
          EAB distance (m)
          <ReceptorNumber label="EAB distance (m)" value={settings.boundaryDistanceMetres} disabled={!editable} accepts={positiveOrEmpty} onCommit={(value) => setSetting({ boundaryDistanceMetres: value })} />
        </label>
        <label>
          Receptor height above ground (m)
          <ReceptorNumber label="Receptor height above ground (m)" value={settings.receptorHeightMetres} disabled={!editable} accepts={zeroOrMoreOrEmpty} onCommit={(value) => setSetting({ receptorHeightMetres: value })} />
        </label>
      </div>
      <div className="rc-receptors__file">
        <div className="rc-receptors__file-info">
          {file && <><span>Site file</span><strong>{file.filename}</strong></>}
        </div>
        <div className="rc-receptors__file-actions">
          {editable && pending && (
            <div className="rc-receptors__confirm" role="group" aria-label="Load the file">
              <span>{`Load the file and replace the ${savedCount} ${savedCount === 1 ? "receptor" : "receptors"}?`}</span>
              <RcSignButton sign="tick" label="Load the file" onClick={() => { void load(pending); }} />
              <RcSignButton sign="cross" label="Do not load the file" focused onClick={() => { declined.current = true; setPending(undefined); }} />
            </div>
          )}
          {editable && !pending && (
            <button ref={trigger} type="button" className="posnav__btn posnav__btn--sm" disabled={busy} onClick={() => picker.current?.click()}>
              {file ? <RCIcon.Refresh /> : <RCIcon.Plus />} {busy ? "Importing…" : file ? "Replace file" : "Import file"}
            </button>
          )}
          {file && (
            <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => { void view(file.documentId); }}>
              <RCIcon.Eye /> View file
            </button>
          )}
          {editable && (
            <WorkbookInput ref={picker} type="file" hidden accept=".txt,.inp,.dat,.rec,.rou,text/plain" disabled={busy} aria-label="Import site file" onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (!chosen) return;
              if (savedCount > 0) { setError(""); setPending(chosen); return; }
              void load(chosen);
            }} />
          )}
        </div>
      </div>
      <table className="postable rc-receptors__table" aria-label="Receptors">
        <thead>
          <tr>
            <th>Receptor</th>
            <th>Distance from the release (m)</th>
            <th aria-label="Remove" />
          </tr>
        </thead>
        <tbody>
          {rows.slice(offset, offset + PAGE_ROWS).map((row, index) => {
            const number = offset + index + 1;
            return (
              <tr key={row.key}>
                <td>{number}</td>
                <td>
                  <ReceptorNumber label={`Distance of receptor ${number}`} value={row.distance} disabled={!editable} focusTurn={added?.key === row.key ? added.turn : undefined} accepts={positive} onCommit={(value) => setDistance(row.key, value)} />
                </td>
                <td>{editable && <RcSignButton sign="minus" label={`Remove receptor ${number}`} onClick={() => remove(row.key)} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="rc-receptors__pager">
        <div className="rc-receptors__lead">
          {editable && <RcSignButton sign="plus" label="Add receptor" onClick={add} />}
          <span>{range}</span>
        </div>
        <div>
          <button type="button" className="posnav__btn posnav__btn--sm" disabled={pageIndex === 0} aria-label="Previous receptors" onClick={() => setPage(pageIndex - 1)}>Previous</button>
          <button type="button" className="posnav__btn posnav__btn--sm" disabled={pageIndex >= pageCount - 1} aria-label="Next receptors" onClick={() => setPage(pageIndex + 1)}>Next</button>
        </div>
      </div>
      {error && <p className="rc-receptors__error" role="alert">{error}</p>}
    </div>
  );
}
