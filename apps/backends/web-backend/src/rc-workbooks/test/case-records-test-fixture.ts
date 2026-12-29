import { readFileSync } from "fs";
import { resolve } from "path";
import { createHash } from "crypto";
import { parseRcSource } from "interfaces-shared-types/rc-workbooks/source-term-parser";
import { parseRcWeather } from "interfaces-shared-types/rc-workbooks/weather-parser";
import { defaultWeatherModel } from "interfaces-shared-types/rc-workbooks/weather-trials";
import { parseRcReceptorDistances } from "interfaces-shared-types/rc-workbooks/site-receptor-parser";
import { fileGroupVelocities } from "interfaces-shared-types/rc-workbooks/transport";
import { parseRcDeposition } from "interfaces-shared-types/rc-workbooks/transport-parser";
import type { createSourceTermTestApp } from "./source-term-test-app";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";

export async function seedRcCase(t: Awaited<ReturnType<typeof createSourceTermTestApp>>) {
  const fixture = (name: string) => readFileSync(resolve(__dirname, "../../../../../interfaces/shared-types/rc-workbooks/test/fixtures", name));
  const store = async (name: string, kind: "source" | "site" | "weather") => {
    const bytes = fixture(name), entry = await t.documents.upload("rc-test", { buffer: bytes, originalName: name, mimeType: "text/plain", size: bytes.length }, { username: "preparer" }, kind === "source", kind === "site", kind === "weather");
    return { documentId: entry.documentId, filename: name, size: bytes.length, uploadedAt: entry.uploadedAt, sha256: createHash("sha256").update(bytes).digest("hex") };
  };
  const source = parseRcSource(fixture("MelMACCS-published-source-term.inp").toString("utf8"));
  const deposition = parseRcDeposition(fixture("MelMACCS-published-source-term.inp").toString("utf8"));
  const distancesMetres = parseRcReceptorDistances(fixture("SecPop-Noah-published-site-excerpt.txt").toString("utf8"));
  const weather = parseRcWeather(fixture("MacMetGen-Noah-published-day.MET").toString("utf8"));
  const doc = await t.workbooks.findOne({ workbookId: "rc-test" }).exec(), mef = doc!.mef as RadiologicalConsequenceAnalysis;
  mef.releaseCategoryToConsequence.releaseCategoryInputs[0].sourceTerm = { revision: 1, values: source, originalFile: await store("MelMACCS-published-source-term.inp", "source") };
  mef.protectiveActionParameters.siteAndReceptors = { revision: 1, settings: { boundaryDistanceMetres: 746, receptorHeightMetres: 1.5 }, distancesMetres, siteFile: await store("SecPop-Noah-published-site-excerpt.txt", "site") };
  mef.meteorologicalData.weatherInputs = { revision: 1, settings: {}, data: weather.data,
    model: defaultWeatherModel(weather.data), weatherFile: await store("MacMetGen-Noah-published-day.MET", "weather") };
  mef.atmosphericTransportAndDispersion.transportInputs = { revision: 1, categories: [{ categoryId: "RC-1", settings: { decayMode: "parent", groupVelocities: fileGroupVelocities(source, deposition) } }] };
  mef.scope.metrics = [
    { id: "RCM-01", name: "Individual dose at boundary", quantity: "INDIVIDUAL_DOSE", receptor: { kind: "EAB_MAXIMUM" }, window: { seconds: 2592000, start: "RELEASE_ONSET" },
      protectiveActionsCredited: false, statistics: { mean: true, percentiles: [95], exceedanceThresholds: [] }, criterion: "Test criterion", basis: "Test basis" },
    { id: "RCM-02", name: "96-hour dose by distance", quantity: "INDIVIDUAL_DOSE", receptor: { kind: "DISTANCE_PROFILE" }, window: { seconds: 345600, start: "RELEASE_ONSET" },
      protectiveActionsCredited: false, statistics: { mean: true, percentiles: [], exceedanceThresholds: [] }, criterion: "Test criterion", basis: "Test basis" },
    { id: "RCM-03", name: "Population dose to 80 km", quantity: "POPULATION_DOSE", receptor: { kind: "WITHIN_RADIUS", radiusKm: 80 }, window: { seconds: 1577880000, start: "RELEASE_ONSET" },
      protectiveActionsCredited: true, statistics: { mean: true, percentiles: [], exceedanceThresholds: [] }, criterion: "Test criterion", basis: "Test basis" },
  ];
  await t.workbooks.updateOne({ workbookId: "rc-test" }, { $set: { mef: JSON.parse(JSON.stringify(mef)), __v: 1 } }).exec();
  return mef;
}
