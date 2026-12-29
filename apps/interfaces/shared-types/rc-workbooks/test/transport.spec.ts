import { readFileSync } from "fs";
import { resolve } from "path";
import { parseRcSource } from "../source-term-parser";
import type { RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { RcTransportInputs, RcTransportSettings } from "interfaces-mef-types/rc/transport";
import { RcTransportInputsSchema, RcTransportSettingsSchema } from "interfaces-mef-types/zod/rc/transport";
import { parseRcDeposition } from "../transport-parser";
import { decayModeNames, decayModes, depositionMatchesSource, fileGroupVelocities, groupVelocity, groupVelocityCount, groupsWithoutVelocity, nobleGasGroup, transportCategory, transportSettings, velocityText } from "../transport";
const fixture = (name: string) => readFileSync(resolve(__dirname, "fixtures", name), "utf8");
const mel = fixture("MelMACCS-published-source-term.inp");
describe("Published transport input files", () => {
  it("reads the MelMACCS bin velocities, fractions and flags and gives one velocity for each group that deposits", () => {
    const data = parseRcDeposition(mel), source = parseRcSource(mel), velocities = fileGroupVelocities(source, data);
    expect(data.velocities).toHaveLength(10); expect(data.groups).toHaveLength(10);
    expect(data.velocities[0]).toBe(0.00078771);
    expect(data.groups[0]).toMatchObject({ name: "Xe", wet: false, dry: false });
    expect(data.groups[1].fractions.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
    expect(velocities.map(entry => entry.name)).toEqual(["Cs", "Ba", "I", "Te", "Ru", "Mo", "Ce", "La", "U"]);
    expect(velocities[0].groupId).toBe(2);
    expect(velocities[0].velocity).toBeCloseTo(data.groups[1].fractions.reduce((sum, fraction, index) => sum + fraction * data.velocities[index], 0));
    expect(RcTransportSettingsSchema.safeParse({ decayMode: "parent", groupVelocities: velocities }).success).toBe(true);
    expect(depositionMatchesSource(data, source)).toBe(true);
    source.groups[1].name = "Changed";
    expect(depositionMatchesSource(data, source)).toBe(false);
  });
  it("rejects inconsistent bin counts, missing fractions, duplicates and unknown groups", () => {
    expect(() => parseRcDeposition(mel.replace(/DDNPSGRP001\s+10/, "DDNPSGRP001 9"))).toThrow();
    expect(() => parseRcDeposition(mel.replace(/^RDPSDIST002.*\r?\n/m, ""))).toThrow();
    expect(() => parseRcDeposition(mel + "\nDDVDEPOS001 1")).toThrow("Duplicate");
    expect(() => parseRcDeposition(mel + "\nRDPSDIST099 1")).toThrow("unknown");
  });
});

describe("Deposition velocities of the chemical groups", () => {
  const source: RcSourceTermValues = {
    groups: [{ id: 1, name: "Noble gases" }, { id: 2, name: "Cesium" }, { id: 3, name: "Iodine" }, { id: 4, name: "Spare" }],
    inventory: [{ name: "Xe-133", activityBq: 1, group: 1 }, { name: "KR85M", activityBq: 1, group: 1 }, { name: "Cs-137", activityBq: 1, group: 2 }, { name: "131I", activityBq: 1, group: 3 }],
    releases: [],
  };
  const settings: RcTransportSettings = { decayMode: "ingrowth", groupVelocities: [{ groupId: 1, name: "Noble gases", velocity: 9 }, { groupId: 2, name: "Cesium", velocity: 0.006 }, { groupId: 3, name: "Old name", velocity: 0.002 }] };
  it("finds a noble gas group from the element of each radionuclide", () => {
    expect(source.groups.map(group => nobleGasGroup(source, group.id))).toEqual([true, false, false, false]);
    expect(nobleGasGroup({ ...source, inventory: [...source.inventory, { name: "Rb-88", activityBq: 1, group: 1 }] }, 1)).toBe(false);
    expect(nobleGasGroup({ ...source, inventory: [{ name: "135Xe", activityBq: 1, group: 1 }] }, 1)).toBe(true);
  });
  it("gives 0 for a noble gas group and the saved value only for a group with the same number and name", () => {
    expect(source.groups.map(group => groupVelocity(source, settings, group))).toEqual([0, 0.006, undefined, undefined]);
    expect(groupVelocityCount(source, settings)).toBe(2);
  });
  it("lists only the groups that hold a radionuclide and have no velocity", () => {
    expect(groupsWithoutVelocity(source, settings)).toEqual(["Iodine"]);
    expect(groupsWithoutVelocity(source, { ...settings, groupVelocities: [...settings.groupVelocities, { groupId: 3, name: "Iodine", velocity: 0 }] })).toEqual([]);
    expect(groupsWithoutVelocity(source, transportSettings(undefined))).toEqual(["Cesium", "Iodine"]);
  });
  it("gives 0 to a group whose dry deposition the file turns off and no value to a group the file cannot supply", () => {
    const data = { velocities: [0.001, 0.01], groups: [{ id: 1, name: "Noble gases", fractions: [0, 1] }, { id: 2, name: "Cesium", fractions: [0.5, 0.5], wet: true, dry: true },
      { id: 3, name: "Iodine", fractions: [0, 1], wet: false, dry: false }, { id: 4, name: "Spare", fractions: [1] }] };
    expect(fileGroupVelocities(source, data)).toEqual([{ groupId: 2, name: "Cesium", velocity: 0.0055 }, { groupId: 3, name: "Iodine", velocity: 0 }]);
  });
  it("reads the settings of one release category and uses the parent nuclides until a decay option is saved", () => {
    const inputs: RcTransportInputs = { revision: 3, categories: [{ categoryId: "RC-1", settings }, { categoryId: "RC-2" }] };
    expect(transportSettings(transportCategory(inputs, "RC-1"))).toBe(settings);
    expect(transportSettings(transportCategory(inputs, "RC-2"))).toEqual({ decayMode: "parent", groupVelocities: [] });
    expect(transportCategory(undefined, "RC-1")).toBeUndefined();
    expect(decayModes.map(mode => decayModeNames[mode])).toEqual(["Parent nuclides only", "Parent and daughter nuclides"]);
  });
  it("shows at most 8 decimal digits and keeps the exponent form of a very small value", () => {
    expect(velocityText(undefined)).toBe("");
    expect(velocityText(0)).toBe("0");
    expect(velocityText(0.003)).toBe("0.003");
    expect(velocityText(0.123456789012)).toBe("0.12345679");
    expect(velocityText(1e-10)).toBe("1e-10");
  });
  it("accepts a velocity from 0 to 10 m/s and one velocity for each group", () => {
    const parse = (groupVelocities: RcTransportSettings["groupVelocities"]): boolean => RcTransportSettingsSchema.safeParse({ decayMode: "parent", groupVelocities }).success;
    expect(parse([{ groupId: 2, name: "Cesium", velocity: 0 }, { groupId: 3, name: "Iodine", velocity: 10 }])).toBe(true);
    expect(parse([{ groupId: 2, name: "Cesium", velocity: -0.001 }])).toBe(false);
    expect(parse([{ groupId: 2, name: "Cesium", velocity: 10.5 }])).toBe(false);
    expect(parse([{ groupId: 2, name: "Cesium", velocity: 0.1 }, { groupId: 2, name: "Cesium", velocity: 0.2 }])).toBe(false);
    expect(RcTransportInputsSchema.safeParse({ revision: 1, categories: [{ categoryId: "RC-1" }, { categoryId: "RC-1" }] }).success).toBe(false);
  });
});
