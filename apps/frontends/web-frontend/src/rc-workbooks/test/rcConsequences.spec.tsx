import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { DistributionType } from "interfaces-mef-types/core/events";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { withRcFamilyConsequences } from "interfaces-shared-types/rc-workbooks/family-consequences";
import { WorkbookViewMemory } from "../../workbooks/workbookViewMemory";
import type { RcLinks } from "../rcLinks";
import { RcQuantificationPanel } from "../rcQuantification";
import { RcWorkbookProvider, type RcConsequenceRunActions, type RcWorkbookData } from "../rcWorkbookContext";

const file = { documentId: "00000000-0000-4000-8000-000000000001", filename: "run.out", sha256: "a".repeat(64), size: 10, uploadedAt: "2026-09-24T00:00:00.000Z" };
const SNAPSHOT_ID = "00000000-0000-4000-8000-000000000002";
const family = (entityId: string) => ({ referenceType: "EVENT_SEQUENCE_FAMILY", workbookId: "es-1", entityId });
const links: RcLinks = JSON.parse(JSON.stringify({
  options: { ES: [], MS: [] },
  es: { eventSequenceFamilies: [{ uuid: "ESF-EARLY", name: "Early release", memberSequenceIds: [] }, { uuid: "ESF-ATWS", name: "Failure to trip", memberSequenceIds: [] }] },
}));
const typed = {
  uuid: "RCQ-ESF-ATWS",
  eventSequenceFamily: "ESF-ATWS",
  eventSequenceFamilyReference: family("ESF-ATWS"),
  releaseCategoryReference: "RC-1",
  consequenceResults: [
    { metric: "Individual dose at boundary", meanValue: 0.02, unit: "Sv", uncertaintyDistribution: { type: DistributionType.LOGNORMAL, median: 0.01, errorFactor: 3 } },
    { metric: "Early fatality risk", meanValue: 0.0004 },
  ],
  origin: "OVERRIDE",
  overrideReason: "Separate run for the failure-to-trip family.",
};

function workbook(): RadiologicalConsequenceAnalysis {
  const rc: RadiologicalConsequenceAnalysis = JSON.parse(JSON.stringify({
    linkedWorkbooks: { ES: "es-1" },
    protectiveActionParameters: {}, meteorologicalData: {}, atmosphericTransportAndDispersion: {},
    scope: { metrics: [{ id: "RCM-01", name: "Individual dose at boundary", quantity: "INDIVIDUAL_DOSE", receptor: { kind: "EAB_MAXIMUM" }, window: { seconds: 2592000, start: "RELEASE_ONSET" },
      protectiveActionsCredited: false, statistics: { mean: true, percentiles: [5, 95], exceedanceThresholds: [] }, criterion: "", basis: "" }] },
    releaseCategoryToConsequence: { releaseCategoryInputs: [{ releaseCategory: "RC-1", eventSequenceFamilyReferences: [family("ESF-EARLY"), family("ESF-ATWS")], releaseCharacteristics: {} }] },
    consequenceQuantification: {
      eventSequenceConsequences: [typed],
      caseRecords: {
        revision: 1,
        snapshots: [{ id: SNAPSHOT_ID, label: "Case 01", categoryId: "RC-1", file, inputHash: "b".repeat(64), createdBy: "analyst" }],
        results: [{ id: "00000000-0000-4000-8000-000000000003", snapshotId: SNAPSHOT_ID, categoryId: "RC-1", metricId: "RCM-01", unit: "Sv", statistics: { mean: 0.0125, percentiles: [{ percentile: 5, value: 0.0033 }, { percentile: 95, value: 0.03 }], exceedances: [] },
          version: "code 1.0", reference: "Run 7", confirmed: true, file, recordedBy: "analyst", valueSource: "transcribed" }],
      },
    },
  }));
  return withRcFamilyConsequences(rc);
}

const noRuns: RcConsequenceRunActions = { list: async () => [], start: jest.fn(), read: jest.fn(), readTrials: jest.fn(), readFile: jest.fn(), remove: jest.fn(), record: jest.fn() };

async function setup() {
  let latest = workbook();
  function Harness() {
    const [rc, setRc] = useState(latest);
    const data: RcWorkbookData = { ...JSON.parse('{"cc":{},"nms":[]}'), rc };
    return (
      <WorkbookViewMemory scope={null}>
        <RcWorkbookProvider data={data} editable links={links} consequenceRuns={noRuns} mutateRc={(mutator) => setRc((previous) => { latest = withRcFamilyConsequences(mutator(previous)); return latest; })}>
          <RcQuantificationPanel onOpenStep={jest.fn()} />
        </RcWorkbookProvider>
      </WorkbookViewMemory>
    );
  }
  render(<Harness />);
  await screen.findByRole("table", { name: "Runs" });
  return { current: () => latest };
}

const rows = (): (string | null)[][] =>
  within(screen.getByRole("table", { name: "Runs" })).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").slice(0, 5).map((cell) => cell.textContent));

const valuesIn = (label: string): string[][] =>
  Array.from(screen.getByLabelText(label).querySelectorAll("dt")).map((term) => [term.textContent ?? "", term.nextElementSibling?.textContent ?? ""]);

describe("Step 05 hand-typed family values", () => {
  it("lists each hand-typed value and shows its family, spread and reason", async () => {
    await setup();
    expect(rows().map((row) => row.slice(0, 4))).toEqual([
      ["No run", "RC-1", "Individual dose at boundary", "—"],
      ["No run", "RC-1", "Individual dose at boundary", "—"],
      ["No run", "RC-1", "Early fatality risk", "—"],
    ]);
    expect(rows().slice(1).map((row) => row[4])).toEqual(["Values of record", "Values of record"]);
    fireEvent.click(within(screen.getAllByRole("row")[2]).getByRole("button", { name: "No run" }));
    expect(screen.getByRole("heading", { name: "RC-1" })).toBeInTheDocument();
    expect(valuesIn("Individual dose at boundary")).toEqual([
      ["Mean", "0.02 Sv"],
      ["5th percentile", "0.003333 Sv"],
      ["50th percentile", "0.01 Sv"],
      ["95th percentile", "0.03 Sv"],
      ["Event sequence family", "ESF-ATWS · Failure to trip"],
      ["Source", "Separate run for the failure-to-trip family."],
    ]);
    fireEvent.click(within(screen.getAllByRole("row")[3]).getByRole("button", { name: "No run" }));
    expect(valuesIn("Early fatality risk").slice(0, 2)).toEqual([["Mean", "4e-4"], ["Event sequence family", "ESF-ATWS · Failure to trip"]]);
  });

  it("removes one hand-typed value at a time and gives the family the values of its category when none is left", async () => {
    const { current } = await setup();
    const removeRow = (index: number): void => {
      fireEvent.click(within(screen.getAllByRole("row")[index]).getByRole("button", { name: "Remove the values of RC-1" }));
      expect(screen.getByText("Remove the values of record?")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    };
    const entry = () => current().consequenceQuantification.eventSequenceConsequences.find((row) => row.eventSequenceFamily === "ESF-ATWS");
    removeRow(3);
    expect(entry()).toMatchObject({ uuid: "RCQ-ESF-ATWS", origin: "OVERRIDE", consequenceResults: [{ metric: "Individual dose at boundary", meanValue: 0.02 }] });
    expect(rows()).toHaveLength(2);
    removeRow(2);
    expect(entry()).toMatchObject({ uuid: "RCQ-ESF-ATWS", origin: "CATEGORY_RESULT", consequenceResults: [{ metric: "Individual dose at boundary", meanValue: 0.0125, unit: "Sv" }] });
    expect(rows()).toHaveLength(1);
  });
});
