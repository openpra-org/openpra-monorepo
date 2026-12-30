import type { PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { POS_ANALYSIS } from "../../../../../backends/web-backend/src/example-workbooks/seeds/pos-seed";
import { hoursPerOutage, stateYears, withHoursInState, withOutageTypeEdited, withOutageTypes, withStateHours, withoutStateInputs } from "../posOutageTypes";

function stateHours(pos: PlantOperatingStatesAnalysis): [string, number, number][] {
  return pos.plantOperatingStates.map(({ uuid, meanDurationHours, meanEntryFrequency }) => [uuid, meanDurationHours, typeof meanEntryFrequency === "number" ? meanEntryFrequency : meanEntryFrequency.value]);
}

describe("POS outage types", () => {
  it("gives the example states the hours of its outage types", () => {
    expect(stateHours(withStateHours(POS_ANALYSIS, []))).toEqual(stateHours(POS_ANALYSIS));
  });

  it("gives the rest of the year to the full power state", () => {
    const years = stateYears(withOutageTypeEdited(POS_ANALYSIS, "OT-02", { outagesPerYear: 3 }));
    expect(years.get("POS-01")).toEqual({ hours: 7366, entries: 0 });
    expect(years.get("POS-02")).toEqual({ hours: 48, entries: 4 });
  });

  it("subtracts an excluded outage type from full power only", () => {
    const years = stateYears(withOutageTypeEdited(POS_ANALYSIS, "OT-03", { retained: false }));
    expect(years.get("POS-01")?.hours).toBe(7300);
    expect(years.get("POS-07")).toEqual({ hours: 0, entries: 0 });
  });

  it("shows too many hours and does not save them", () => {
    const pos = withHoursInState(POS_ANALYSIS, "OT-02", "POS-03", 5000);
    expect(stateYears(pos).get("POS-01")?.hours).toBe(-12556);
    expect(withStateHours(pos, []).plantOperatingStates[0].meanDurationHours).toBe(0);
  });

  it("names DA as the source of a state only when DA holds all its hours", () => {
    const source = (pos: PlantOperatingStatesAnalysis): string | undefined => withStateHours(pos, []).plantOperatingStates.find((state) => state.uuid === "POS-06")?.outageSource?.workbookId;
    expect(source(POS_ANALYSIS)).toBe("example-da-htgr");
    expect(source(withHoursInState(POS_ANALYSIS, "OT-02", "POS-06", 8))).toBeUndefined();
  });

  it("takes a removed state out of each outage type", () => {
    const pos = withoutStateInputs(POS_ANALYSIS, "POS-03");
    expect(pos.outageTypes?.map((type) => hoursPerOutage(pos, type))).toEqual([210, 30, 660, 416, 4780]);
  });

  it("keeps the saved hours of a workbook without outage types", () => {
    const old = { ...POS_ANALYSIS, outageTypes: undefined };
    expect(withStateHours(old, [])).toBe(old);
    expect(stateHours(withStateHours(withOutageTypes(old, []), [])).map(([, hours]) => hours)).toEqual(stateHours(old).map(([, hours]) => hours));
  });
});
