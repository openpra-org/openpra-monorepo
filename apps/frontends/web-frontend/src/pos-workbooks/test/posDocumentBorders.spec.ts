import type { PlantOperatingStatesAnalysis, PosBorderRegion, PosDocumentBorder } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { POS_ANALYSIS } from "../../../../../backends/web-backend/src/example-workbooks/seeds/pos-seed";
import { borderAt, isLargeEnough, movedRegion, regionBetween, resizedRegion, savedRegion } from "../posBorderRegions";
import { posConformance } from "../posConformance";
import { DURATION_INPUTS, STATE_INPUTS, borderInputsText, bordersOfDocument, bordersOfStep, withBorderAdded, withBorderInput, withBorderRegion, withoutBorder, withoutDocumentBorders } from "../posDocumentBorders";
import { foundParts, pageHit, searchWords } from "../posDocumentPages";

const REGION: PosBorderRegion = { x: 0.2, y: 0.4, width: 0.3, height: 0.1 };

const TEMPERATURE: PosDocumentBorder = { uuid: "temperature", number: 2, documentId: "report", page: 43, region: REGION, inputs: ["TEMPERATURE"] };

const OUTAGES: PosDocumentBorder = { uuid: "outages", number: 5, documentId: "log", page: 1, region: REGION, inputs: ["OUTAGES_PER_YEAR", "DISTRIBUTION"] };

function withBorders(...documentBorders: PosDocumentBorder[]): PlantOperatingStatesAnalysis {
  return { ...POS_ANALYSIS, documentBorders };
}

function evidenceOf(pos: PlantOperatingStatesAnalysis, requirement: string): string | undefined {
  return posConformance({ ...pos, plantStage: "OPERATIONAL" }).requirements.find(({ code }) => code === requirement)?.evidence;
}

describe("POS document borders", () => {
  it("gives a new border the next free number", () => {
    const added = withBorderAdded(withBorders(TEMPERATURE, OUTAGES), { uuid: "new", documentId: "report", page: 39, region: REGION });
    expect(bordersOfDocument(added, "report").map(({ number }) => number)).toEqual([2, 6]);
    expect(withBorderAdded(withBorders(), { uuid: "first", documentId: "report", page: 1, region: REGION }).documentBorders).toEqual([
      { uuid: "first", number: 1, documentId: "report", page: 1, region: REGION, inputs: [] },
    ]);
  });

  it("keeps the inputs of a border in the order of the steps", () => {
    const pos = withBorderInput(withBorderInput(withBorders(TEMPERATURE), "temperature", "OUTAGE_TYPES", true), "temperature", "STATES", true);
    expect(bordersOfDocument(pos, "report")[0].inputs).toEqual(["STATES", "TEMPERATURE", "OUTAGE_TYPES"]);
    expect(borderInputsText(["OUTAGE_TYPES", "STATES"])).toBe("States, Outage types");
    expect(withBorderInput(withBorders(TEMPERATURE), "temperature", "TEMPERATURE", false).documentBorders?.[0].inputs).toEqual([]);
  });

  it("changes and removes only the border concerned", () => {
    const region = { ...REGION, x: 0.5 };
    expect(withBorderRegion(withBorders(TEMPERATURE, OUTAGES), "outages", region).documentBorders).toEqual([TEMPERATURE, { ...OUTAGES, region }]);
    expect(withoutBorder(withBorders(TEMPERATURE, OUTAGES), "outages").documentBorders).toEqual([TEMPERATURE]);
    expect(withoutDocumentBorders(withBorders(TEMPERATURE, OUTAGES), "report").documentBorders).toEqual([OUTAGES]);
  });

  it("counts the borders as evidence for the conformance items", () => {
    const pos = withBorders(TEMPERATURE, { ...TEMPERATURE, uuid: "states", number: 3, inputs: ["STATES"] }, OUTAGES);
    expect(bordersOfStep(pos, STATE_INPUTS)).toHaveLength(2);
    expect(bordersOfStep(withBorders(TEMPERATURE), DURATION_INPUTS)).toEqual([]);
    expect(evidenceOf(pos, "POS-A4")).toBe("2 borders for the states.");
    expect(evidenceOf(pos, "POS-C5")).toBe("1 border for the durations.");
    expect(evidenceOf(withBorders(), "POS-C5")).toBe("Draw a border for the durations in a document.");
  });
});

describe("POS border regions", () => {
  it("keeps a drawn region on the page", () => {
    expect(regionBetween({ x: 0.75, y: 1.25 }, { x: 0.25, y: 0.5 })).toEqual({ x: 0.25, y: 0.5, width: 0.5, height: 0.5 });
    expect(isLargeEnough({ x: 0, y: 0, width: 0.004, height: 0.5 })).toBe(false);
  });

  it("moves a region without a change of its size", () => {
    expect(movedRegion({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, { x: 1, y: -1 })).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.25 });
  });

  it("turns a region over when a handle crosses the opposite side", () => {
    const resized = resizedRegion({ x: 0.5, y: 0.5, width: 0.25, height: 0.25 }, { id: "bottom-right", x: 1, y: 1 }, { x: -0.5, y: 0 });
    expect(resized).toEqual({ x: 0.25, y: 0.5, width: 0.25, height: 0.25 });
  });

  it("saves four decimals", () => {
    expect(savedRegion({ x: 0.123456, y: 0.2, width: 0.333333, height: 0.001 })).toEqual({ x: 0.1235, y: 0.2, width: 0.3333, height: 0.005 });
  });

  it("finds the smallest border under the pointer", () => {
    const large = { ...OUTAGES, uuid: "large", region: { x: 0, y: 0, width: 1, height: 1 } };
    const slack = { x: 0, y: 0 };
    expect(borderAt([large, TEMPERATURE], { x: 0.3, y: 0.45 }, slack)?.uuid).toBe("temperature");
    expect(borderAt([large, TEMPERATURE], { x: 0.9, y: 0.9 }, slack)?.uuid).toBe("large");
    expect(borderAt([TEMPERATURE], { x: 0.9, y: 0.9 }, slack)).toBeUndefined();
  });
});

describe("POS document search", () => {
  const lines = [
    { text: "Table 2-2 Plant Outage Frequencies", region: REGION },
    { text: "# of Shutdowns 64 6 15 34", region: { ...REGION, y: 0.6 } },
  ];

  it("shows the line with the most words of the text", () => {
    expect(pageHit(39, lines, searchWords("Shutdowns  64"))).toEqual({ page: 39, ...lines[1] });
    expect(pageHit(39, lines, searchWords("shutdowns 65"))).toBeUndefined();
  });

  it("marks the found words", () => {
    expect(foundParts("# of Shutdowns 64", "shutdowns")).toEqual([
      { text: "# of ", isFound: false },
      { text: "Shutdowns", isFound: true },
      { text: " 64", isFound: false },
    ]);
  });
});
