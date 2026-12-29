import { useCallback, useEffect, useRef, useState, type FocusEvent, type JSX } from "react";
import type { RcWeatherInputs, RcWeatherModel, RcWeatherSettings, RcWeatherTreatmentMode, RcWeatherTrialPage } from "interfaces-mef-types/rc/weather";
import { RC_WEATHER_LIMITS, RcWeatherModelSchema, RcWeatherSettingsSchema } from "interfaces-mef-types/zod/rc/weather";
import { weatherChecks, weatherFileData, weatherIssues, weatherModel, weatherSeasonNames, weatherSeasonalHeights, weatherTrialCount } from "interfaces-shared-types/rc-workbooks/weather";
import { weatherSeasonalRuleNames, weatherTreatmentNames } from "interfaces-shared-types/rc-workbooks/weather-trials";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { COUNT_VIEW, TEXT_VIEW, useWorkbookView } from "../workbooks/workbookViewMemory";
import { useRcWorkbook } from "./rcWorkbookContext";
import { RCIcon } from "./rcIcons";
import "./css/rcMeteorology.css";

const PAGE_ROWS = 8;
const TREATMENTS: RcWeatherTreatmentMode[] = ["constant", "fixed_start", "stratified"];
const SEASONAL_RULES = ["seasonal_day_only", "seasonal_day_night"] as const;
const STABILITY_CLASSES = ["A", "B", "C", "D", "E", "F"] as const;

interface WeatherDraft {
  settings: RcWeatherSettings;
  model: RcWeatherModel;
}

interface WeatherLimits {
  minimum: number;
  maximum: number;
}

const shown = (value: number | undefined): string => (value === undefined ? "" : String(value));
const counted = (value: number, singular: string): string => `${value.toLocaleString("en-US")} ${value === 1 ? singular : `${singular}s`}`;
const draftOf = (weather: RcWeatherInputs | undefined): WeatherDraft => ({ settings: { latitude: weather?.settings.latitude }, model: weatherModel(weather) });
const trialsKeyOf = (weather: RcWeatherInputs | undefined): string => JSON.stringify([weather?.revision, weather?.weatherFile, weather?.settings, weatherModel(weather)]);

interface WeatherNumberProps {
  label: string;
  value: number | undefined;
  limits: WeatherLimits;
  whole?: boolean;
  disabled: boolean;
  onCommit: (value: number | undefined) => boolean;
}

function WeatherNumber({ label, value, limits, whole = false, disabled, onCommit }: WeatherNumberProps): JSX.Element {
  const [text, setText] = useState(() => shown(value));
  useEffect(() => {
    setText(shown(value));
  }, [value]);
  const leave = (event: FocusEvent<HTMLInputElement>): void => {
    const typed = event.currentTarget.value.trim();
    const next = typed === "" ? undefined : Number(typed);
    if (event.currentTarget.validity.badInput || next === value || !onCommit(next)) setText(shown(value));
  };
  return (
    <label>
      {label}
      <WorkbookInput className="posfield__input posmono" type="number" step={whole ? 1 : "any"} min={limits.minimum} max={limits.maximum} aria-label={label} disabled={disabled} value={text}
        onChange={(event) => setText(event.target.value)} onBlur={leave} />
    </label>
  );
}

export function RcMeteorologyPanel(): JSX.Element {
  const { rc, editable: workbookEditable, weather: actions } = useRcWorkbook();
  const weather = rc.meteorologicalData.weatherInputs;
  const editable = workbookEditable && actions !== undefined;
  const [draft, setDraft] = useState<WeatherDraft>(() => draftOf(weather));
  const [page, setPage] = useWorkbookView<number>("rc.weather.trials.page", 0, COUNT_VIEW, false);
  const [shownKey, setShownKey] = useWorkbookView<string>("rc.weather.trials.shown", "", TEXT_VIEW, false);
  const [trials, setTrials] = useState<RcWeatherTrialPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trialError, setTrialError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const inFlight = useRef(0);
  const refused = useRef(false);
  const armed = useRef(false);
  const shownRevision = useRef(weather?.revision ?? 0);
  const latestWeather = useRef(weather);
  latestWeather.current = weather;

  const adopt = useCallback((next: RcWeatherInputs | undefined): void => {
    shownRevision.current = next?.revision ?? 0;
    setDraft(draftOf(next));
  }, []);

  useEffect(() => {
    if (inFlight.current > 0 || (weather?.revision ?? 0) === shownRevision.current) return;
    adopt(weather);
  }, [weather, adopt]);

  const revision = weather?.revision ?? 0;
  const total = weatherTrialCount(weather);
  const wanted = shownKey === trialsKeyOf(weather) && weatherModel(weather).mode !== "constant";
  const listed = wanted && total > 0;
  const issue = wanted ? weatherIssues(weather).at(0) : undefined;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_ROWS));
  const pageIndex = Math.min(page, pageCount - 1);
  const offset = pageIndex * PAGE_ROWS;

  useEffect(() => {
    if (actions === undefined || !listed) {
      setTrials(undefined);
      setTrialError("");
      return undefined;
    }
    let cancelled = false;
    const read = async (): Promise<void> => {
      try {
        const result = await actions.readTrials(offset, PAGE_ROWS);
        if (cancelled) return;
        setTrials(result);
        setTrialError("");
      } catch (failure) {
        if (cancelled) return;
        setTrials(undefined);
        setTrialError(failure instanceof Error ? failure.message : "Could not read the weather trials");
      }
    };
    void read();
    return () => {
      cancelled = true;
    };
  }, [actions, listed, revision, offset]);

  const send = async (next: WeatherDraft): Promise<void> => {
    if (actions === undefined) return;
    inFlight.current += 1;
    try {
      const saved = await actions.save(next.settings, next.model);
      shownRevision.current = saved.revision;
      latestWeather.current = saved;
    } catch (failure) {
      refused.current = true;
      setError(failure instanceof Error ? failure.message : "Could not save the weather inputs");
    } finally {
      inFlight.current -= 1;
      if (inFlight.current === 0) {
        if (refused.current) {
          refused.current = false;
          adopt(latestWeather.current);
        }
        if (armed.current) {
          armed.current = false;
          setShownKey(trialsKeyOf(latestWeather.current));
        }
      }
    }
  };
  const refusalOf = (next: WeatherDraft): string | undefined => RcWeatherSettingsSchema.safeParse(next.settings).error?.issues.at(0)?.message
    ?? RcWeatherModelSchema.safeParse(next.model).error?.issues.at(0)?.message
    ?? weatherChecks({ revision, settings: next.settings, model: next.model, data: weather?.data, weatherFile: weather?.weatherFile }).invalid.at(0);
  const commit = (next: WeatherDraft): boolean => {
    const refusal = refusalOf(next);
    if (refusal !== undefined) {
      setError(refusal);
      return false;
    }
    setError("");
    setDraft(next);
    void send(next);
    return true;
  };
  const show = (): void => {
    setPage(0);
    if (inFlight.current > 0) armed.current = true;
    else setShownKey(trialsKeyOf(latestWeather.current));
  };
  const load = async (chosen: File): Promise<void> => {
    if (actions === undefined) return;
    setBusy(true);
    setError("");
    try {
      adopt(await actions.importFile(chosen));
      setPage(0);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load the weather file");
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
      setError(failure instanceof Error ? failure.message : "Could not open the weather file");
    }
  };

  const model = draft.model;
  const fileData = weatherFileData(weather);
  const file = fileData ? weather?.weatherFile : undefined;
  const seasonal = fileData?.mixingHeightMode === "seasonal" ? weatherSeasonalHeights(weather) : undefined;
  const seasonalRule = model.mixingHeight === "seasonal_day_night" ? "seasonal_day_night" : "seasonal_day_only";
  const usesFile = model.mode !== "constant";
  const editModel = (change: Partial<RcWeatherModel>): boolean => commit({ ...draft, model: { ...model, ...change } });
  const chooseMode = (mode: RcWeatherTreatmentMode): void => {
    const positioned = model.fixedStart?.day !== undefined && model.fixedStart.period !== undefined;
    editModel(mode === "fixed_start" && fileData && !positioned ? { mode, fixedStart: { ...fileData.first } } : { mode });
  };

  return (
    <div className="poscard rc-handoff__wide-card rc-meteorology">
      <div className="rc-meteorology__fields">
        <label>
          Trial selection
          <select className="posfield__select rc-meteorology__choice" aria-label="Trial selection" disabled={!editable} value={model.mode} onChange={(event) => {
            const mode = TREATMENTS.find((item) => item === event.target.value);
            if (mode !== undefined) chooseMode(mode);
          }}>
            {TREATMENTS.map((mode) => <option key={mode} value={mode}>{weatherTreatmentNames[mode]}</option>)}
          </select>
        </label>
        <div className="rc-meteorology__group">
          {model.mode === "constant" && (
            <>
              <WeatherNumber label="Wind speed (m/s)" value={model.constant?.windSpeedMetresPerSecond} limits={RC_WEATHER_LIMITS.windSpeedMetresPerSecond} disabled={!editable}
                onCommit={(value) => editModel({ constant: { ...model.constant, windSpeedMetresPerSecond: value } })} />
              <label>
                Stability class
                <select className="posfield__select" aria-label="Stability class" disabled={!editable} value={model.constant?.stabilityClass ?? ""} onChange={(event) => {
                  editModel({ constant: { ...model.constant, stabilityClass: STABILITY_CLASSES.find((item) => item === event.target.value) } });
                }}>
                  <option value="" />
                  {STABILITY_CLASSES.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <WeatherNumber label="Mixing height (m)" value={model.constant?.mixingHeightMetres} limits={RC_WEATHER_LIMITS.mixingHeightMetres} disabled={!editable}
                onCommit={(value) => editModel({ constant: { ...model.constant, mixingHeightMetres: value } })} />
            </>
          )}
          {model.mode === "fixed_start" && (
            <>
              <WeatherNumber label="Day" value={model.fixedStart?.day} limits={RC_WEATHER_LIMITS.day} whole disabled={!editable}
                onCommit={(value) => editModel({ fixedStart: { ...model.fixedStart, day: value } })} />
              <WeatherNumber label="Period" value={model.fixedStart?.period} limits={RC_WEATHER_LIMITS.period} whole disabled={!editable}
                onCommit={(value) => editModel({ fixedStart: { ...model.fixedStart, period: value } })} />
            </>
          )}
          {model.mode === "stratified" && (
            <>
              <WeatherNumber label="Records in each day" value={model.sampling?.samplesPerDay} limits={RC_WEATHER_LIMITS.samplesPerDay} whole disabled={!editable}
                onCommit={(value) => editModel({ sampling: { ...model.sampling, samplesPerDay: value } })} />
              <WeatherNumber label="Random seed" value={model.sampling?.randomSeed} limits={RC_WEATHER_LIMITS.randomSeed} whole disabled={!editable}
                onCommit={(value) => editModel({ sampling: { ...model.sampling, randomSeed: value } })} />
            </>
          )}
          {usesFile && <button type="button" className="posnav__btn posnav__btn--primary rc-meteorology__show" onClick={show}>Show trials</button>}
        </div>
      </div>
      {(error || issue) && <p className="rc-meteorology__error" role="alert">{error || issue}</p>}
      {usesFile && (
        <div className="rc-meteorology__file">
          <div className="rc-meteorology__file-info">
            {file && fileData && (
              <>
                <span>Weather file</span>
                <strong>{file.filename}</strong>
                <span>{`${counted(fileData.dayCount, "day")} · ${counted(fileData.recordCount, "record")}`}</span>
              </>
            )}
          </div>
          <div className="rc-meteorology__file-actions">
            {editable && (
              <button type="button" className="posnav__btn posnav__btn--sm" disabled={busy} onClick={() => picker.current?.click()}>
                {file ? <RCIcon.Refresh /> : <RCIcon.Plus />} {busy ? "Importing…" : file ? "Replace file" : "Import file"}
              </button>
            )}
            {file && (
              <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => { void view(file.documentId); }}>
                <RCIcon.Eye /> View file
              </button>
            )}
            {editable && (
              <WorkbookInput ref={picker} type="file" hidden accept=".met,.MET,.txt,.inp" disabled={busy} aria-label="Import weather file" onChange={(event) => {
                const chosen = event.target.files?.[0];
                event.target.value = "";
                if (chosen) void load(chosen);
              }} />
            )}
          </div>
        </div>
      )}
      {usesFile && seasonal && (
        <>
          <div className="rc-meteorology__fields rc-meteorology__fields--rule">
            <label>
              Mixing height
              <select className="posfield__select rc-meteorology__choice" aria-label="Mixing height" disabled={!editable} value={seasonalRule} onChange={(event) => {
                const rule = SEASONAL_RULES.find((item) => item === event.target.value);
                if (rule !== undefined) editModel({ mixingHeight: rule });
              }}>
                {SEASONAL_RULES.map((rule) => <option key={rule} value={rule}>{weatherSeasonalRuleNames[rule]}</option>)}
              </select>
            </label>
            {seasonalRule === "seasonal_day_night" && (
              <WeatherNumber label="Latitude (°)" value={draft.settings.latitude} limits={RC_WEATHER_LIMITS.latitude} disabled={!editable}
                onCommit={(value) => commit({ ...draft, settings: { latitude: value } })} />
            )}
          </div>
          <table className="postable rc-meteorology__seasons" aria-label="Seasonal mixing heights">
            <thead>
              <tr>
                <th>Season</th>
                <th>Morning (m)</th>
                <th>Afternoon (m)</th>
              </tr>
            </thead>
            <tbody>
              {weatherSeasonNames.map((name, index) => (
                <tr key={name}>
                  <td>{name}</td>
                  <td>{seasonal.morningMetres[index]}</td>
                  <td>{seasonal.afternoonMetres[index]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {usesFile && listed && trials && (
        <>
          <table className="postable rc-meteorology__table" aria-label="Weather trials">
            <thead>
              <tr>
                <th>Trial</th>
                <th>Day</th>
                <th>Period</th>
                <th>Wind speed (m/s)</th>
                <th>Stability class</th>
                <th>Mixing height (m)</th>
              </tr>
            </thead>
            <tbody>
              {trials.trials.map((trial) => (
                <tr key={trial.id}>
                  <td>{trial.id}</td>
                  <td>{trial.day}</td>
                  <td>{trial.period}</td>
                  <td>{trial.windSpeedMetresPerSecond}</td>
                  <td>{trial.stabilityClass}</td>
                  <td>{trial.mixingHeightMetres}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {total > PAGE_ROWS && (
            <div className="rc-meteorology__pager">
              <span>{`${offset + 1}–${Math.min(offset + PAGE_ROWS, total)} of ${total} trials`}</span>
              <div>
                <button type="button" className="posnav__btn posnav__btn--sm" disabled={pageIndex === 0} aria-label="Previous trials" onClick={() => setPage(pageIndex - 1)}>Previous</button>
                <button type="button" className="posnav__btn posnav__btn--sm" disabled={pageIndex >= pageCount - 1} aria-label="Next trials" onClick={() => setPage(pageIndex + 1)}>Next</button>
              </div>
            </div>
          )}
        </>
      )}
      {usesFile && trialError && <p className="rc-meteorology__error rc-meteorology__error--trials" role="alert">{trialError}</p>}
    </div>
  );
}
