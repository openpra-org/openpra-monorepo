import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { RcCaseOutputFile, RcCaseRecords } from "interfaces-mef-types/rc/case-records";
import { caseSnapshotMetrics, currentRcCase } from "interfaces-shared-types/rc-workbooks/case-records";
import { WorkbookViewMemory } from "../../workbooks/workbookViewMemory";
import { RcQuantificationPanel } from "../rcQuantification";
import { RcWorkbookProvider, useRcWorkbook, type RcCaseActions, type RcConsequenceRunActions, type RcWorkbookData } from "../rcWorkbookContext";

const SNAPSHOT_ID = "00000000-0000-4000-8000-000000000002";
const file = { documentId: "00000000-0000-4000-8000-000000000001", filename: "run.out", sha256: "a".repeat(64), size: 10, uploadedAt: "2026-09-24T00:00:00.000Z" };
const values = {
  groups: [{ id: 1, name: "Xe" }, { id: 2, name: "Cs" }],
  inventory: [{ name: "Xe-133", activityBq: 1e18, group: 1 }, { name: "Cs-137", activityBq: 1e17, group: 2 }],
  releases: [{ id: 1, startSeconds: 0, durationSeconds: 3600, heightMetres: 10, fractions: [0.5, 0.1] }],
};
const metrics = [
  { id: "RCM-01", name: "30-day dose at the EAB", quantity: "INDIVIDUAL_DOSE", receptor: { kind: "EAB_MAXIMUM" }, window: { seconds: 2592000, start: "RELEASE_ONSET" }, protectiveActionsCredited: false, statistics: { mean: true, percentiles: [5, 95], exceedanceThresholds: [0.001] }, criterion: "", basis: "" },
  { id: "RCM-02", name: "96-hour dose by distance", quantity: "INDIVIDUAL_DOSE", receptor: { kind: "DISTANCE_PROFILE" }, window: { seconds: 345600, start: "RELEASE_ONSET" }, protectiveActionsCredited: false, statistics: { mean: true, percentiles: [], exceedanceThresholds: [] }, criterion: "", basis: "" },
];
const COMPLETE = {
  releaseCategoryToConsequence: { releaseCategoryInputs: [{ releaseCategory: "RC-1", sourceTerm: { revision: 1, values }, releaseCharacteristics: {} }] },
  protectiveActionParameters: { siteAndReceptors: { revision: 1, settings: { boundaryDistanceMetres: 425, receptorHeightMetres: 1.5 }, distancesMetres: [2000] } },
  meteorologicalData: { weatherInputs: { revision: 1, settings: {}, model: { mode: "constant", constant: { windSpeedMetresPerSecond: 3, stabilityClass: "D", mixingHeightMetres: 1000 } } } },
  atmosphericTransportAndDispersion: { transportInputs: { revision: 1, categories: [{ categoryId: "RC-1", settings: { decayMode: "parent", groupVelocities: [{ groupId: 2, name: "Cs", velocity: 0.003 }] } }] } },
};
const INCOMPLETE = {
  releaseCategoryToConsequence: { releaseCategoryInputs: [{ releaseCategory: "RC-1", releaseCharacteristics: {} }, { releaseCategory: "RC-2", sourceTerm: { revision: 1, values }, releaseCharacteristics: {} }] },
  protectiveActionParameters: {},
  meteorologicalData: {},
  atmosphericTransportAndDispersion: {},
};

const storedValues = (patch: object = {}) => ({
  id: "00000000-0000-4000-8000-000000000009",
  snapshotId: SNAPSHOT_ID,
  categoryId: "RC-1",
  metricId: "RCM-01",
  unit: "Sv",
  version: "code 1.0",
  reference: "Run 7",
  confirmed: true,
  statistics: { mean: 0.01, percentiles: [{ percentile: 5, value: 0.003 }, { percentile: 95, value: 0.03 }], exceedances: [{ threshold: 0.001, probability: 0.9 }] },
  file,
  recordedBy: "analyst",
  valueSource: "transcribed",
  ...patch,
});

function workbook(parts: object, results: object[] = []): RcWorkbookData {
  const data: RcWorkbookData = JSON.parse(JSON.stringify({ rc: { scope: { metrics }, consequenceQuantification: { eventSequenceConsequences: [] }, ...parts }, cc: {}, nms: [] }));
  const copy = { id: SNAPSHOT_ID, label: "Case 01", categoryId: "RC-1", file, inputHash: "b".repeat(64), createdBy: "analyst", metrics: caseSnapshotMetrics(currentRcCase(data.rc, "RC-1")) };
  const records: RcCaseRecords = JSON.parse(JSON.stringify({ revision: 1, snapshots: [copy], results }));
  data.rc.consequenceQuantification.caseRecords = records;
  return data;
}

const noRuns = (): RcConsequenceRunActions => ({
  list: jest.fn(async () => []),
  start: jest.fn(),
  read: jest.fn(),
  readTrials: jest.fn(),
  readFile: jest.fn(),
  remove: jest.fn(async () => undefined),
  record: jest.fn(async () => undefined),
});

const caseActions = () => ({
  removeResult: jest.fn<Promise<void>, [string]>(async () => undefined),
  readOutput: jest.fn<Promise<RcCaseOutputFile>, [string]>(async () => ({ filename: "run.out", text: "TEST FIXTURE ONLY\n" })),
});

function DraftControls() {
  const { setSourceTermDraft } = useRcWorkbook();
  return (
    <>
      <button type="button" onClick={() => setSourceTermDraft("RC-1", { baseRevision: 1, values })}>Set input draft</button>
      <button type="button" onClick={() => setSourceTermDraft("RC-1", undefined)}>Clear input draft</button>
    </>
  );
}

interface SetupOptions {
  editable?: boolean;
  cases?: RcCaseActions;
  runs?: RcConsequenceRunActions;
}

function setup(data: RcWorkbookData, options: SetupOptions = {}) {
  const open = jest.fn();
  render(
    <WorkbookViewMemory scope={null}>
      <RcWorkbookProvider data={data} editable={options.editable ?? true} mutateRc={jest.fn()} caseRecords={options.cases} consequenceRuns={options.runs}>
        <DraftControls />
        <RcQuantificationPanel onOpenStep={open} />
      </RcWorkbookProvider>
    </WorkbookViewMemory>,
  );
  return { open };
}

const missingRows = (): string[][] =>
  Array.from(screen.getByRole("heading", { name: "Missing inputs" }).parentElement?.querySelectorAll("button") ?? []).map((button) => [button.textContent ?? "", button.nextElementSibling?.textContent ?? ""]);

const cells = (table: HTMLElement): (string | null)[][] =>
  within(table).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));

const valuesIn = (label: string): string[][] =>
  Array.from(screen.getByLabelText(label).querySelectorAll("dt")).map((term) => [term.textContent ?? "", term.nextElementSibling?.textContent ?? ""]);

describe("Step 05 missing inputs", () => {
  it("lists the inputs that the picked case needs and opens their steps", async () => {
    const { open } = setup(workbook(INCOMPLETE), { runs: noRuns() });
    expect(await screen.findByRole("heading", { name: "Missing inputs" })).toBeInTheDocument();
    expect(missingRows()).toEqual([
      ["01. Scope", "Source term"],
      ["02. Receptors", "EAB distance, receptor height"],
      ["03. Meteorology", "Wind speed, stability class, mixing height"],
    ]);
    expect(screen.getByRole("button", { name: "Run OpenRC" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "01. Scope" }));
    fireEvent.change(screen.getByLabelText("Release category"), { target: { value: "RC-2" } });
    fireEvent.change(screen.getByLabelText("Consequence metric"), { target: { value: "RCM-02" } });
    expect(missingRows()).toEqual([
      ["02. Receptors", "Receptor distance, receptor height"],
      ["03. Meteorology", "Wind speed, stability class, mixing height"],
      ["04. Atmospheric Dispersion", "Deposition velocity of Cs"],
    ]);
    for (const name of ["02. Receptors", "03. Meteorology", "04. Atmospheric Dispersion"]) fireEvent.click(screen.getByRole("button", { name }));
    expect(open.mock.calls).toEqual([["scope"], ["protective"], ["weather"], ["dispersion"]]);
  });

  it("asks for the save of source term edits before a run", async () => {
    setup(workbook(COMPLETE), { runs: noRuns() });
    const run = await screen.findByRole("button", { name: "Run OpenRC" });
    expect(run).toBeEnabled();
    expect(screen.queryByRole("heading", { name: "Missing inputs" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Set input draft" }));
    expect(missingRows()).toEqual([["01. Scope", "Unsaved source term edits"]]);
    expect(run).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Clear input draft" }));
    expect(screen.queryByRole("heading", { name: "Missing inputs" })).not.toBeInTheDocument();
    expect(run).toBeEnabled();
  });
});

describe("Step 05 values of record without a run", () => {
  it("shows their statistics, downloads their output and asks before it removes them", async () => {
    const cases = caseActions(), stored = storedValues();
    setup(workbook(COMPLETE, [stored]), { cases, runs: noRuns() });
    expect(cells(await screen.findByRole("table", { name: "Runs" }))).toEqual([["No run", "RC-1", "30-day dose at the EAB", "—", "Values of record", ""]]);
    expect(screen.getByRole("heading", { name: "RC-1" })).toBeInTheDocument();
    expect(valuesIn("30-day dose at the EAB")).toEqual([
      ["Mean", "0.01 Sv"],
      ["5th percentile", "0.003 Sv"],
      ["95th percentile", "0.03 Sv"],
      ["Chance of exceeding 0.001 Sv (100 mrem)", "90%"],
    ]);
    expect(screen.getByRole("button", { name: "Values of record" })).toBeDisabled();

    const names: string[] = [], blobs: Blob[] = [];
    Object.assign(URL, { createObjectURL: jest.fn((blob: Blob) => { blobs.push(blob); return "blob:result-output"; }), revokeObjectURL: jest.fn() });
    const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    fireEvent.click(screen.getByRole("button", { name: "Download output" }));
    await waitFor(() => expect(names).toEqual(["run.out"]));
    expect(cases.readOutput).toHaveBeenCalledWith(stored.id);
    expect(blobs.map((blob) => [blob.type, blob.size])).toEqual([["text/plain;charset=utf-8", 18]]);
    click.mockRestore();

    fireEvent.click(screen.getByRole("button", { name: "Remove the values of RC-1" }));
    expect(screen.getByText("Remove the values of record?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(cases.removeResult).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove the values of RC-1" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(cases.removeResult).toHaveBeenCalledWith(stored.id));
  });

  it("keeps the dose by distance of a run that is gone", async () => {
    const profile = Array.from({ length: 12 }, (_distance, index) => ({ distanceMetres: 1000 * (index + 1), statistics: { mean: 12 - index, percentiles: [], exceedances: [] } }));
    const calculation = { engine: "OPENRC", engineVersion: "sha256:0123456789abcdef", runId: "10000000-0000-4000-8000-000000000001", runLabel: "Run 01", distanceMetres: 1000, heightMetres: 1.5, trialCount: 365 };
    const stored = storedValues({ metricId: "RCM-02", version: "OpenRC 0123456789ab", reference: "Run 01", statistics: profile[0].statistics, valueSource: "calculated", calculation, profile });
    setup(workbook(COMPLETE, [stored]), { cases: caseActions(), runs: noRuns() });
    expect(cells(await screen.findByRole("table", { name: "Runs" }))).toEqual([["Run 01", "RC-1", "96-hour dose by distance", "365", "Values of record", ""]]);
    expect(valuesIn("Dose at 1000 m")).toEqual([["Mean", "12 Sv"]]);
    const distances = screen.getByRole("table", { name: "Dose by distance" });
    expect(within(distances).getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["Distance", "Mean (Sv)"]);
    expect(cells(distances)).toHaveLength(10);
    expect(screen.getByText("Distances 1 to 10 of 12")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation", { name: "Distances pagination" })).getByRole("button", { name: "Next" }));
    expect(cells(screen.getByRole("table", { name: "Dose by distance" }))).toEqual([["11000 m", "2"], ["12000 m", "1"]]);
  });

  it("shows the stored values without a control when the page has no run service", () => {
    setup(workbook(COMPLETE, [storedValues()]));
    expect(cells(screen.getByRole("table", { name: "Runs" }))).toEqual([["No run", "RC-1", "30-day dose at the EAB", "—", "Values of record"]]);
    for (const name of ["Run OpenRC", "Remove the values of RC-1", "Values of record", "Download output"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });

  it("shows a reader no empty card", async () => {
    const runs = noRuns();
    setup(workbook(COMPLETE), { editable: false, runs });
    await waitFor(() => expect(runs.list).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "OpenRC runs" })).not.toBeInTheDocument();
  });
});
