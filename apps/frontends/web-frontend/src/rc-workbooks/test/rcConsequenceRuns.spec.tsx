import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { RcCaseRecords } from "interfaces-mef-types/rc/case-records";
import type {
  RcConsequenceRun,
  RcConsequenceRunDetails,
  RcConsequenceRunDistance,
  RcConsequenceRunFile,
  RcConsequenceRunFileKind,
  RcConsequenceRunRequest,
  RcConsequenceRunTrialPage,
  RcConsequenceRunTrialRow,
} from "interfaces-mef-types/rc/consequence-runs";
import { caseSnapshotMetrics, currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { WorkbookViewMemory } from "../../workbooks/workbookViewMemory";
import { RcQuantificationPanel } from "../rcQuantification";
import { RcWorkbookProvider, type RcConsequenceRunActions, type RcWorkbookData } from "../rcWorkbookContext";

const SNAPSHOT_ID = "00000000-0000-4000-8000-000000000002";
const OTHER_SNAPSHOT_ID = "00000000-0000-4000-8000-000000000003";
const RUN_A = "10000000-0000-4000-8000-000000000001";
const RUN_B = "10000000-0000-4000-8000-000000000002";
const RUN_C = "10000000-0000-4000-8000-000000000003";
const ENGINE = `sha256:${"0123456789abcdef".repeat(4)}`;
const TRIAL_HEADS = ["Trial", "Stability", "Wind (m/s)", "Mixing height (m)", "Dose (Sv)", "χ/Q (s/m³)"];

const file = { documentId: "00000000-0000-4000-8000-000000000001", filename: "Case-01-inputs.json", sha256: "a".repeat(64), size: 10, uploadedAt: "2026-11-12T00:00:00.000Z" };
const sourceTerm = {
  revision: 1,
  values: {
    groups: [{ id: 1, name: "Xe" }, { id: 2, name: "Cs" }],
    inventory: [{ name: "Xe-133", activityBq: 1e18, group: 1 }, { name: "Cs-137", activityBq: 1e17, group: 2 }],
    releases: [{ id: 1, startSeconds: 0, durationSeconds: 3600, heightMetres: 10, fractions: [0.5, 0.1] }],
  },
};
const metrics = [
  { id: "RCM-01", name: "30-day dose at the EAB", quantity: "INDIVIDUAL_DOSE", receptor: { kind: "EAB_MAXIMUM" }, window: { seconds: 2592000, start: "RELEASE_ONSET" }, protectiveActionsCredited: false, statistics: { mean: true, percentiles: [5, 50, 95], exceedanceThresholds: [0.001] }, criterion: "", basis: "" },
  { id: "RCM-02", name: "96-hour dose by distance", quantity: "INDIVIDUAL_DOSE", receptor: { kind: "DISTANCE_PROFILE" }, window: { seconds: 345600, start: "RELEASE_ONSET" }, protectiveActionsCredited: false, statistics: { mean: true, percentiles: [50, 95], exceedanceThresholds: [0.01] }, criterion: "", basis: "" },
];

function runOf(patch: Partial<RcConsequenceRun> = {}): RcConsequenceRun {
  return {
    id: RUN_A,
    label: "Run 01",
    categoryId: "RC-1",
    snapshotId: SNAPSHOT_ID,
    metricId: "RCM-01",
    metricName: "30-day dose at the EAB",
    unit: "Sv",
    receptorKind: "EAB_MAXIMUM",
    windowSeconds: 2592000,
    statistics: { mean: true, percentiles: [5, 50, 95], exceedanceThresholds: [0.001] },
    distancesMetres: [425],
    heightMetres: 1.5,
    trialCount: 24,
    notes: [{ code: "NUCLIDES_WITHOUT_CHEMICAL_GROUP", message: "OpenRC has no chemical group for H-3 and leaves it out of the dose" }],
    status: "SUCCEEDED",
    requestedBy: "analyst",
    requestedAt: "2026-11-12T12:00:00.000Z",
    startedAt: "2026-11-12T12:00:01.000Z",
    completedAt: "2026-11-12T12:00:05.000Z",
    engineVersion: ENGINE,
    failure: null,
    progress: null,
    ...patch,
  };
}

const waiting = (patch: Partial<RcConsequenceRun> = {}): RcConsequenceRun =>
  runOf({ id: RUN_C, label: "Run 03", status: "QUEUED", startedAt: null, completedAt: null, engineVersion: null, progress: { completed: 0, total: 2, queuedJobs: null, workers: null }, ...patch });

const running = (patch: Partial<RcConsequenceRun> = {}): RcConsequenceRun =>
  runOf({ id: RUN_B, label: "Run 02", status: "RUNNING", completedAt: null, engineVersion: null, progress: { completed: 1, total: 3, queuedJobs: 0, workers: 2 }, ...patch });

const failed = (patch: Partial<RcConsequenceRun> = {}): RcConsequenceRun =>
  runOf({ status: "FAILED", engineVersion: null, failure: { kind: "SOLVER_ERROR", code: "OPENRC_INVALID_VALUE", message: "[meteorology] wind_speed_m_s must be > 0" }, ...patch });

const byDistance = (patch: Partial<RcConsequenceRun> = {}): RcConsequenceRun =>
  runOf({
    metricId: "RCM-02",
    metricName: "96-hour dose by distance",
    receptorKind: "DISTANCE_PROFILE",
    windowSeconds: 345600,
    statistics: { mean: true, percentiles: [50, 95], exceedanceThresholds: [0.01] },
    distancesMetres: [2000, 8046.7],
    ...patch,
  });

const boundaryDistance: RcConsequenceRunDistance = {
  distanceMetres: 425,
  statistics: {
    mean: 0.0123,
    percentiles: [{ percentile: 5, value: 0.002 }, { percentile: 50, value: 0.01 }, { percentile: 95, value: 0.03 }],
    exceedances: [{ threshold: 0.001, probability: 1 }],
  },
  maximumSv: 0.035,
};

const pointAt = (distanceMetres: number, dose: number, patch: Partial<RcConsequenceRunDistance> = {}): RcConsequenceRunDistance => ({
  distanceMetres,
  statistics: { mean: dose, percentiles: [{ percentile: 50, value: dose }, { percentile: 95, value: dose }], exceedances: [{ threshold: 0.01, probability: dose > 0.01 ? 1 : 0 }] },
  maximumSv: dose,
  ...patch,
});

const profileDistances: RcConsequenceRunDistance[] = [
  { distanceMetres: 2000, statistics: { mean: 0.5, percentiles: [{ percentile: 50, value: 0.4 }, { percentile: 95, value: 0.9 }], exceedances: [{ threshold: 0.01, probability: 1 }] }, maximumSv: 1 },
  { distanceMetres: 8046.7, statistics: { mean: 0.02, percentiles: [{ percentile: 50, value: 0.015 }, { percentile: 95, value: 0.04 }], exceedances: [{ threshold: 0.01, probability: 0.75 }] }, maximumSv: 0.05 },
];

const trialRow = (index: number): RcConsequenceRunTrialRow => ({
  trialId: String(index + 1),
  stabilityClass: "D",
  windSpeedMetresPerSecond: 3,
  mixingHeightMetres: 1000,
  doseSv: (24 - index) / 1000,
  dispersionSecondsPerCubicMetre: 0.00002,
});

const trialPageOf = (distanceMetres: number, total: number, offset: number): RcConsequenceRunTrialPage => ({
  distanceMetres,
  total,
  offset,
  size: 10,
  rows: Array.from({ length: Math.min(10, total - offset) }, (_row, index) => trialRow(offset + index)),
});

function workbook(results: object[] = [], change: (data: RcWorkbookData) => void = () => undefined): RcWorkbookData {
  const data: RcWorkbookData = JSON.parse(
    JSON.stringify({
      rc: {
        scope: { metrics },
        releaseCategoryToConsequence: { releaseCategoryInputs: ["RC-1", "RC-2"].map((releaseCategory) => ({ releaseCategory, sourceTerm, releaseCharacteristics: {} })) },
        protectiveActionParameters: { siteAndReceptors: { revision: 1, settings: { boundaryDistanceMetres: 425, receptorHeightMetres: 1.5 }, distancesMetres: [2000, 8046.7] } },
        meteorologicalData: { weatherInputs: { revision: 1, settings: {}, model: { mode: "constant", constant: { windSpeedMetresPerSecond: 3, stabilityClass: "D", mixingHeightMetres: 1000 } } } },
        atmosphericTransportAndDispersion: {
          transportInputs: { revision: 1, categories: ["RC-1", "RC-2"].map((categoryId) => ({ categoryId, settings: { decayMode: "parent", groupVelocities: [{ groupId: 2, name: "Cs", velocity: 0.003 }] } })) },
        },
        consequenceQuantification: { eventSequenceConsequences: [] },
      },
      cc: {},
      nms: [],
    }),
  );
  const copyOf = (id: string, label: string, categoryId: string) => ({ id, label, categoryId, file, inputHash: "b".repeat(64), createdBy: "analyst", metrics: caseSnapshotMetrics(currentRcCase(data.rc, categoryId)) });
  const records: RcCaseRecords = JSON.parse(JSON.stringify({ revision: 1, snapshots: [copyOf(SNAPSHOT_ID, "Case 01", "RC-1"), copyOf(OTHER_SNAPSHOT_ID, "Case 02", "RC-2")], results }));
  data.rc.consequenceQuantification.caseRecords = records;
  change(data);
  return data;
}

const valuesOfRecord = (metricId: string, distanceMetres: number) => ({
  id: "00000000-0000-4000-8000-000000000009",
  snapshotId: SNAPSHOT_ID,
  categoryId: "RC-1",
  metricId,
  unit: "Sv",
  version: "OpenRC 0123456789ab",
  reference: "Run 01",
  confirmed: true,
  statistics: boundaryDistance.statistics,
  file,
  recordedBy: "analyst",
  valueSource: "calculated",
  calculation: { engine: "OPENRC", engineVersion: ENGINE, runId: RUN_A, runLabel: "Run 01", distanceMetres, heightMetres: 1.5, trialCount: 24 },
});

function actionsOf(runs: RcConsequenceRun[], distances: RcConsequenceRunDistance[] = [boundaryDistance]): jest.Mocked<RcConsequenceRunActions> {
  return {
    list: jest.fn<Promise<RcConsequenceRun[]>, []>(async () => [...runs]),
    start: jest.fn<Promise<RcConsequenceRun>, [RcConsequenceRunRequest]>(async ({ categoryId, metricId }) => {
      const started = waiting({ categoryId, metricId, snapshotId: categoryId === "RC-1" ? SNAPSHOT_ID : OTHER_SNAPSHOT_ID });
      runs.unshift(started);
      return started;
    }),
    read: jest.fn<Promise<RcConsequenceRunDetails>, [string]>(async (runId) => ({ run: runs.find((run) => run.id === runId) ?? runOf(), result: { distances, nuclidesNotInDose: ["H-3"] } })),
    readTrials: jest.fn<Promise<RcConsequenceRunTrialPage>, [string, number, number]>(async (_runId, distanceIndex, offset) => trialPageOf(distances[distanceIndex].distanceMetres, 24, offset)),
    readFile: jest.fn<Promise<RcConsequenceRunFile>, [string, RcConsequenceRunFileKind]>(async (_runId, kind) => ({
      filename: `OpenRC Run 01 ${kind}.txt`,
      text: `${kind} line 1\n${kind} line 2\n`,
    })),
    remove: jest.fn<Promise<void>, [string]>(async (runId) => {
      const index = runs.findIndex((run) => run.id === runId);
      if (index >= 0) runs.splice(index, 1);
    }),
    record: jest.fn<Promise<void>, [string, number]>(async () => undefined),
  };
}

interface ShowOptions {
  data?: RcWorkbookData;
  editable?: boolean;
}

function mount(actions: RcConsequenceRunActions, options: ShowOptions = {}) {
  return render(
    <WorkbookViewMemory scope={null}>
      <RcWorkbookProvider data={options.data ?? workbook()} editable={options.editable ?? true} mutateRc={jest.fn()} consequenceRuns={actions}>
        <RcQuantificationPanel onOpenStep={jest.fn()} />
      </RcWorkbookProvider>
    </WorkbookViewMemory>,
  );
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
  });
}

async function show(actions: RcConsequenceRunActions, options: ShowOptions = {}) {
  const view = mount(actions, options);
  await settle();
  return view;
}

const cells = (table: HTMLElement): string[][] =>
  within(table)
    .getAllByRole("row")
    .map((row) => within(row).queryAllByRole("cell").map((cell) => cell.textContent ?? ""))
    .filter((row) => row.length > 0);

const heads = (table: HTMLElement): (string | null)[] => within(table).getAllByRole("columnheader").map((header) => header.textContent);

const runRows = (): string[][] => cells(screen.getByRole("table", { name: "Runs" }));

const valuesIn = (label: string): string[][] =>
  Array.from(screen.getByLabelText(label).querySelectorAll("dt")).map((term) => [term.textContent ?? "", term.nextElementSibling?.textContent ?? ""]);

const optionsOf = (label: string): (string | null)[] => within(screen.getByLabelText(label)).getAllByRole("option").map((option) => option.textContent);

const next = (label: string): HTMLElement => within(screen.getByRole("navigation", { name: `${label} pagination` })).getByRole("button", { name: "Next" });

function savedFiles(): { names: string[]; blobs: Blob[]; restore: () => void } {
  const names: string[] = [];
  const blobs: Blob[] = [];
  const createObjectURL = jest.fn((blob: Blob) => {
    blobs.push(blob);
    return "blob:run-file";
  });
  Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { names, blobs, restore: () => click.mockRestore() };
}

describe("OpenRC runs in Step 05", () => {
  afterEach(settle);

  it("starts a run of the picked release category and metric and lists it", async () => {
    const actions = actionsOf([]);
    await show(actions);
    expect(optionsOf("Release category")).toEqual(["RC-1", "RC-2"]);
    expect(optionsOf("Consequence metric")).toEqual(["30-day dose at the EAB", "96-hour dose by distance"]);
    expect(screen.queryByText("Missing inputs")).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Runs" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Release category"), { target: { value: "RC-2" } });
    fireEvent.change(screen.getByLabelText("Consequence metric"), { target: { value: "RCM-02" } });
    fireEvent.click(screen.getByRole("button", { name: "Run OpenRC" }));
    await waitFor(() => expect(actions.start).toHaveBeenCalledWith({ categoryId: "RC-2", metricId: "RCM-02" }));
    const list = await screen.findByRole("table", { name: "Runs" });
    expect(heads(list)).toEqual(["Run", "Release category", "Metric", "Trials", "Status", ""]);
    expect(cells(list)).toEqual([["Run 03", "RC-2", "96-hour dose by distance", "24", "Queued", ""]]);
    expect(screen.queryByRole("heading", { name: "Run 03" })).not.toBeInTheDocument();
    expect(actions.read).not.toHaveBeenCalled();
  });

  it("shows the statistics of the metric, pages the weather trials and gives the values of record", async () => {
    const actions = actionsOf([runOf(), runOf({ id: RUN_B, label: "Run 02", categoryId: "RC-2", snapshotId: OTHER_SNAPSHOT_ID })]);
    await show(actions);
    await screen.findByRole("table", { name: "Runs" });
    expect(runRows()).toEqual([
      ["Run 01", "RC-1", "30-day dose at the EAB", "24", "Finished", ""],
      ["Run 02", "RC-2", "30-day dose at the EAB", "24", "Finished", ""],
    ]);
    expect(screen.getByRole("heading", { name: "Run 01" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Dose at 425 m")).toBeInTheDocument();
    expect(actions.read).toHaveBeenCalledWith(RUN_A);
    expect(valuesIn("Dose at 425 m")).toEqual([
      ["Mean", "0.0123 Sv"],
      ["5th percentile", "0.002 Sv"],
      ["50th percentile", "0.01 Sv"],
      ["95th percentile", "0.03 Sv"],
      ["Chance of exceeding 0.001 Sv (100 mrem)", "100%"],
      ["Nuclides not in the dose", "H-3"],
    ]);
    for (const name of ["Dose by distance", "Dose by nuclide"]) expect(screen.queryByRole("table", { name })).not.toBeInTheDocument();

    const trials = await screen.findByRole("table", { name: "Dose by weather trial" });
    expect(actions.readTrials).toHaveBeenCalledWith(RUN_A, 0, 0);
    expect(heads(trials)).toEqual(TRIAL_HEADS);
    expect(cells(trials)).toHaveLength(10);
    expect(cells(trials)[0]).toEqual(["1", "D", "3", "1000", "0.024", "2e-5"]);
    expect(screen.getByText("Weather trials 1 to 10 of 24")).toBeInTheDocument();
    fireEvent.click(next("Weather trials"));
    await waitFor(() => expect(actions.readTrials).toHaveBeenLastCalledWith(RUN_A, 0, 10));
    await screen.findByText("Weather trials 11 to 20 of 24");
    fireEvent.click(next("Weather trials"));
    await screen.findByText("Weather trials 21 to 24 of 24");
    expect(actions.readTrials).toHaveBeenLastCalledWith(RUN_A, 0, 20);
    expect(next("Weather trials")).toBeDisabled();
    expect(cells(screen.getByRole("table", { name: "Dose by weather trial" }))).toHaveLength(4);

    fireEvent.click(screen.getByRole("button", { name: "Use as values of record" }));
    await waitFor(() => expect(actions.record).toHaveBeenCalledWith(RUN_A, 0));
  });

  it("shows a newly started run in place of the run that was picked before", async () => {
    const actions = actionsOf([runOf({ id: RUN_B, label: "Run 02" }), runOf()]);
    await show(actions);
    fireEvent.click(await screen.findByRole("button", { name: "Run 01" }));
    expect(await screen.findByRole("heading", { name: "Run 01" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run OpenRC" }));
    expect(await screen.findByRole("button", { name: "Run 03" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Run 01" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("heading", { name: "Run 01" })).not.toBeInTheDocument();
  });

  it("marks the run that gives the values of record and asks before it removes that run", async () => {
    const actions = actionsOf([runOf()]);
    await show(actions, { data: workbook([valuesOfRecord("RCM-01", 425)]) });
    await screen.findByRole("table", { name: "Runs" });
    expect(runRows()).toEqual([["Run 01", "RC-1", "30-day dose at the EAB", "24", "Values of record", ""]]);
    expect(screen.getByRole("button", { name: "Values of record" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Run 01" }));
    expect(screen.getByText("Remove the values of record?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.queryByText("Remove the values of record?")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Run 01" })).toHaveFocus();
    expect(actions.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Run 01" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(actions.remove).toHaveBeenCalledWith(RUN_A));
  });

  it("says when an input changed after the run", async () => {
    const changed = workbook([], (data) => {
      const site = data.rc.protectiveActionParameters.siteAndReceptors;
      if (site !== undefined) site.settings.boundaryDistanceMetres = 500;
    });
    await show(actionsOf([runOf(), byDistance({ id: RUN_B, label: "Run 02" })]), { data: changed });
    await screen.findByRole("table", { name: "Runs" });
    expect(runRows().map((row) => row[4])).toEqual(["Finished · inputs changed", "Finished"]);
  });

  it("shows one weather trial as one dose with its nuclides", async () => {
    const nuclideDoses = [{ nuclide: "I-131", doseSv: 0.015 }, { nuclide: "Cs-137", doseSv: 0.005 }];
    const single = runOf({ trialCount: 1 });
    const actions = actionsOf([single]);
    actions.read.mockResolvedValue({
      run: single,
      result: {
        distances: [pointAt(425, 0.02, { groundDepositionBqPerSquareMetre: 123456, dispersionSecondsPerCubicMetre: 0.00002, nuclideDoses })],
        nuclidesNotInDose: ["Co-58", "Nb-97m"],
      },
    });
    await show(actions);
    expect(await screen.findByLabelText("Dose at 425 m")).toBeInTheDocument();
    expect(valuesIn("Dose at 425 m")).toEqual([
      ["Dose", "0.02 Sv"],
      ["Ground deposition", "123500 Bq/m²"],
      ["χ/Q", "2e-5 s/m³"],
      ["Nuclides not in the dose", "Co-58, Nb-97m"],
    ]);
    const nuclides = screen.getByRole("table", { name: "Dose by nuclide" });
    expect(heads(nuclides)).toEqual(["Nuclide", "Dose (Sv)", "Share (%)"]);
    expect(cells(nuclides)).toEqual([
      ["I-131", "0.015", "75"],
      ["Cs-137", "0.005", "25"],
    ]);
    expect(actions.readTrials).not.toHaveBeenCalled();
    expect(screen.queryByRole("table", { name: "Dose by weather trial" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Nuclides pagination" })).not.toBeInTheDocument();
  });

  it("pages the nuclides ten at a time", async () => {
    const nuclideDoses = Array.from({ length: 12 }, (_nuclide, index) => ({ nuclide: `N-${String(index + 1)}`, doseSv: 12 - index }));
    const actions = actionsOf([runOf({ trialCount: 1 })], [pointAt(425, 78, { nuclideDoses })]);
    await show(actions);
    const table = await screen.findByRole("table", { name: "Dose by nuclide" });
    expect(cells(table).map((row) => row[0])).toEqual(nuclideDoses.slice(0, 10).map((entry) => entry.nuclide));
    expect(screen.getByText("Nuclides 1 to 10 of 12")).toBeInTheDocument();
    fireEvent.click(next("Nuclides"));
    expect(cells(screen.getByRole("table", { name: "Dose by nuclide" }))).toEqual([
      ["N-11", "2", "2.564"],
      ["N-12", "1", "1.282"],
    ]);
  });

  it("shows a dose by distance and gives the values of record at the picked distance", async () => {
    const actions = actionsOf([byDistance()], profileDistances);
    await show(actions);
    const table = await screen.findByRole("table", { name: "Dose by distance" });
    expect(heads(table)).toEqual(["Distance", "Mean (Sv)", "50th percentile (Sv)", "95th percentile (Sv)", "Chance of exceeding 0.01 Sv"]);
    expect(cells(table)).toEqual([
      ["2000 m", "0.5", "0.4", "0.9", "100%"],
      ["8046.7 m", "0.02", "0.015", "0.04", "75%"],
    ]);
    expect(within(table).getByRole("button", { name: "2000 m" })).toHaveAttribute("aria-pressed", "true");
    expect(valuesIn("Values of the run")).toEqual([["Nuclides not in the dose", "H-3"]]);
    expect(screen.getByRole("button", { name: "Use as values of record at 2000 m" })).toBeEnabled();
    expect(await screen.findByRole("table", { name: "Dose by weather trial at 2000 m" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Distances pagination" })).not.toBeInTheDocument();

    fireEvent.click(within(table).getByRole("button", { name: "8046.7 m" }));
    expect(within(table).getByRole("button", { name: "8046.7 m" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByRole("table", { name: "Dose by weather trial at 8046.7 m" })).toBeInTheDocument();
    expect(actions.readTrials).toHaveBeenLastCalledWith(RUN_A, 1, 0);
    fireEvent.click(screen.getByRole("button", { name: "Use as values of record at 8046.7 m" }));
    await waitFor(() => expect(actions.record).toHaveBeenCalledWith(RUN_A, 1));
  });

  it("opens the distance of the values of record and offers the other distances", async () => {
    await show(actionsOf([byDistance()], profileDistances), { data: workbook([valuesOfRecord("RCM-02", 8046.7)]) });
    const table = await screen.findByRole("table", { name: "Dose by distance" });
    expect(within(table).getByRole("button", { name: "8046.7 m" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Values of record" })).toBeDisabled();
    fireEvent.click(within(table).getByRole("button", { name: "2000 m" }));
    expect(screen.getByRole("button", { name: "Use as values of record at 2000 m" })).toBeEnabled();
  });

  it("pages the distances ten at a time", async () => {
    const distancesMetres = Array.from({ length: 12 }, (_distance, index) => 1000 * (index + 1));
    const distances = distancesMetres.map((distanceMetres, index) => ({ ...profileDistances[0], distanceMetres, statistics: { mean: 12 - index, percentiles: [{ percentile: 50, value: 11 - index }], exceedances: [] } }));
    await show(actionsOf([byDistance({ distancesMetres })], distances));
    const table = await screen.findByRole("table", { name: "Dose by distance" });
    const firstPage = distancesMetres.slice(0, 10).map((distance) => `${String(distance)} m`);
    expect(cells(table).map((row) => row[0])).toEqual(firstPage);
    expect(screen.getByText("Distances 1 to 10 of 12")).toBeInTheDocument();
    fireEvent.click(next("Distances"));
    expect(cells(screen.getByRole("table", { name: "Dose by distance" }))).toEqual([
      ["11000 m", "2", "1"],
      ["12000 m", "1", "0"],
    ]);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Distances pagination" })).getByRole("button", { name: "Previous" }));
    expect(cells(screen.getByRole("table", { name: "Dose by distance" })).map((row) => row[0])).toEqual(firstPage);
  });

  it("shows a dose by distance of one weather trial with the nuclides of the picked distance", async () => {
    const distances = [
      pointAt(2000, 0.5, { nuclideDoses: [{ nuclide: "I-131", doseSv: 0.5 }] }),
      pointAt(8046.7, 0.002, { groundDepositionBqPerSquareMetre: 4200, nuclideDoses: [{ nuclide: "Cs-137", doseSv: 0.002 }] }),
    ];
    const actions = actionsOf([byDistance({ trialCount: 1 })], distances);
    await show(actions);
    const table = await screen.findByRole("table", { name: "Dose by distance" });
    expect(heads(table)).toEqual(["Distance", "Dose (Sv)", "Ground deposition (Bq/m²)"]);
    expect(cells(table)).toEqual([
      ["2000 m", "0.5", "—"],
      ["8046.7 m", "0.002", "4200"],
    ]);
    expect(cells(screen.getByRole("table", { name: "Dose by nuclide at 2000 m" }))).toEqual([["I-131", "0.5", "100"]]);
    fireEvent.click(within(table).getByRole("button", { name: "8046.7 m" }));
    expect(cells(screen.getByRole("table", { name: "Dose by nuclide at 8046.7 m" }))).toEqual([["Cs-137", "0.002", "100"]]);
    expect(actions.readTrials).not.toHaveBeenCalled();
  });

  it("shows the progress of a running run and removes it with the minus sign", async () => {
    const actions = actionsOf([running(), runOf()]);
    await show(actions);
    await screen.findByRole("table", { name: "Runs" });
    expect(runRows().map((row) => [row[0], row[4]])).toEqual([["Run 02", "Running · 33%"], ["Run 01", "Finished"]]);
    expect(screen.queryByRole("heading", { name: "Run 02" })).not.toBeInTheDocument();
    expect(screen.queryByText((text) => text.toLowerCase().includes("worker"))).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Run 02" }));
    await waitFor(() => expect(actions.remove).toHaveBeenCalledWith(RUN_B));
    await waitFor(() => expect(runRows().map((row) => row[0])).toEqual(["Run 01"]));
  });

  it("shows why a run failed, downloads its engine input and removes it", async () => {
    const actions = actionsOf([failed()]);
    await show(actions);
    expect(await screen.findByRole("alert")).toHaveTextContent("[meteorology] wind_speed_m_s must be > 0");
    expect(runRows()[0][4]).toBe("Failed");
    expect(actions.read).not.toHaveBeenCalled();
    for (const name of ["Use as values of record", "Download engine output"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    const saved = savedFiles();
    fireEvent.click(screen.getByRole("button", { name: "Download engine input" }));
    await waitFor(() => expect(saved.names).toEqual(["OpenRC Run 01 input.txt"]));
    expect(actions.readFile).toHaveBeenCalledWith(RUN_A, "input");
    expect(saved.blobs.map((blob) => [blob.type, blob.size])).toEqual([["text/plain;charset=utf-8", 26]]);
    saved.restore();
    fireEvent.click(screen.getByRole("button", { name: "Remove Run 01" }));
    await waitFor(() => expect(actions.remove).toHaveBeenCalledWith(RUN_A));
    await waitFor(() => expect(screen.queryByRole("table", { name: "Runs" })).not.toBeInTheDocument());
  });

  it("pages the runs ten at a time and goes back to the last page with runs when the list gets shorter", async () => {
    const runs = Array.from({ length: 11 }, (_run, index) => failed({ id: `20000000-0000-4000-8000-0000000000${String(index + 10)}`, label: `Run ${String(11 - index).padStart(2, "0")}` }));
    const firstPage = runs.slice(0, 10).map((run) => run.label), oldest = runs[10].id;
    const actions = actionsOf(runs);
    await show(actions);
    await screen.findByRole("table", { name: "Runs" });
    expect(runRows().map((row) => row[0])).toEqual(firstPage);
    expect(screen.getByText("Runs 1 to 10 of 11")).toBeInTheDocument();
    fireEvent.click(next("Runs"));
    expect(runRows().map((row) => row[0])).toEqual(["Run 01"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Run 01" }));
    await waitFor(() => expect(actions.remove).toHaveBeenCalledWith(oldest));
    await waitFor(() => expect(runRows().map((row) => row[0])).toEqual(firstPage));
    expect(screen.queryByRole("navigation", { name: "Runs pagination" })).not.toBeInTheDocument();
  });

  it("downloads both engine files of a finished run and shows the message of a refused start", async () => {
    const actions = actionsOf([runOf()]);
    actions.start.mockRejectedValue(new Error("Enter the missing inputs: 02. Receptors (EAB distance)."));
    await show(actions);
    const saved = savedFiles();
    fireEvent.click(await screen.findByRole("button", { name: "Download engine output" }));
    await waitFor(() => expect(saved.names).toEqual(["OpenRC Run 01 output.txt"]));
    expect(actions.readFile).toHaveBeenCalledWith(RUN_A, "output");
    expect(saved.blobs.map((blob) => [blob.type, blob.size])).toEqual([["text/plain;charset=utf-8", 28]]);
    fireEvent.click(screen.getByRole("button", { name: "Download engine input" }));
    await waitFor(() => expect(saved.names).toEqual(["OpenRC Run 01 output.txt", "OpenRC Run 01 input.txt"]));
    saved.restore();
    fireEvent.click(screen.getByRole("button", { name: "Run OpenRC" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter the missing inputs: 02. Receptors (EAB distance).");
  });

  it("says why when a file cannot be downloaded or the values cannot be saved", async () => {
    const actions = actionsOf([runOf()]);
    actions.readFile.mockRejectedValue(new Error("OpenRC run not found"));
    actions.record.mockRejectedValue(new Error("This workbook no longer holds the inputs of this run. Run OpenRC again"));
    await show(actions);
    fireEvent.click(await screen.findByRole("button", { name: "Download engine input" }));
    expect(await screen.findByText("OpenRC run not found")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use as values of record" }));
    expect(await screen.findByText("This workbook no longer holds the inputs of this run. Run OpenRC again")).toBeInTheDocument();
  });

  it("lets a reader see the runs without the controls that change them", async () => {
    await show(actionsOf([running(), runOf()]), { editable: false });
    await screen.findByRole("table", { name: "Runs" });
    expect(runRows()[1]).toEqual(["Run 01", "RC-1", "30-day dose at the EAB", "24", "Finished"]);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run 01" }));
    expect(await screen.findByLabelText("Dose at 425 m")).toBeInTheDocument();
    for (const name of ["Run OpenRC", "Remove Run 01", "Remove Run 02", "Use as values of record"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    for (const name of ["Download engine input", "Download engine output"]) expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });

  it("asks for the runs again every two seconds while one is active and slows down when none is", async () => {
    jest.useFakeTimers();
    try {
      const runs = [running()];
      const actions = actionsOf(runs);
      mount(actions);
      await flush();
      await waitFor(() => expect(actions.list).toHaveBeenCalledTimes(1));
      await act(async () => { jest.advanceTimersByTime(1900); });
      await flush();
      expect(actions.list).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(200); });
      await flush();
      await waitFor(() => expect(actions.list).toHaveBeenCalledTimes(2));
      runs[0] = failed();
      await act(async () => { jest.advanceTimersByTime(2000); });
      await flush();
      await waitFor(() => expect(actions.list).toHaveBeenCalledTimes(3));
      await act(async () => { jest.advanceTimersByTime(14000); });
      await flush();
      expect(actions.list).toHaveBeenCalledTimes(3);
      await act(async () => { jest.advanceTimersByTime(1100); });
      await flush();
      await waitFor(() => expect(actions.list).toHaveBeenCalledTimes(4));
    } finally {
      jest.useRealTimers();
    }
  });
});
