import { createHash } from "crypto";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { RadiologicalConsequenceAnalysisSchema } from "interfaces-mef-types/zod/rc/radiological-consequence-analysis";
import type { RcSourceTerm } from "interfaces-mef-types/rc/source-term";
import type { RcConsequenceMetric } from "interfaces-mef-types/rc/metrics";
import { decodeRcText, parseRcSource } from "interfaces-shared-types/rc-workbooks/source-term-parser";
import { withSourceTermSummary } from "interfaces-shared-types/rc-workbooks/source-term-summary";
import { parseRcReceptorDistances } from "interfaces-shared-types/rc-workbooks/site-receptor-parser";
import { parseRcWeather } from "interfaces-shared-types/rc-workbooks/weather-parser";
import { defaultWeatherModel } from "interfaces-shared-types/rc-workbooks/weather-trials";
import { parseRcDeposition } from "interfaces-shared-types/rc-workbooks/transport-parser";
import { fileGroupVelocities } from "interfaces-shared-types/rc-workbooks/transport";
import { createBlankRc } from "../../rc-workbooks/blank-rc";

export const RC_PUBLISHED_ID = "published-rc-inputs";
export const RC_PUBLISHED_SLUG = "rc-published-inputs";
export const RC_PUBLISHED_LABEL = "RC example";
export const RC_PUBLISHED_CATEGORY = "MELMACCS-APP-C";
export const RC_PUBLISHED_DATE = "2026-09-12T00:00:00.000Z";
const PUBLISHED_METRICS: RcConsequenceMetric[] = [
  {
    id: "RCM-01",
    name: "30-day dose at the EAB",
    quantity: "INDIVIDUAL_DOSE",
    receptor: { kind: "EAB_MAXIMUM" },
    window: { seconds: 2592000, start: "PLUME_ARRIVAL" },
    protectiveActionsCredited: false,
    statistics: { mean: true, percentiles: [5, 50, 95], exceedanceThresholds: [0.001] },
    criterion: "Plotted with its frequency against the NEI 18-04 F-C Target, using the mean and the 5th to 95th percentile range. The LBE is risk significant when its 95th percentile dose exceeds 2.5 mrem and lies within 1% of the target. The chance of exceeding 100 mrem feeds the cumulative target of 1 per plant-year.",
    basis: "Etter (2026), printed pp. 42 and 46 to 48: early phase of 2,592,000 s and the peak projected 30-day TEDE on the EAB ring, with the mean and percentiles over the weather trials. NEI 18-04 Rev. 1, Section 3.2.1. The thesis window counts from plume arrival. NEI 18-04 counts from release onset, which differs by the plume travel time to the EAB.",
  },
  {
    id: "RCM-02",
    name: "96-hour dose by distance",
    quantity: "INDIVIDUAL_DOSE",
    receptor: { kind: "DISTANCE_PROFILE" },
    window: { seconds: 345600, start: "PLUME_ARRIVAL" },
    protectiveActionsCredited: false,
    statistics: { mean: true, percentiles: [50, 95], exceedanceThresholds: [0.01] },
    criterion: "The plume exposure pathway EPZ covers the area where this dose can exceed 10 mSv (1 rem). Outside the EPZ, design-basis accidents and most release sequences must stay below 1 rem. Etter (2026) takes the first distance where the 95th percentile falls below 1 rem.",
    basis: "Etter (2026), printed pp. 47, 48, 70 and 71: 96-hour TEDE by radial interval, with the first interval where the 95th percentile falls below 1 rem reported as an upper bound. 10 CFR 50.160. RG 1.242 Rev. 0, Appendix A: A-2(e) and A-3.5 to A-3.7.",
  },
];

export const RC_PUBLISHED_SOURCES = {
  melmaccs: "https://maccs.sandia.gov/docs/MelMACCS%20Documents/MELMACCS_Users_Guide_4.0.0_SAND2022-13278_Update.pdf",
  site: "https://www.nrc.gov/docs/ML2520/ML25203A330.pdf",
};
export const RC_PUBLISHED_FILES = [
  { filename: "MelMACCS-published-source-term.inp", kind: "source", source: RC_PUBLISHED_SOURCES.melmaccs, location: "Appendix C, printed pp. 75–85", method: "Published source-term and deposition cards; PDF wrapping joined. All numeric values retained." },
  { filename: "SecPop-Noah-published-site-excerpt.txt", kind: "site", source: RC_PUBLISHED_SOURCES.site, location: "Appendix B.6, printed p. 76", method: "Published abridged site file; ellipses retained. Full radial distances, incomplete population and economic arrays." },
  { filename: "MacMetGen-Noah-published-day.MET", kind: "weather", source: RC_PUBLISHED_SOURCES.site, location: "Appendix B.4, printed p. 73", method: "Published 24-hour excerpt; original fixed-column values retained. Not a full annual series." },
] as const;

/** Only bundled, allowlisted published files can be loaded. Production copies this directory. */
export function readRcPublishedFile(filename: string): Buffer {
  if (!RC_PUBLISHED_FILES.some(f => f.filename === filename) && filename !== "sources.txt") throw new Error("Unknown published RC input");
  const candidates = [join(__dirname, "example-documents", "RC-Published-Inputs", filename), join(__dirname, "../../../example-documents/RC-Published-Inputs", filename), join(process.cwd(), "apps/backends/web-backend/example-documents/RC-Published-Inputs", filename), join(process.cwd(), "dist/apps/backends/web-backend/example-documents/RC-Published-Inputs", filename)];
  const path = candidates.find(existsSync);
  if (!path) throw new Error(`Published RC input asset is missing: ${filename}`);
  return readFileSync(path);
}
export function publishedRcFileMetadata(filename: string): NonNullable<RcSourceTerm["originalFile"]> {
  const bytes = readRcPublishedFile(filename), hex = createHash("sha256").update(`rc-published:${filename}`).digest("hex");
  return { documentId: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`, filename,
    sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length, uploadedAt: RC_PUBLISHED_DATE };
}
export function createPublishedRcSeed() {
  const text = (name: string) => decodeRcText(readRcPublishedFile(name)), file = publishedRcFileMetadata;
  const rc = createBlankRc(RC_PUBLISHED_LABEL, RC_PUBLISHED_LABEL);
  rc.uuid = RC_PUBLISHED_SLUG; rc.created = RC_PUBLISHED_DATE; rc.modified = RC_PUBLISHED_DATE;
  rc.metadata.analysisDate = RC_PUBLISHED_DATE; rc.metadata.lastModifiedDate = RC_PUBLISHED_DATE; rc.metadata.versionInfo.lastUpdated = RC_PUBLISHED_DATE;
  rc.workflowHistory = [{ state: "DRAFT", enteredAt: RC_PUBLISHED_DATE, actor: RC_PUBLISHED_LABEL }];
  rc.modelUncertainty.uuid = "rc-published-input-uncertainty";
  const scope = "RC interface review using published input examples. The source term and the site/weather examples have separate origins; together they are not a validated accident calculation for one plant. Numeric inputs are traced to the files and sources below. No solver has been run for this example.";
  rc.metadata.scope = scope; rc.praScope = scope;
  rc.scope = { ...rc.scope, metrics: PUBLISHED_METRICS, protectiveActionsModellingDegree: "Receptor distances from the published SecPop site file", meteorologyModellingDegree: "24 published hourly records of one day", atmosphericDispersionModellingDegree: "Group deposition velocities from the published MelMACCS deposition cards and decay of the parent nuclides" };
  const source = { revision: 1, values: parseRcSource(text("MelMACCS-published-source-term.inp")), originalFile: file("MelMACCS-published-source-term.inp") };
  rc.releaseCategoryToConsequence.releaseCategoryInputs = [withSourceTermSummary({ releaseCategory: RC_PUBLISHED_CATEGORY, sourceTermDefinitionRef: "MelMACCS 4.0.0 User Guide · Appendix C", releaseCharacteristics: { releaseUncertainties: "Published sample output, not a reactor-specific mechanistic source-term claim. Release heights are explicitly zero in the original cards." }, sourceTerm: source })];
  rc.releaseCategoryToConsequence.reviewBasis = "Imported numeric values are published; expert review is pending.";
  rc.protectiveActionParameters.siteAndReceptors = { revision: 1, settings: {}, distancesMetres: parseRcReceptorDistances(text("SecPop-Noah-published-site-excerpt.txt")), siteFile: file("SecPop-Noah-published-site-excerpt.txt") };
  const weather = parseRcWeather(text("MacMetGen-Noah-published-day.MET"));
  rc.meteorologicalData.weatherInputs = { revision: 1, settings: {}, data: weather.data, model: defaultWeatherModel(weather.data), weatherFile: file("MacMetGen-Noah-published-day.MET") };
  const deposition = parseRcDeposition(text("MelMACCS-published-source-term.inp"));
  rc.atmosphericTransportAndDispersion.transportInputs = { revision: 1, categories: [{ categoryId: RC_PUBLISHED_CATEGORY,
    settings: { decayMode: "parent", groupVelocities: fileGroupVelocities(source.values, deposition) }, deposition: { file: file("MelMACCS-published-source-term.inp") } }] };
  rc.documentation = { ...rc.documentation, processDescription: scope, inputsDescription: RC_PUBLISHED_FILES.map(f => `${f.filename} — ${f.location}\n${f.source}\n${f.method}`).join("\n\n"), appliedMethods: "Existing file parsers preserve published quantities and original files. Activity: Bq; release timing: s; height: m.", resultsSummary: "Published numerical inputs and an input snapshot are supplied for interface review. Calculated-result records remain empty.",
    rcreProcess: "69 nuclides, 10 chemical groups, 8 release segments from MelMACCS Appendix C; all original numeric cards retained.", rcpaProcess: "14 receptor distances from the published radial bands of the SecPop site file. The published file states no EAB distance and no receptor height, so both remain unset.", rcmeProcess: "24 published hourly records of one day. The other days of the year are not in the publication excerpt.",
    rcadProcess: "Group deposition velocities are calculated from the published MelMACCS bin velocities and chemical-group fractions. The noble gas group deposits at 0 m/s. Radioactive decay covers the parent nuclides only.", rcqProcess: "Inspect inputs and original files, review unresolved choices, and inspect the immutable input snapshot. No synthetic returned output is seeded.", praTaskInterfaces: "This example is registered only for the Radiological Consequences workbook. No linked ES, MS, RI or other workbook is created." };
  rc.exampleDocuments = [{ id: "rc-published-input-sources", name: "RC example sources and expert review guide", kind: "doc", sizeLabel: "Source guide", uploadedLabel: "Bundled published example", extracted: scope, linked: 3, url: "/api/example-documents/rc/rc-published-input-sources" }];
  return RadiologicalConsequenceAnalysisSchema.parse(JSON.parse(JSON.stringify(rc)));
}
