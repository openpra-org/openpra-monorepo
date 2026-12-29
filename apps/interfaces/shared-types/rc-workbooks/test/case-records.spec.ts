import type { RcCaseData, RcCaseStep } from "interfaces-mef-types/rc/case-records";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { caseChecks, caseSnapshotMetrics, currentRcCase } from "../case-records";
import { rcMetricPresets } from "../metrics";
import { rcRunInputsKey } from "../run-inputs";
const base = (): RcCaseData => ({ schemaVersion: 1, categoryId: "RC-1", source: { revision: 1, values: { groups: [{ id: 1, name: "Cesium" }], inventory: [{ name: "Cs-137", activityBq: 1e9, group: 1 }], releases: [{ id: 1, startSeconds: 0, durationSeconds: 60, fractions: [.5] }] } } });
const itemsOf = (c: RcCaseData, key: RcCaseStep) => caseChecks(c).find(check => check.key === key)?.items;
describe("Checks of the inputs of a release category", () => {
  it("holds one check for each input step", () => {
    expect(caseChecks(base()).map(check => check.key)).toEqual(["source", "site", "weather", "transport"]);
    expect(caseChecks({ schemaVersion: 4, categoryId: "RC-1" })[0]).toEqual({ key: "source", items: ["Save or import the Step 01 source inventory and releases."] });
  });
  it("distinguishes absent heights from explicit zero heights", () => {
    const c = base();
    expect(itemsOf(c, "source")).toEqual(["Supply release height for segments: 1."]);
    c.source!.values.releases[0].heightMetres = 0;
    expect(itemsOf(c, "source")).toEqual([]);
  });
  it("asks for a deposition velocity only for a group with nuclides that deposit", () => {
    const c = base();
    expect(itemsOf(c, "transport")).toEqual(["Supply a deposition velocity for the chemical groups: Cesium."]);
    c.source!.values = { groups: [{ id: 1, name: "Xe" }, { id: 2, name: "Cs" }, { id: 3, name: "Spare" }], inventory: [{ name: "Xe-133", activityBq: 1e9, group: 1 }, { name: "Cs-137", activityBq: 1e9, group: 2 }], releases: [{ id: 1, startSeconds: 0, durationSeconds: 60, heightMetres: 10, fractions: [0.5, 0.1, 0] }] };
    expect(itemsOf(c, "transport")).toEqual(["Supply a deposition velocity for the chemical groups: Cs."]);
    c.transport = { revision: 1, categories: [{ categoryId: "RC-1", settings: { decayMode: "ingrowth", groupVelocities: [{ groupId: 2, name: "Cs", velocity: 0.003 }] } }] };
    expect(itemsOf(c, "transport")).toEqual([]);
  });
  it("asks for the receptor inputs of Step 02", () => {
    const c = base();
    expect(itemsOf(c, "site")).toEqual(["Enter the EAB distance or a receptor distance in Step 02.", "Enter the receptor height in Step 02."]);
    c.site = { revision: 1, settings: { receptorHeightMetres: 1.5 }, distancesMetres: [425] };
    expect(itemsOf(c, "site")).toEqual([]);
    c.site = { revision: 1, settings: { boundaryDistanceMetres: 425, receptorHeightMetres: 0 } };
    expect(itemsOf(c, "site")).toEqual([]);
  });
  it("asks for the weather inputs of Step 03", () => {
    const c = base();
    expect(itemsOf(c, "weather")).toEqual(["Enter the wind speed.", "Choose the stability class.", "Enter the mixing height."]);
    c.weather = { revision: 1, settings: {}, model: { mode: "constant", constant: { windSpeedMetresPerSecond: 2.2, stabilityClass: "E", mixingHeightMetres: 140 } } };
    expect(itemsOf(c, "weather")).toEqual([]);
  });
  it("describes each metric of a run copy with the key of its inputs", () => {
    const [boundary, distance] = rcMetricPresets.map(preset => preset.metric);
    const c = base(); c.metrics = [{ id: "RCM-01", ...boundary }, { id: "RCM-02", ...distance }];
    expect(caseSnapshotMetrics(c)).toEqual([
      { id: "RCM-01", name: "30-day dose at the EAB", quantity: "INDIVIDUAL_DOSE", windowSeconds: 2592000, unit: "Sv", statistics: boundary.statistics, inputKey: rcRunInputsKey(c, c.metrics[0]) },
      { id: "RCM-02", name: "96-hour dose by distance", quantity: "INDIVIDUAL_DOSE", windowSeconds: 345600, unit: "Sv", statistics: distance.statistics, inputKey: rcRunInputsKey(c, c.metrics[1]) },
    ]);
  });
  it("takes the source term and the transport settings of the picked category only", () => {
    const source = base().source;
    const settings = { decayMode: "parent" as const, groupVelocities: [] };
    const rc = {
      scope: { metrics: [] },
      releaseCategoryToConsequence: { releaseCategoryInputs: [{ releaseCategory: "RC-1", sourceTerm: source, releaseCharacteristics: {} }, { releaseCategory: "RC-2", releaseCharacteristics: {} }] },
      protectiveActionParameters: {}, meteorologicalData: {},
      atmosphericTransportAndDispersion: { transportInputs: { revision: 3, categories: [{ categoryId: "RC-1", settings }, { categoryId: "RC-2" }] } },
    } as RadiologicalConsequenceAnalysis;
    expect(currentRcCase(rc, "RC-1")).toEqual({ schemaVersion: 4, categoryId: "RC-1", metrics: [], source, transport: { revision: 3, categories: [{ categoryId: "RC-1", settings }] } });
    expect(currentRcCase(rc, "RC-2")).toEqual({ schemaVersion: 4, categoryId: "RC-2", metrics: [], transport: { revision: 3, categories: [{ categoryId: "RC-2" }] } });
  });
});
