import type { PlantOperatingStatesAnalysis, PosEvidenceRegion, PosDocumentEvidence } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { POS_ANALYSIS } from "../../../../../backends/web-backend/src/example-workbooks/seeds/pos-seed";
import { evidenceAt, isLargeEnough, movedRegion, regionBetween, resizedRegion, savedRegion } from "../posEvidenceRegions";
import { posConformance } from "../posConformance";
import { DURATION_INPUTS, STATE_INPUTS, evidenceInputsText, evidencesOfDocument, evidencesOfStep, withEvidenceAdded, withEvidenceInput, withEvidenceRegion, withoutEvidence, withoutDocumentEvidences } from "../posDocumentEvidences";
import { foundParts, pageHit, searchWords } from "../posDocumentPages";

const REGION: PosEvidenceRegion = { x: 0.2, y: 0.4, width: 0.3, height: 0.1 };

const TEMPERATURE: PosDocumentEvidence = { uuid: "temperature", number: 2, documentId: "report", page: 43, region: REGION, inputs: ["TEMPERATURE"] };

const OUTAGES: PosDocumentEvidence = { uuid: "outages", number: 5, documentId: "log", page: 1, region: REGION, inputs: ["OUTAGES_PER_YEAR", "DISTRIBUTION"] };

function withEvidences(...documentEvidences: PosDocumentEvidence[]): PlantOperatingStatesAnalysis {
  return { ...POS_ANALYSIS, documentEvidences };
}

function conformanceText(pos: PlantOperatingStatesAnalysis, requirement: string): string | undefined {
  return posConformance({ ...pos, plantStage: "OPERATIONAL" }).requirements.find(({ code }) => code === requirement)?.evidence;
}

describe("POS document evidences", () => {
  it("gives a new evidence the next free number", () => {
    const added = withEvidenceAdded(withEvidences(TEMPERATURE, OUTAGES), { uuid: "new", documentId: "report", page: 39, region: REGION });
    expect(evidencesOfDocument(added, "report").map(({ number }) => number)).toEqual([2, 6]);
    expect(withEvidenceAdded(withEvidences(), { uuid: "first", documentId: "report", page: 1, region: REGION }).documentEvidences).toEqual([
      { uuid: "first", number: 1, documentId: "report", page: 1, region: REGION, inputs: [] },
    ]);
  });

  it("keeps the inputs of an evidence in the order of the steps", () => {
    const pos = withEvidenceInput(withEvidenceInput(withEvidences(TEMPERATURE), "temperature", "OUTAGE_TYPES", true), "temperature", "STATES", true);
    expect(evidencesOfDocument(pos, "report")[0].inputs).toEqual(["STATES", "TEMPERATURE", "OUTAGE_TYPES"]);
    expect(evidenceInputsText(["OUTAGE_TYPES", "STATES"])).toBe("States, Outage types");
    expect(withEvidenceInput(withEvidences(TEMPERATURE), "temperature", "TEMPERATURE", false).documentEvidences?.[0].inputs).toEqual([]);
  });

  it("changes and removes only the evidence concerned", () => {
    const region = { ...REGION, x: 0.5 };
    expect(withEvidenceRegion(withEvidences(TEMPERATURE, OUTAGES), "outages", region).documentEvidences).toEqual([TEMPERATURE, { ...OUTAGES, region }]);
    expect(withoutEvidence(withEvidences(TEMPERATURE, OUTAGES), "outages").documentEvidences).toEqual([TEMPERATURE]);
    expect(withoutDocumentEvidences(withEvidences(TEMPERATURE, OUTAGES), "report").documentEvidences).toEqual([OUTAGES]);
  });

  it("counts the evidences for the conformance items", () => {
    const pos = withEvidences(TEMPERATURE, { ...TEMPERATURE, uuid: "states", number: 3, inputs: ["STATES"] }, OUTAGES);
    expect(evidencesOfStep(pos, STATE_INPUTS)).toHaveLength(2);
    expect(evidencesOfStep(withEvidences(TEMPERATURE), DURATION_INPUTS)).toEqual([]);
    expect(conformanceText(pos, "POS-A4")).toBe("2 evidences for the states.");
    expect(conformanceText(pos, "POS-C5")).toBe("1 evidence for the durations.");
    expect(conformanceText(withEvidences(), "POS-C5")).toBe("Mark the evidence for the durations in a document.");
  });
});

describe("POS evidence regions", () => {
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

  it("finds the smallest evidence under the pointer", () => {
    const large = { ...OUTAGES, uuid: "large", region: { x: 0, y: 0, width: 1, height: 1 } };
    const slack = { x: 0, y: 0 };
    expect(evidenceAt([large, TEMPERATURE], { x: 0.3, y: 0.45 }, slack)?.uuid).toBe("temperature");
    expect(evidenceAt([large, TEMPERATURE], { x: 0.9, y: 0.9 }, slack)?.uuid).toBe("large");
    expect(evidenceAt([TEMPERATURE], { x: 0.9, y: 0.9 }, slack)).toBeUndefined();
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
