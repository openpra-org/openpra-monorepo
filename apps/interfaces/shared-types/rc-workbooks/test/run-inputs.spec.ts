import type { RcCaseData, RcCaseSnapshot } from "interfaces-mef-types/rc/case-records";
import type { RcConsequenceMetric } from "interfaces-mef-types/rc/metrics";
import type { RcTransportSettings } from "interfaces-mef-types/rc/transport";
import { caseSnapshotMetrics } from "../case-records";
import { rcMetricPresets } from "../metrics";
import { rcMissingRunInputs, rcMissingRunInputsText, rcRunDistances, rcRunInputsChanged, rcRunInputsKey } from "../run-inputs";

const preset = (key: string, id: string): RcConsequenceMetric => {
  const found = rcMetricPresets.find((entry) => entry.key === key);
  if (found === undefined) throw new Error(`Missing preset ${key}`);
  return { id, ...found.metric };
};
const boundary = preset("lmp-fc", "RCM-01");
const distance: RcConsequenceMetric = { ...boundary, id: "RCM-02", name: "Dose by distance", receptor: { kind: "DISTANCE_PROFILE" } };

const complete = (): RcCaseData & Required<Pick<RcCaseData, "source" | "site" | "weather" | "transport" | "metrics">> => ({
  schemaVersion: 4,
  categoryId: "RC-1",
  metrics: [structuredClone(boundary), structuredClone(distance)],
  source: {
    revision: 1,
    values: {
      groups: [{ id: 1, name: "Xe" }, { id: 2, name: "Cs" }],
      inventory: [{ name: "Xe-133", activityBq: 1e18, group: 1 }, { name: "Cs-137", activityBq: 1e17, group: 2 }],
      releases: [{ id: 1, startSeconds: 0, durationSeconds: 3600, heightMetres: 10, fractions: [0.5, 0.1] }],
    },
  },
  site: { revision: 1, settings: { boundaryDistanceMetres: 746, receptorHeightMetres: 1.5 }, distancesMetres: [5000, 1609.3, 5000] },
  weather: { revision: 1, settings: {}, model: { mode: "constant", constant: { windSpeedMetresPerSecond: 2.2, stabilityClass: "E", mixingHeightMetres: 140 } } },
  transport: { revision: 1, categories: [{ categoryId: "RC-1", settings: { decayMode: "parent", groupVelocities: [{ groupId: 2, name: "Cs", velocity: 0.003 }] } }] },
});

const settingsOf = (data: ReturnType<typeof complete>): RcTransportSettings => {
  const settings = data.transport.categories[0].settings;
  if (settings === undefined) throw new Error("The case has no transport settings");
  return settings;
};

const snapshotOf = (data: RcCaseData): RcCaseSnapshot => ({
  id: "00000000-0000-4000-8000-000000000001",
  label: "Case 01",
  categoryId: data.categoryId,
  file: { documentId: "00000000-0000-4000-8000-000000000002", filename: "Case-01-inputs.json", sha256: "a".repeat(64), size: 10, uploadedAt: "2026-12-01T00:00:00.000Z" },
  inputHash: "b".repeat(64),
  createdBy: "analyst",
  metrics: caseSnapshotMetrics(data),
});

describe("Missing inputs of an OpenRC run", () => {
  it("finds nothing when every step holds its inputs", () => {
    expect(rcMissingRunInputs(complete(), boundary)).toEqual([]);
    expect(rcMissingRunInputs(complete(), distance)).toEqual([]);
  });

  it("names the inputs of each step that are missing", () => {
    const missing = rcMissingRunInputs({ schemaVersion: 4, categoryId: "RC-1" }, boundary);
    expect(missing).toEqual([
      { step: "source", items: ["source term"] },
      { step: "site", items: ["EAB distance", "receptor height"] },
      { step: "weather", items: ["wind speed", "stability class", "mixing height"] },
    ]);
    expect(rcMissingRunInputsText(missing)).toBe(
      "Enter the missing inputs: 01. Scope (source term), 02. Receptors (EAB distance, receptor height), 03. Meteorology (wind speed, stability class, mixing height).",
    );
  });

  it("asks for the release category and the metric of a workbook without them", () => {
    expect(rcMissingRunInputs({ schemaVersion: 4, categoryId: "" }, undefined)[0]).toEqual({ step: "source", items: ["release category", "source term", "consequence metric"] });
  });

  it("asks for the receptor that the metric uses", () => {
    const data = complete();
    data.site.distancesMetres = undefined;
    expect(rcMissingRunInputs(data, boundary)).toEqual([]);
    expect(rcMissingRunInputs(data, distance)).toEqual([{ step: "site", items: ["receptor distance"] }]);
    data.site = { revision: 2, settings: { receptorHeightMetres: 0 }, distancesMetres: [1000] };
    expect(rcMissingRunInputs(data, boundary)).toEqual([{ step: "site", items: ["EAB distance"] }]);
    expect(rcMissingRunInputs(data, distance)).toEqual([]);
  });

  it("asks for the exposure window and for one statistic", () => {
    const empty: RcConsequenceMetric = { ...boundary, window: undefined, statistics: { mean: false, percentiles: [], exceedanceThresholds: [] } };
    expect(rcMissingRunInputs(complete(), empty)).toEqual([{ step: "source", items: ["exposure window", "statistic"] }]);
  });

  it("lists up to five segments and counts more", () => {
    const data = complete();
    const releases = Array.from({ length: 6 }, (_release, index) => ({ id: index + 1, startSeconds: 0, durationSeconds: 60, fractions: [0.1, 0.01] }));
    data.source.values.releases = releases.slice(0, 1);
    expect(rcMissingRunInputs(data, boundary)[0].items).toEqual(["release height of segment 1"]);
    data.source.values.releases = releases.slice(0, 2);
    expect(rcMissingRunInputs(data, boundary)[0].items).toEqual(["release height of segments 1, 2"]);
    data.source.values.releases = releases;
    expect(rcMissingRunInputs(data, boundary)[0].items).toEqual(["release height of 6 segments"]);
  });

  it("lists up to five chemical groups and counts more", () => {
    const data = complete();
    settingsOf(data).groupVelocities = [];
    expect(rcMissingRunInputs(data, boundary)).toEqual([{ step: "transport", items: ["deposition velocity of Cs"] }]);
    const elements = ["Cs", "I", "Te", "Sr", "Ru", "La"];
    data.source.values = {
      groups: elements.map((name, index) => ({ id: index + 1, name })),
      inventory: elements.map((name, index) => ({ name: `${name}-1`, activityBq: 1e15, group: index + 1 })),
      releases: [{ id: 1, startSeconds: 0, durationSeconds: 60, heightMetres: 0, fractions: elements.map(() => 0.01) }],
    };
    expect(rcMissingRunInputs(data, boundary)).toEqual([{ step: "transport", items: ["deposition velocity of 6 chemical groups"] }]);
  });
});

describe("Inputs that an OpenRC run uses", () => {
  it("runs at the EAB distance or at each receptor distance once, nearest first", () => {
    expect(rcRunDistances(complete(), boundary)).toEqual([746]);
    expect(rcRunDistances(complete(), distance)).toEqual([1609.3, 5000]);
    expect(rcRunDistances({ schemaVersion: 4, categoryId: "RC-1" }, boundary)).toEqual([]);
  });

  it("keeps its key for a new revision, a new metric name and distances that the run does not use", () => {
    const data = complete(), key = rcRunInputsKey(data, boundary);
    data.source.revision = 7;
    data.site.revision = 7;
    data.weather.revision = 7;
    data.transport.revision = 7;
    data.site.distancesMetres = [1000];
    expect(rcRunInputsKey(data, { ...boundary, name: "Dose at the fence" })).toBe(key);
  });

  it("gets a new key for each value that changes a dose", () => {
    const key = rcRunInputsKey(complete(), boundary);
    const changes: ((data: ReturnType<typeof complete>) => void)[] = [
      (data) => { settingsOf(data).groupVelocities[0].velocity = 0.004; },
      (data) => { settingsOf(data).decayMode = "ingrowth"; },
      (data) => { data.source.values.releases[0].heightMetres = 20; },
      (data) => { data.source.values.inventory[1].activityBq = 2e17; },
      (data) => { data.site.settings.boundaryDistanceMetres = 800; },
      (data) => { data.site.settings.receptorHeightMetres = 0; },
      (data) => { data.weather.model = { mode: "constant", constant: { windSpeedMetresPerSecond: 3, stabilityClass: "E", mixingHeightMetres: 140 } }; },
    ];
    for (const change of changes) {
      const data = complete();
      change(data);
      expect(rcRunInputsKey(data, boundary)).not.toBe(key);
    }
    expect(rcRunInputsKey(complete(), { ...boundary, statistics: { ...boundary.statistics, percentiles: [99] } })).not.toBe(key);
    expect(rcRunInputsKey(complete(), { ...boundary, window: { seconds: 3600, start: "RELEASE_ONSET" } })).not.toBe(key);
  });
});

describe("Inputs that changed after an OpenRC run", () => {
  it("compares the key of the run copy with the key of the workbook", () => {
    const data = complete(), snapshot = snapshotOf(data);
    expect(rcRunInputsChanged(snapshot, "RCM-01", data)).toBe(false);
    data.site.settings.boundaryDistanceMetres = 800;
    expect(rcRunInputsChanged(snapshot, "RCM-01", data)).toBe(true);
    expect(rcRunInputsChanged(snapshot, "RCM-02", data)).toBe(false);
  });

  it("counts a removed metric and a missing copy as changed", () => {
    const data = complete(), snapshot = snapshotOf(data);
    data.metrics = [data.metrics[1]];
    expect(rcRunInputsChanged(snapshot, "RCM-01", data)).toBe(true);
    expect(rcRunInputsChanged(undefined, "RCM-02", data)).toBe(true);
  });

  it("reads the revision numbers and the metric of a copy from before the keys", () => {
    const data = complete(), snapshot = snapshotOf(data);
    const older: RcCaseSnapshot = { ...snapshot, versions: "1,1,1,1", metrics: snapshot.metrics?.map((metric) => ({ ...metric, inputKey: undefined })) };
    expect(rcRunInputsChanged(older, "RCM-01", data)).toBe(false);
    data.weather.revision = 2;
    expect(rcRunInputsChanged(older, "RCM-01", data)).toBe(true);
    const metric = complete();
    metric.metrics[0].statistics.percentiles = [99];
    expect(rcRunInputsChanged(older, "RCM-01", metric)).toBe(true);
  });
});
