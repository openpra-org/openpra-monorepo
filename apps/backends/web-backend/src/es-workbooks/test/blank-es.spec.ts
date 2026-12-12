import { EventSequenceAnalysisSchema } from "interfaces-mef-types/zod/es/event-sequence-analysis";
import { createBlankEs } from "../blank-es";
import { ES_ANALYSIS } from "../../example-workbooks/seeds/es-seed";
import { ES_ANALYSIS_HTGR } from "../../example-workbooks/seeds/es-seed-htgr";

describe("ES MEF builders", () => {
  it("creates a blank ES that conforms to the ES Zod schema", () => {
    const blank = createBlankEs("Test ES", "alice");
    const parsed = EventSequenceAnalysisSchema.safeParse(blank);
    expect(parsed.success).toBe(true);
  });

  it("starts a blank ES in DRAFT with empty collections", () => {
    const blank = createBlankEs("Test ES", "alice");
    expect(blank.workflowState).toBe("DRAFT");
    expect(blank.eventSequences).toHaveLength(0);
    expect(blank.eventSequenceFamilies).toHaveLength(0);
    expect(blank.scopeDefinition.initiatingEventIds).toHaveLength(0);
    expect(blank.owner).toBe("alice");
  });

  it("validates the Generic-1 example seed against the ES Zod schema", () => {
    const parsed = EventSequenceAnalysisSchema.safeParse(ES_ANALYSIS);
    expect(parsed.success).toBe(true);
  });

  it("seeds event trees, sequences, and families", () => {
    expect((ES_ANALYSIS.eventTrees ?? []).length).toBe(55);
    expect(ES_ANALYSIS.eventSequences.length).toBe(323);
    expect(ES_ANALYSIS.eventSequenceFamilies.length).toBe(5);
  });

  it("validates the Generic-2 HTGR example seed against the ES Zod schema", () => {
    const parsed = EventSequenceAnalysisSchema.safeParse(ES_ANALYSIS_HTGR);
    expect(parsed.success).toBe(true);
  });

  it("seeds the HTGR example with full IE and POS coverage", () => {
    expect((ES_ANALYSIS_HTGR.eventTrees ?? []).length).toBe(97);
    expect(ES_ANALYSIS_HTGR.eventSequences.length).toBe(620);
    expect(ES_ANALYSIS_HTGR.eventSequenceFamilies.length).toBe(5);
    const initiators = new Set((ES_ANALYSIS_HTGR.eventTrees ?? []).map((t) => t.initiatingEventId));
    for (let index = 1; index <= 21; index += 1) expect(initiators.has(`IEG-${String(index).padStart(2, "0")}`)).toBe(true);
    const covered = new Set((ES_ANALYSIS_HTGR.eventTrees ?? []).map((t) => t.plantOperatingStateId));
    for (let index = 1; index <= 9; index += 1) expect(covered.has(`POS-${String(index).padStart(2, "0")}`)).toBe(true);
  });

  it("keeps no copies of the linked POS and IE lists in the example seeds", () => {
    const empty = { plantOperatingStateIds: [], initiatingEventIds: [], radioactiveMaterialSources: [], radionuclideBarriers: [] };
    expect(ES_ANALYSIS_HTGR.scopeDefinition).toEqual(empty);
    expect(ES_ANALYSIS.scopeDefinition).toEqual(empty);
  });
});
