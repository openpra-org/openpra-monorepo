import type { PlantStage } from "interfaces-mef-types/core/pra-common";
import { POS_SR_CATALOG, type PlantOperatingStatesAnalysis, type PosUncertainInput } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { POS_ANALYSIS } from "../../../../../backends/web-backend/src/example-workbooks/seeds/pos-seed";
import { createBlankPos } from "../../../../../backends/web-backend/src/pos-workbooks/blank-pos";
import { posConformance, requirementsMetText, type PosConformanceCheck } from "../posConformance";

const BLANK = createBlankPos("POS", "preparer");

const PLANT_STAGES: PlantStage[] = ["OPERATIONAL", "PRE_OPERATIONAL"];

const SHUTDOWNS: PosUncertainInput = { uuid: "shutdowns", kind: "OUTAGES_PER_YEAR", outageTypeId: "OT-02" };

const INPUT_GAPS: [string, string, PosUncertainInput][] = [
  ["Choose input 1", "Input 1", { uuid: "shutdowns" }],
  ["Choose a state or outage type for Outages per year", "State or outage type of input 1", { uuid: "shutdowns", kind: "OUTAGES_PER_YEAR" }],
  ["Choose the distribution of Outages per year for Short shutdown", "Distribution of input 1", SHUTDOWNS],
  ["Enter the shape of Outages per year for Short shutdown", "Shape of input 1", { ...SHUTDOWNS, distribution: { family: "GAMMA" } }],
  ["Correct the error factor of Outages per year for Short shutdown: The EF must be above 1", "Error factor of input 1", { ...SHUTDOWNS, distribution: { family: "LOGNORMAL", errorFactor: 1 } }],
];

function openChecks(pos: PlantOperatingStatesAnalysis): PosConformanceCheck[] {
  return posConformance(pos).checks.filter(({ isMet }) => !isMet);
}

describe("POS conformance", () => {
  it("meets each requirement with the complete example", () => {
    expect(requirementsMetText(posConformance(POS_ANALYSIS))).toBe("15 of 15");
    expect(openChecks(POS_ANALYSIS)).toEqual([]);
  });

  it.each(PLANT_STAGES)("gives evidence for each requirement of the %s stage", (plantStage) => {
    const required = Object.keys(POS_SR_CATALOG).filter((code) => POS_SR_CATALOG[code].stages.includes(plantStage));
    [BLANK, POS_ANALYSIS].forEach((pos) => {
      const { requirements, notApplicable } = posConformance({ ...pos, plantStage });
      expect(requirements.map(({ code }) => code)).toEqual(required);
      expect(requirements.filter(({ evidence }) => evidence.length === 0)).toEqual([]);
      expect([...required, ...notApplicable.requirements].sort()).toEqual(Object.keys(POS_SR_CATALOG).sort());
    });
  });

  it("asks for the first entries of a blank workbook and opens their plus buttons", () => {
    expect(requirementsMetText(posConformance(BLANK))).toBe("0 of 15");
    expect(openChecks(BLANK).map(({ text, place }) => [text, place.stepId, place.fields])).toEqual([
      ["Add the sources of radioactive material", "setup", ["Add source"]],
      ["Add the operating states", "states", ["Add state"]],
      ["Add an assumption", "states", ["Add assumption"]],
      ["Add the outage types", "durations", ["Add outage type"]],
      ["Add an uncertain input", "uncertainty", ["Add input"]],
    ]);
  });

  it("names the entries with a gap and opens the table page of the first one", () => {
    const added = ["Cooldown", "Heatup", ""].map((name, index) => ({ ...POS_ANALYSIS.plantOperatingStates[1], uuid: `added-${index}`, name }));
    const [nameCheck, hoursCheck] = openChecks({ ...POS_ANALYSIS, plantOperatingStates: [...POS_ANALYSIS.plantOperatingStates, ...added] });
    expect(nameCheck).toMatchObject({
      text: "Enter the name of state 12",
      requirements: ["POS-A3", "POS-A9", "POS-D1"],
      place: { stepId: "states", fields: ["Name of state 12"], pages: [{ view: "states.page", page: 1 }] },
    });
    expect(hoursCheck.text).toBe("Enter the hours of 3 states: Cooldown · Heatup · state 12");
  });

  it.each(INPUT_GAPS)("asks: %s", (text, field, input) => {
    const [check] = openChecks({ ...POS_ANALYSIS, uncertainInputs: [input] });
    expect(check).toMatchObject({ text, requirements: ["POS-A12", "POS-D2"], place: { stepId: "uncertainty", fields: [field] } });
  });

  it("shows one row for a value that two checks need", () => {
    const withoutPower: PlantOperatingStatesAnalysis = {
      ...POS_ANALYSIS,
      metadata: { ...POS_ANALYSIS.metadata, plantIdentity: undefined },
      decayHeatCharacterizations: [],
      plantOperatingStates: POS_ANALYSIS.plantOperatingStates.map((state) => ({
        ...state,
        decayHeatLevelDefined: false,
        rcsParameters: { ...state.rcsParameters, decayHeatLevel: { ...state.rcsParameters.decayHeatLevel, min: 0, max: 0, representative: 0 } },
      })),
      uncertainInputs: [{ uuid: "power", kind: "THERMAL_POWER" }],
    };
    expect(openChecks(withoutPower).map(({ text, requirements }) => [text, requirements])).toEqual([
      ["Enter the thermal power", ["POS-A9", "POS-A12", "POS-C1", "POS-C4", "POS-D1", "POS-D2"]],
    ]);
  });
});
