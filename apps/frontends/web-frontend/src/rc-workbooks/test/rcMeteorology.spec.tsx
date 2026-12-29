import { useMemo, useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { RcWeatherData, RcWeatherInputs, RcWeatherModel, RcWeatherSettings, RcWeatherTrial, RcWeatherTrialPage } from "interfaces-mef-types/rc/weather";
import { createPublishedRcSeed } from "../../../../../backends/web-backend/src/example-workbooks/seeds/rc-published-inputs-seed";
import { RcMeteorologyPanel } from "../rcMeteorology";
import { RcWorkbookProvider, type RcWeatherActions, type RcWorkbookData } from "../rcWorkbookContext";

const YEAR_FILE = { documentId: "5f0c1b9e-3d0a-4f55-9b0e-1c2d3e4f5a6b", filename: "weather-year.MET", sha256: "a".repeat(64), size: 245441, uploadedAt: "2026-12-22T00:00:00.000Z" };
const YEAR: RcWeatherData = { recordCount: 8760, dayCount: 365, first: { day: 1, period: 1 }, last: { day: 365, period: 24 }, intervalMinutes: 60, mixingHeightMode: "per_record", gaps: 0 };
const SEASONAL_YEAR: RcWeatherData = { ...YEAR, mixingHeightMode: "seasonal", seasonalHeightsMetres: [590, 530, 430, 500, 1120, 1800, 1830, 1010] };
const FIRST_RECORD: RcWeatherModel = { mode: "fixed_start", mixingHeight: "file", fixedStart: { day: 1, period: 1 } };
const yearWeather = (data: RcWeatherData, model: RcWeatherModel): RcWeatherInputs => ({ revision: 4, settings: {}, model, data, weatherFile: YEAR_FILE });
const trial = (index: number): RcWeatherTrial => ({ id: String(index + 1), day: index + 1, period: ((index * 7) % 24) + 1, windSpeedMetresPerSecond: 2.2, stabilityClass: "E", mixingHeightMetres: 140 });

interface Options { weather?: RcWeatherInputs | null; trials?: RcWeatherTrial[]; editable?: boolean }

function setup(options: Options = {}) {
  const rc = createPublishedRcSeed();
  const state: { weather: RcWeatherInputs | undefined; trials: RcWeatherTrial[] } = {
    weather: options.weather === null ? undefined : options.weather ?? rc.meteorologicalData.weatherInputs,
    trials: options.trials ?? [trial(0)],
  };
  rc.meteorologicalData.weatherInputs = state.weather;
  const readTrials = jest.fn(async (offset: number, limit: number): Promise<RcWeatherTrialPage> => ({ revision: state.weather?.revision ?? 0, total: state.trials.length, offset, trials: state.trials.slice(offset, offset + limit) }));
  const save = jest.fn(async (settings: RcWeatherSettings, model: RcWeatherModel): Promise<RcWeatherInputs> => ({ ...state.weather, revision: (state.weather?.revision ?? 0) + 1, settings, model }));
  const importFile = jest.fn(async (_file: File): Promise<RcWeatherInputs> => yearWeather(YEAR, FIRST_RECORD));
  const viewFile = jest.fn(async (_documentId: string): Promise<void> => undefined);
  function Harness() {
    const [data, setData] = useState(() => ({ rc, cc: {}, nms: [] }) as unknown as RcWorkbookData);
    const weather = useMemo<RcWeatherActions>(() => {
      const adopt = (next: RcWeatherInputs): RcWeatherInputs => {
        state.weather = next;
        setData((current) => ({ ...current, rc: { ...current.rc, meteorologicalData: { ...current.rc.meteorologicalData, weatherInputs: next } } }));
        return next;
      };
      return { importFile: async (file) => adopt(await importFile(file)), save: async (settings, model) => adopt(await save(settings, model)), readTrials, viewFile };
    }, []);
    return <RcWorkbookProvider data={data} editable={options.editable ?? true} mutateRc={jest.fn()} weather={weather}><RcMeteorologyPanel /></RcWorkbookProvider>;
  }
  render(<Harness />);
  return { state, readTrials, save, importFile, viewFile };
}

const choice = (name: string): HTMLElement => screen.getByRole("combobox", { name });
const field = (name: string): HTMLElement => screen.getByRole("spinbutton", { name });
const optionTexts = (name: string): (string | null)[] => within(choice(name)).getAllByRole("option").map((option) => option.textContent);
const cells = (name: string): (string | null)[][] => Array.from(screen.getByRole("table", { name }).querySelectorAll("tr")).map((row) => Array.from(row.children).map((cell) => cell.textContent));
const firstCells = (name: string): (string | null)[] => cells(name).slice(1).map((row) => row[0]);
const fileRow = (): (string | null)[] => Array.from(document.querySelectorAll(".rc-meteorology__file-info > *")).map((part) => part.textContent);
function type(name: string, value: string): void {
  fireEvent.change(field(name), { target: { value } });
  fireEvent.blur(field(name));
}
function showTrials(): void {
  fireEvent.click(screen.getByRole("button", { name: "Show trials" }));
}

describe("Step 03 meteorology", () => {
  it("shows the trial selection and the weather file on one card with no tabs, and the trials only after a press of the button", async () => {
    const { readTrials } = setup();
    expect(choice("Trial selection")).toHaveValue("fixed_start");
    expect(optionTexts("Trial selection")).toEqual(["Constant weather", "One record of the weather file", "Random records of each day"]);
    expect(field("Day")).toHaveValue(1);
    expect(field("Period")).toHaveValue(1);
    expect(fileRow()).toEqual(["Weather file", "MacMetGen-Noah-published-day.MET", "1 day · 24 records"]);
    expect(screen.getByRole("button", { name: "Replace file" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "View file" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Show trials" })).toBeEnabled();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(readTrials).not.toHaveBeenCalled();
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    expect(cells("Weather trials")).toEqual([["Trial", "Day", "Period", "Wind speed (m/s)", "Stability class", "Mixing height (m)"], ["1", "1", "1", "2.2", "E", "140"]]);
    expect(readTrials).toHaveBeenCalledWith(0, 8);
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.queryAllByRole("heading")).toEqual([]);
    expect(screen.queryByRole("combobox", { name: "Mixing height" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next trials" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("saves a typed value when the cursor leaves the field and refuses a value that the file or the range does not allow", async () => {
    const { save, state } = setup();
    type("Period", "24");
    await waitFor(() => expect(state.weather?.model?.fixedStart?.period).toBe(24));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith({}, { mode: "fixed_start", mixingHeight: "file", fixedStart: { day: 1, period: 24 } });
    type("Period", "25");
    expect(screen.getByRole("alert")).toHaveTextContent("The weather file holds no record for this day and period.");
    expect(field("Period")).toHaveValue(24);
    type("Day", "366");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a day from 1 to 365.");
    expect(field("Day")).toHaveValue(1);
    type("Day", "1.5");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a day from 1 to 365.");
    expect(save).toHaveBeenCalledTimes(1);
    type("Period", "3");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(state.weather?.model?.fixedStart?.period).toBe(3));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({}, { mode: "fixed_start", mixingHeight: "file", fixedStart: { day: 1, period: 3 } });
  });

  it("hides the trials when a saved input changes and shows them again after a press of the button", async () => {
    const { readTrials, state } = setup();
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    type("Period", "25");
    expect(screen.getByRole("alert")).toHaveTextContent("The weather file holds no record for this day and period.");
    expect(screen.getByRole("table", { name: "Weather trials" })).toBeInTheDocument();
    type("Period", "5");
    await waitFor(() => expect(screen.queryByRole("table")).not.toBeInTheDocument());
    expect(state.weather?.model?.fixedStart?.period).toBe(5);
    expect(readTrials).toHaveBeenCalledTimes(1);
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    expect(readTrials).toHaveBeenCalledTimes(2);
    fireEvent.change(screen.getByLabelText("Import weather file"), { target: { files: [new File(["weather"], "weather-year.MET")] } });
    expect(await screen.findByText("weather-year.MET")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(readTrials).toHaveBeenCalledTimes(2);
  });

  it("saves a typed value before it shows the trials when the button is pressed from the field", async () => {
    const { save, readTrials, state } = setup();
    type("Period", "5");
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    expect(state.weather?.model?.fixedStart?.period).toBe(5);
    expect(save).toHaveBeenCalledTimes(1);
    expect(readTrials).toHaveBeenCalledTimes(1);
  });

  it("starts with constant weather, saves the three values and shows no weather file, no button and no table", async () => {
    const { save, readTrials, state } = setup({ weather: null });
    expect(choice("Trial selection")).toHaveValue("constant");
    expect(field("Wind speed (m/s)")).toHaveValue(null);
    expect(choice("Stability class")).toHaveValue("");
    expect(optionTexts("Stability class")).toEqual(["", "A", "B", "C", "D", "E", "F"]);
    expect(field("Mixing height (m)")).toHaveValue(null);
    expect(screen.queryByText("Weather file")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import file" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show trials" })).not.toBeInTheDocument();
    type("Wind speed (m/s)", "2.2");
    await waitFor(() => expect(state.weather?.model?.constant?.windSpeedMetresPerSecond).toBe(2.2));
    expect(save).toHaveBeenLastCalledWith({}, { mode: "constant", constant: { windSpeedMetresPerSecond: 2.2 } });
    fireEvent.change(choice("Stability class"), { target: { value: "E" } });
    await waitFor(() => expect(state.weather?.model?.constant?.stabilityClass).toBe("E"));
    type("Mixing height (m)", "140");
    await waitFor(() => expect(state.weather?.model?.constant?.mixingHeightMetres).toBe(140));
    expect(save).toHaveBeenCalledTimes(3);
    expect(save).toHaveBeenLastCalledWith({}, { mode: "constant", constant: { windSpeedMetresPerSecond: 2.2, stabilityClass: "E", mixingHeightMetres: 140 } });
    type("Wind speed (m/s)", "0.2");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a wind speed from 0.5 to 30 m/s.");
    expect(field("Wind speed (m/s)")).toHaveValue(2.2);
    type("Mixing height (m)", "50");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a mixing height from 100 to 10000 m.");
    expect(save).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(readTrials).not.toHaveBeenCalled();
  });

  it("asks for a weather file for a file option and lists the record after the import and a press of the button", async () => {
    const { save, importFile, readTrials, state } = setup({ weather: null });
    fireEvent.change(choice("Trial selection"), { target: { value: "fixed_start" } });
    await waitFor(() => expect(state.weather?.model?.mode).toBe("fixed_start"));
    expect(save).toHaveBeenLastCalledWith({}, { mode: "fixed_start" });
    expect(field("Day")).toHaveValue(null);
    expect(field("Period")).toHaveValue(null);
    expect(fileRow()).toEqual([]);
    expect(screen.getByRole("button", { name: "Import file" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "View file" })).not.toBeInTheDocument();
    showTrials();
    expect(screen.getByRole("alert")).toHaveTextContent("Import the weather file.");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const chosen = new File(["weather"], "weather-year.MET");
    fireEvent.change(screen.getByLabelText("Import weather file"), { target: { files: [chosen] } });
    expect(await screen.findByRole("button", { name: "Replace file" })).toBeEnabled();
    expect(importFile).toHaveBeenCalledWith(chosen);
    expect(fileRow()).toEqual(["Weather file", "weather-year.MET", "365 days · 8,760 records"]);
    expect(screen.getByRole("button", { name: "View file" })).toBeEnabled();
    expect(field("Day")).toHaveValue(1);
    expect(field("Period")).toHaveValue(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(readTrials).not.toHaveBeenCalled();
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    expect(firstCells("Weather trials")).toEqual(["1"]);
  });

  it("lists the trials of random records eight at a time", async () => {
    const { readTrials, save } = setup({ weather: yearWeather(YEAR, { mode: "stratified", mixingHeight: "file", sampling: { randomSeed: 1, samplesPerDay: 1 } }), trials: Array.from({ length: 365 }, (_unused, index) => trial(index)) });
    expect(choice("Trial selection")).toHaveValue("stratified");
    expect(field("Records in each day")).toHaveValue(1);
    expect(field("Random seed")).toHaveValue(1);
    expect(screen.queryByText("1–8 of 365 trials")).not.toBeInTheDocument();
    showTrials();
    expect(await screen.findByText("1–8 of 365 trials")).toBeInTheDocument();
    expect(readTrials).toHaveBeenLastCalledWith(0, 8);
    expect(firstCells("Weather trials")).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
    expect(screen.getByRole("button", { name: "Previous trials" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next trials" }));
    expect(readTrials).toHaveBeenLastCalledWith(8, 8);
    expect(screen.getByText("9–16 of 365 trials")).toBeInTheDocument();
    await waitFor(() => expect(firstCells("Weather trials")).toEqual(["9", "10", "11", "12", "13", "14", "15", "16"]));
    expect(screen.getByRole("button", { name: "Previous trials" })).toBeEnabled();
    type("Records in each day", "5");
    expect(screen.getByRole("alert")).toHaveTextContent("Records in each day must divide 24 evenly.");
    type("Random seed", "256");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a random seed from 0 to 255.");
    expect(save).not.toHaveBeenCalled();
    showTrials();
    expect(readTrials).toHaveBeenLastCalledWith(0, 8);
    expect(screen.getByText("1–8 of 365 trials")).toBeInTheDocument();
  });

  it("shows the seasonal mixing heights and the mixing height rule only for a seasonal weather file", async () => {
    const { save, state } = setup({ weather: yearWeather(SEASONAL_YEAR, { ...FIRST_RECORD, mixingHeight: "seasonal_day_only" }) });
    expect(choice("Mixing height")).toHaveValue("seasonal_day_only");
    expect(optionTexts("Mixing height")).toEqual(["Seasonal afternoon value", "Seasonal morning and afternoon values"]);
    expect(cells("Seasonal mixing heights")).toEqual([["Season", "Morning (m)", "Afternoon (m)"], ["Winter", "590", "1120"], ["Spring", "530", "1800"], ["Summer", "430", "1830"], ["Autumn", "500", "1010"]]);
    expect(screen.queryByRole("spinbutton", { name: "Latitude (°)" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    fireEvent.change(choice("Mixing height"), { target: { value: "seasonal_day_night" } });
    await waitFor(() => expect(state.weather?.model?.mixingHeight).toBe("seasonal_day_night"));
    expect(save).toHaveBeenLastCalledWith({}, { mode: "fixed_start", mixingHeight: "seasonal_day_night", fixedStart: { day: 1, period: 1 } });
    expect(field("Latitude (°)")).toHaveValue(null);
    await waitFor(() => expect(screen.queryByRole("table", { name: "Weather trials" })).not.toBeInTheDocument());
    showTrials();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter the latitude.");
    type("Latitude (°)", "95");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a latitude from -90 to 90.");
    expect(save).toHaveBeenCalledTimes(1);
    type("Latitude (°)", "35.2989");
    await waitFor(() => expect(state.weather?.settings.latitude).toBe(35.2989));
    expect(save).toHaveBeenLastCalledWith({ latitude: 35.2989 }, { mode: "fixed_start", mixingHeight: "seasonal_day_night", fixedStart: { day: 1, period: 1 } });
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.queryByRole("table", { name: "Weather trials" })).not.toBeInTheDocument();
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    expect(screen.getAllByRole("table")).toHaveLength(2);
  });

  it("shows the refusal of the server, takes back the saved value and keeps the trials", async () => {
    const { save } = setup();
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    save.mockRejectedValueOnce(new Error("Weather inputs changed. Reload before saving"));
    type("Period", "5");
    expect(await screen.findByRole("alert")).toHaveTextContent("Weather inputs changed. Reload before saving");
    await waitFor(() => expect(field("Period")).toHaveValue(1));
    expect(screen.getByRole("table", { name: "Weather trials" })).toBeInTheDocument();
  });

  it("keeps the weather file and the trials when the import is refused", async () => {
    const { importFile } = setup();
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    importFile.mockRejectedValueOnce(new Error("The weather file holds no mixing heights."));
    fireEvent.change(screen.getByLabelText("Import weather file"), { target: { files: [new File(["weather"], "weather-no-heights.MET")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("The weather file holds no mixing heights.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Replace file" })).toBeEnabled());
    expect(fileRow()).toEqual(["Weather file", "MacMetGen-Noah-published-day.MET", "1 day · 24 records"]);
    expect(screen.getByRole("table", { name: "Weather trials" })).toBeInTheDocument();
  });

  it("lets a viewer read the values, show the trials and open the weather file and nothing else", async () => {
    const { viewFile, state } = setup({ editable: false });
    showTrials();
    await screen.findByRole("table", { name: "Weather trials" });
    expect(choice("Trial selection")).toBeDisabled();
    expect(field("Day")).toBeDisabled();
    expect(field("Period")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Replace file" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Import weather file")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View file" }));
    await waitFor(() => expect(viewFile).toHaveBeenCalledWith(state.weather?.weatherFile?.documentId));
  });

  it("shows constant weather with empty fields for a stored selection that no longer exists", () => {
    const stored: RcWeatherInputs = JSON.parse('{"revision":2,"settings":{"year":2024,"windSectors":16},"model":{"mode":"uniform_bin","sampling":{"randomSeed":17,"samplesPerBin":3}},"trialSet":{"trialCount":12}}');
    setup({ weather: stored });
    expect(choice("Trial selection")).toHaveValue("constant");
    expect(field("Wind speed (m/s)")).toHaveValue(null);
    expect(choice("Stability class")).toHaveValue("");
    expect(field("Mixing height (m)")).toHaveValue(null);
    expect(screen.queryByText("Weather file")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
