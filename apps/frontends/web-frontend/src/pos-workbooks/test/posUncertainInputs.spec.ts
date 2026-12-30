import type { PlantOperatingStatesAnalysis, PosUncertainInput } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { POS_ANALYSIS } from "../../../../../backends/web-backend/src/example-workbooks/seeds/pos-seed";
import { withDecayHeatMethod } from "../posDecayHeat";
import { withOutageTypeRemoved, withoutStateInputs } from "../posOutageTypes";
import { percentileText } from "../posRange";
import { excludedHours, hoursInYear, stateRanges } from "../posStateRanges";
import { inputLaw, kindChoices, parameterProblem, parameterText, rangedInputs, targetChoices, typedDistribution, uncertainInputs, withInputDistribution, withInputKind, withInputTarget } from "../posUncertainInputs";

const SHUTDOWNS: PosUncertainInput = { uuid: "shutdowns", kind: "OUTAGES_PER_YEAR", outageTypeId: "OT-02", distribution: { family: "GAMMA", shape: 20 } };

const POWER: PosUncertainInput = { uuid: "power", kind: "THERMAL_POWER", distribution: { family: "NORMAL", standardDeviation: 3.5 } };

function withInputs(...inputs: PosUncertainInput[]): PlantOperatingStatesAnalysis {
  return { ...POS_ANALYSIS, uncertainInputs: inputs };
}

describe("POS uncertain inputs", () => {
  it("keeps the mean of the input in each distribution", () => {
    expect(inputLaw(350, { family: "NORMAL", standardDeviation: 3.5 })).toEqual({ family: "TRUNCATED", law: { family: "NORMAL", mean: 350, standardDeviation: 3.5 }, lower: 0, upper: null });
    expect(inputLaw(4, { family: "GAMMA", shape: 20 })).toEqual({ family: "GAMMA", shape: 20, rate: 5 });
    expect(inputLaw(660, { family: "LOGNORMAL", errorFactor: 2 })).toEqual({ family: "LOGNORMAL", mean: 660, errorFactor: 2, level: 0.95 });
    expect(inputLaw(246, { family: "MAXIMUM_ENTROPY", lower: 200, upper: 400 })).toEqual({ family: "MAXIMUM_ENTROPY", lower: 200, mean: 246, upper: 400 });
  });

  it("refuses a parameter that does not fit the mean", () => {
    expect(inputLaw(350, { family: "NORMAL", standardDeviation: 300 })).toBeUndefined();
    expect(inputLaw(660, { family: "LOGNORMAL", errorFactor: 1 })).toBeUndefined();
    expect(inputLaw(246, { family: "MAXIMUM_ENTROPY", lower: 300, upper: 400 })).toBeUndefined();
    expect(parameterProblem({ family: "MAXIMUM_ENTROPY", lower: 300, upper: 400 }, 246)).toBeDefined();
    expect(parameterProblem({ family: "MAXIMUM_ENTROPY" }, 246)).toBeUndefined();
  });

  it("reads the typed parameter of each distribution", () => {
    expect(typedDistribution({ family: "MAXIMUM_ENTROPY" }, "400 - 200")).toEqual({ family: "MAXIMUM_ENTROPY", lower: 200, upper: 400 });
    expect(parameterText({ family: "MAXIMUM_ENTROPY", lower: 200, upper: 400 })).toBe("200 to 400");
    expect(typedDistribution({ family: "NORMAL" }, "3.5")).toEqual({ family: "NORMAL", standardDeviation: 3.5 });
    expect(typedDistribution({ family: "NORMAL", standardDeviation: 3.5 }, "1 to 2")).toEqual({ family: "NORMAL", standardDeviation: 3.5 });
    expect(typedDistribution({ family: "GAMMA", shape: 2 }, "")).toEqual({ family: "GAMMA" });
  });

  it("offers each input once", () => {
    const row = { uuid: "row" };
    const pos = withInputs(POWER, SHUTDOWNS, row);
    expect(kindChoices(pos, row)).toEqual(["DECAY_HEAT_FACTOR", "HOURS_AFTER_SHUTDOWN", "OUTAGES_PER_YEAR", "HOURS_PER_OUTAGE", "STATE_HOURS"]);
    expect(targetChoices(pos, { uuid: "row", kind: "OUTAGES_PER_YEAR" }).map(({ outageTypeId }) => outageTypeId)).toEqual(["OT-01", "OT-03", "OT-04", "OT-05"]);
    expect(targetChoices(pos, SHUTDOWNS).map(({ outageTypeId }) => outageTypeId)).toContain("OT-02");
  });

  it("clears the target and the distribution when the input changes", () => {
    const pos = withInputKind(withInputs(SHUTDOWNS), "shutdowns", "HOURS_PER_OUTAGE");
    expect(pos.uncertainInputs).toEqual([{ uuid: "shutdowns", kind: "HOURS_PER_OUTAGE" }]);
    const complete = withInputDistribution(withInputTarget(pos, "shutdowns", { outageTypeId: "OT-01" }), "shutdowns", { family: "MAXIMUM_ENTROPY", lower: 200, upper: 400 });
    expect(rangedInputs(complete)).toHaveLength(1);
  });

  it("hides the inputs of the other decay heat method and keeps them", () => {
    const typed = withDecayHeatMethod(withInputs(POWER, SHUTDOWNS), "TYPED");
    expect(uncertainInputs(typed).map(({ uuid }) => uuid)).toEqual(["shutdowns"]);
    expect(uncertainInputs(withDecayHeatMethod(typed, "PLANT_CURVE")).map(({ uuid }) => uuid)).toEqual(["power", "shutdowns"]);
  });

  it("removes the inputs of a removed outage type and of a removed state", () => {
    const hotStandby: PosUncertainInput = { uuid: "standby", kind: "STATE_HOURS", outageTypeId: "OT-02", posId: "POS-03" };
    const pos = withInputs(POWER, SHUTDOWNS, hotStandby);
    expect(withOutageTypeRemoved(pos, "OT-02").uncertainInputs).toEqual([POWER]);
    expect(withoutStateInputs(pos, "POS-03").uncertainInputs).toEqual([POWER, SHUTDOWNS]);
  });
});

describe("POS state ranges", () => {
  it("gives a range to the states of the outage type and to the rest of the year", () => {
    const { hours, entries, decayHeat, excludedHours: excluded } = stateRanges(withInputs(SHUTDOWNS));
    expect([...hours.keys()]).toEqual(["POS-01", "POS-02", "POS-03", "POS-04"]);
    expect([...entries.keys()]).toEqual(["POS-02", "POS-03", "POS-04"]);
    expect(decayHeat.size).toBe(0);
    expect(excluded).toBeUndefined();
    expect(hours.get("POS-01")?.kind).toBe("SUM");
  });

  it("gives a decay heat range to each kept shutdown state", () => {
    const { hours, decayHeat } = stateRanges(withInputs(POWER));
    expect(hours.size).toBe(0);
    expect([...decayHeat.keys()]).toEqual(["POS-03", "POS-04", "POS-05", "POS-06", "POS-07", "POS-08"]);
  });

  it("keeps a state with its own hours apart from the range of the outage", () => {
    const outage: PosUncertainInput = { uuid: "outage", kind: "HOURS_PER_OUTAGE", outageTypeId: "OT-01", distribution: { family: "MAXIMUM_ENTROPY", lower: 200, upper: 400 } };
    const own: PosUncertainInput = { uuid: "own", kind: "STATE_HOURS", outageTypeId: "OT-01", posId: "POS-06", distribution: { family: "LOGNORMAL", errorFactor: 2 } };
    const law = { family: "LOGNORMAL", mean: 120, errorFactor: 2, level: 0.95 };
    expect(stateRanges(withInputs(outage, own)).hours.get("POS-06")).toEqual({ kind: "LAW", value: { unit: "HOURS", law: { family: "PRODUCT", factors: [{ family: "POINT", value: 1 }, law, { family: "POINT", value: 1 }] } } });
  });

  it("adds up to one year", () => {
    expect(hoursInYear(POS_ANALYSIS)).toBe(8760);
    expect(excludedHours(POS_ANALYSIS)).toBe(510);
  });

  it("writes a percentile with four digits", () => {
    expect([6847.4, 43.4021, 0.0710723, 0.0000512].map(percentileText)).toEqual(["6,847", "43.4", "0.0711", "5.12E-5"]);
  });
});
