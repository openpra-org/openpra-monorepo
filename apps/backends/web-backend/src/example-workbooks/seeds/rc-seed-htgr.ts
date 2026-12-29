import {
  type RadiologicalConsequenceAnalysis,
  type ReleaseCategoryInputs,
  type ReleaseCharacteristics,
  type ProtectiveActionAnalysis,
  type MeteorologicalDataAnalysis,
  type AtmosphericDispersionAnalysis,
  type ConsequenceQuantificationAnalysis,
  type RcDocumentation,
  RC_SR_CATALOG,
} from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { TechnicalElementTypes } from "interfaces-mef-types/technical-element";
import { rcSourceTermFromMs } from "interfaces-shared-types/rc-workbooks/ms-source-term";
import { withSourceTermSummary } from "interfaces-shared-types/rc-workbooks/source-term-summary";
import { rcSavedForm, rcSourceFingerprint, type RcLinkedData } from "interfaces-shared-types/rc-workbooks/linked-data";
import { MS_ANALYSIS_HTGR } from "./ms-seed-htgr";
import { ES_ANALYSIS_HTGR } from "./es-seed-htgr";
import { nobleGasGroup } from "interfaces-shared-types/rc-workbooks/transport";
import type { RcTransportSettings } from "interfaces-mef-types/rc/transport";
import { type SRReference, type SRConformance, type SRStatus } from "interfaces-mef-types/core/pra-common";

const NOW = "2026-06-16T12:00:00.000Z";
const CREATED = "2026-06-08T09:00:00.000Z";

function srs(...codes: string[]): SRReference[] {
  return codes.map((code) => {
    const dash = code.indexOf("-");
    return { sr: code, hlr: code.charAt(dash + 1) as SRReference["hlr"] };
  });
}

const WARN_SRS = new Set<string>(["RCPA-A5", "RCME-A1", "RCAD-B2", "RCQ-B2"]);

const SR_EVIDENCE: Record<string, string> = {
  "RCRE-A1": "A bounding site is described and justified to bound every candidate site in the PRA scope.",
  "RCRE-A2": "The nine consequence inputs are extracted per release category from the MS source-term table.",
  "RCRE-A3": "The category definitions and the source-term parameters are reviewed against the input list.",
  "RCRE-B1": "The consequence metric set comes from the intended application through RI-A1.",
  "RCRE-B2": "The degree of evaluation is declared aspect by aspect for the four downstream sub-elements.",
  "RCPA-A1": "Five protective actions are listed, each included with a one-line basis.",
  "RCPA-A4": "Two cohorts split the compliers from the non-compliers at CC-II.",
  "RCPA-A5": "The non-compliance fraction is sourced to evacuation studies, with the sourcing under review.",
  "RCPA-A9": "The evacuation delay is built as the six-link notification-to-departure chain.",
  "RCPA-A11": "The speeds, the delays and the shelter availability are adjusted for the hazard group.",
  "RCME-A1": "The hourly site data is compiled, with the bounding-site representativeness under review.",
  "RCME-A3": "The data recovery is 93 percent, above the ninety percent floor, with the substitution reviewed.",
  "RCAD-B2": "The weather sample shifts the mean by 6 percent, with the mean-shift check being documented.",
  "RCAD-C2": "No credit is taken for plume rise, since the low-energy release stays at ground level.",
  "RCAD-E7": "The conservatism direction of the deposition simplifications is demonstrated per aspect.",
  "RCQ-A3": "The event sequence families and their radiological consequences are compiled family by family.",
  "RCQ-B2": "The results are confirmed against the dose-distance trends, with the confirmation being recorded.",
  "RCQ-B3": "The risk-significant contributors are identified per HLR-RI-B.",
  "RCQ-C2": "The uncertainty is propagated with the phenomena dependencies accounted for.",
};

const SUB_ELEMENT_PATH: Record<string, string> = {
  RCRE: "releaseCategoryToConsequence",
  RCPA: "protectiveActionParameters",
  RCME: "meteorologicalData",
  RCAD: "atmosphericTransportAndDispersion",
  RCQ: "consequenceQuantification",
};

const conformanceMatrix: SRConformance[] = Object.keys(RC_SR_CATALOG).flatMap((code) => {
  const meta = RC_SR_CATALOG[code];
  const status: SRStatus = WARN_SRS.has(code) ? "PARTIAL" : "MET";
  const evidence = SR_EVIDENCE[code] ?? "Addressed in the radiological consequence analysis.";
  return (["CC-I", "CC-II"] as const).map((capabilityCategory) => ({
    sr: code,
    hlr: meta.hlr,
    capabilityCategory,
    applicableToStage: meta.stages,
    status,
    satisfiedByElementPaths: [SUB_ELEMENT_PATH[meta.subElement] ?? "documentation"],
    evidence,
  }));
});

const MS_INVENTORY_IDS = ["SRC-H1", "SRC-H2"];
const RC_LINKS_HTGR = { ES: "example-es-htgr", MS: "example-ms-htgr" };

function msCategory(releaseCategory: string, sourceTermDefinitionRef: string, releaseCharacteristics: ReleaseCharacteristics): ReleaseCategoryInputs {
  const definition = MS_ANALYSIS_HTGR.sourceTermDefinitions.find((entry) => entry.uuid === sourceTermDefinitionRef)!;
  const converted = rcSourceTermFromMs(definition, MS_ANALYSIS_HTGR.sourceInventories.filter((entry) => MS_INVENTORY_IDS.includes(entry.uuid)));
  if (!converted.values || converted.issues.length) throw new Error(`HTGR ${releaseCategory} source term: ${converted.issues.join(" ")}`);
  return withSourceTermSummary({
    releaseCategory,
    sourceTermDefinitionRef,
    sourceTerm: { revision: rcSourceFingerprint(converted.values), values: converted.values, msSource: { workbookId: RC_LINKS_HTGR.MS, sourceTermId: sourceTermDefinitionRef, inventoryIds: MS_INVENTORY_IDS } },
    eventSequenceFamilyReferences: ES_ANALYSIS_HTGR.eventSequenceFamilies
      .filter((family) => family.releaseCategoryIds?.includes(releaseCategory) === true)
      .map((family) => ({ referenceType: "EVENT_SEQUENCE_FAMILY" as const, workbookId: RC_LINKS_HTGR.ES, entityId: family.uuid })),
    releaseCharacteristics,
  });
}

const releaseCategoryInputs: ReleaseCategoryInputs[] = [
  msCategory("RC-1", "ST-3", {
    importantRadionuclides: ["Xe-133", "Kr-85", "H-3", "I-131", "Cs-137", "Cs-134", "Ag-110m", "Te-132", "Sb-127", "Sr-90", "Ba-140", "Ru-103", "Ru-106", "Ce-144", "La-140", "Pu-239", "Pu-241"],
    importantRadionuclidesJustification: "The coated-particle retention holds the refractory species, so the unfiltered release is led by the noble gases and tritium for cloudshine, the residual iodine for the thyroid intake, and the silver, cesium and strontium carried on the graphite dust.",
    warningTime: 6,
    warningTimeDescription: "About 6 hours from the general emergency declaration to the significant release, from the slow conduction cooldown.",
    hazardsImpactingProtectiveActions: "The slow heat-up gives a long warning time and leaves the road network and shelters intact in the internal-event group.",
    releaseEnergy: 0.5,
    releaseEnergyDescription: "0.5 MW thermal, insufficient for a credited plume rise, so the release is treated at ground level.",
    releasedParticleSize: 4,
    releasedParticleSizeDescription: "Graphite-dust dominated, coarser than a fuel aerosol, with the mode near 4 microns AMAD and a coarse tail to 30 microns.",
    releaseUncertainties: "The release fractions carry the MS-D4 propagated distribution, dominated by the particle-failure-fraction and the dust-liftoff uncertainty.",
  }),
  msCategory("RC-2", "ST-2", {
    importantRadionuclides: ["Xe-133", "Kr-85", "H-3", "I-131", "Cs-137", "Cs-134", "Ag-110m"],
    importantRadionuclidesJustification: "The building filtration removes the coarse graphite dust, so the filtered release is dominated by the noble gases, the tritium and the penetrating sub-micron fraction of the iodine and cesium.",
    warningTime: 24,
    warningTimeDescription: "About 24 hours from the declaration to the delayed filtered release, from the slow passive heat-up.",
    hazardsImpactingProtectiveActions: "The delayed release leaves the road network and shelters intact, so the full protective-action credit applies.",
    releaseEnergy: 0.05,
    releaseEnergyDescription: "0.05 MW thermal, ground level, no credited plume rise.",
    releasedParticleSize: 0.5,
    releasedParticleSizeDescription: "Sub-micron to few-micron penetrating fraction after the building filtration removes the coarse dust.",
    releaseUncertainties: "The release fractions carry the MS-D4 propagated distribution, dominated by the building filtration efficiency.",
  }),
  msCategory("RC-3", "ST-1", {
    importantRadionuclides: ["Xe-133", "H-3"],
    importantRadionuclidesJustification: "The intact-building design-leakage release is noble gas and tritium only, so only the cloudshine and the tritium inhalation carry any dose.",
    warningTimeDescription: "The release stays below the protective-action threshold, so no warning time is credited.",
    hazardsImpactingProtectiveActions: "No protective action is triggered by the design-leakage release.",
    releaseEnergyDescription: "Negligible, treated as a ground-level release.",
    releasedParticleSizeDescription: "No particulate, noble gas and tritium only.",
    releaseUncertainties: "The release is characterized per MS-D2 against the building leak-rate range.",
  }),
];

const SITE_RINGS_KM = [0.425, 2.034344, 6, 16.51844, 80];

function groupVelocities(category: ReleaseCategoryInputs): RcTransportSettings["groupVelocities"] {
  const values = category.sourceTerm!.values;
  return values.groups.filter((group) => !nobleGasGroup(values, group.id))
    .map((group) => ({ groupId: group.id, name: group.name, velocity: group.name === "H-3" ? 0 : 0.003 }));
}

const protectiveActionParameters: ProtectiveActionAnalysis = {
  siteAndReceptors: {
    revision: 1,
    settings: { boundaryDistanceMetres: 425, receptorHeightMetres: 1.5 },
    distancesMetres: SITE_RINGS_KM.map((ring) => Number((ring * 1000).toPrecision(12))),
  },
  modelUncertainty: { sources: [], assumptions: [], alternatives: [] },
  implementsSrs: srs("RCPA-A1", "RCPA-A2", "RCPA-A3", "RCPA-A4", "RCPA-A5", "RCPA-A6", "RCPA-A7", "RCPA-A8", "RCPA-A9", "RCPA-A10", "RCPA-A11", "RCPA-A12", "RCPA-B1", "RCPA-B2", "RCPA-B3", "RCPA-B4", "RCPA-B5", "RCPA-B6", "RCPA-B7", "RCPA-C1", "RCPA-C2", "RCPA-C3"),
};

const meteorologicalData: MeteorologicalDataAnalysis = {
  modelUncertainty: {
    sources: ["Weather-year representativeness"],
    assumptions: ["The selected year is a representative bounding set for the site."],
    alternatives: ["A multi-year composite weather set"],
  },
  implementsSrs: srs("RCME-A1", "RCME-A2", "RCME-A3", "RCME-A4", "RCME-A5", "RCME-A6", "RCME-A7", "RCME-A8", "RCME-A9", "RCME-A10", "RCME-B1", "RCME-B2", "RCME-B3"),
};

const atmosphericTransportAndDispersion: AtmosphericDispersionAnalysis = {
  transportInputs: {
    revision: 1,
    categories: releaseCategoryInputs.map((category) => ({ categoryId: category.releaseCategory, settings: { decayMode: "parent" as const, groupVelocities: groupVelocities(category) } })),
  },
  modelUncertainty: { sources: [], assumptions: [], alternatives: [] },
  implementsSrs: srs("RCAD-A1", "RCAD-A2", "RCAD-A3", "RCAD-A4", "RCAD-A5", "RCAD-A6", "RCAD-A7", "RCAD-A8", "RCAD-B1", "RCAD-B2", "RCAD-C1", "RCAD-C2", "RCAD-C3", "RCAD-C4", "RCAD-C5", "RCAD-C6", "RCAD-D1", "RCAD-D2", "RCAD-D3", "RCAD-D4", "RCAD-E1", "RCAD-E2", "RCAD-E3", "RCAD-E4", "RCAD-E5", "RCAD-E6", "RCAD-E7", "RCAD-F1", "RCAD-F2", "RCAD-F3"),
};

const consequenceQuantification: ConsequenceQuantificationAnalysis = {
  consequenceCodesUsed: [
    { code: "Consequence pipeline code", benchmarkBasis: "Benchmarked against a hand Gaussian-plume calculation for the simple cases and cross-checked against an independent Lagrangian puff model." },
    { code: "Weather-sampling driver", benchmarkBasis: "Validated to reproduce the full-year mean dispersion factor within ten percent." },
  ],
  modelAndCodeLimitations: [
    { code: "Consequence pipeline code", feature: "Plume-duration regime", limitation: "The segmented-plume model is bounded to the validated release-duration range of the 96-hour conduction cooldown." },
    { code: "Consequence pipeline code", feature: "Spatial limit", limitation: "The grid is bounded to the validated 80 km downwind distance." },
    { code: "Consequence pipeline code", feature: "Coarse-dust deposition", limitation: "The coarse graphite-dust deposition is bounded to the validated particle-size range." },
  ],
  eventSequenceConsequences: [],
  implementsSrs: srs("RCQ-A1", "RCQ-A2", "RCQ-A3", "RCQ-B1", "RCQ-B2", "RCQ-B3", "RCQ-C1", "RCQ-C2", "RCQ-D1", "RCQ-D2", "RCQ-D3"),
};

const documentation: RcDocumentation = {
  processDescription: "The source term is received per category, the site and the people are characterized, the plume is transported at ground level, and the dose is quantified per event sequence family, per ASME/ANS RA-S-1.4 HLR-RCRE through HLR-RCQ.",
  inputsDescription: "RC takes the source-term table from MS, the release-category definitions from ES, and the consequence metric from RI.",
  appliedMethods: "A segmented-plume dispersion calculation, stratified weather sampling and pathway dose integration with recognized dose-conversion libraries, each one an accepted way to do its sub-task.",
  resultsSummary: "",
  rcreProcess: "The nine consequence inputs are extracted per release category, the bounding site is described and justified, and the scoping declaration covers the four downstream sub-elements.",
  rcpaProcess: "Five receptor distances from 425 m to 80 km. The EAB distance is 425 m and the receptor height is 1.5 m above ground.",
  rcpaModelUncertaintySources: "The non-compliance fraction and the bounding road-network model are the leading protective-action model uncertainties.",
  rcpaBoundingSiteDocumentation: "The population, the land use and the road network are bounding assumptions, logged for closure at site selection.",
  rcmeProcess: "The hourly weather year is compiled from the onsite tower at 93 percent recovery, with the delta-T stability classification and the substitution reviewed by a qualified meteorologist.",
  rcmeModelUncertaintySources: "The weather-year representativeness is the leading meteorology model uncertainty.",
  rcmeBoundingSiteDocumentation: "The weather year is a bounding representative set until the selected-site tower data replaces it.",
  rcadProcess: "The noble gases deposit at 0 m/s. Tritium also deposits at 0 m/s because the MS source term releases it as tritiated gas. The other chemical groups use the OpenRC default of 0.003 m/s from Etter (2026), printed p. 82. Radioactive decay covers the parent nuclides only.",
  rcadModelUncertaintySources: "The coarse-dust dry-deposition velocity and the wet-deposition washout model are the leading dispersion model uncertainties.",
  rcadBoundingSiteDocumentation: "The flat-earth dispersion is bounded to the inland bounding site.",
  rcqProcess: "The benchmarked codes quantify the consequence per family, the output is reviewed for errors and silent zeros, and the risk-significant contributors are identified per HLR-RI-B.",
  rcqModelUncertaintySources: "The model uncertainties from every sub-element funnel into the consequence distribution, propagated with the phenomena dependencies.",
  rcqLimitations: "The flat-earth dispersion and the bounding-site demographics bound the quantification until the site is selected.",
  praTaskInterfaces: "RC takes the source term from MS, the categories from ES and the metric from RI, and it delivers the family-by-family consequence table that Risk Integration pairs with the ESQ frequency to close the risk equation.",
  implementsSrs: srs("RCPA-C3", "RCME-B3", "RCAD-F3", "RCQ-D1", "RCQ-D2", "RCQ-D3"),
};

const BASE_ANALYSIS: RadiologicalConsequenceAnalysis = {
  uuid: "rc-generic-2",
  name: "RC Workbook 1",
  type: TechnicalElementTypes.CONSEQUENCE_ANALYSIS,
  version: "1",
  created: CREATED,
  modified: NOW,
  owner: "praman",
  workflowState: "DRAFT",
  workflowHistory: [{ state: "DRAFT", enteredAt: CREATED, actor: "praman" }],
  capabilityCategory: "CC-II",
  plantStage: "PRE_OPERATIONAL",
  linkedWorkbooks: RC_LINKS_HTGR,
  metadata: {
    versionInfo: { version: "1", lastUpdated: NOW, schemaVersion: "0.0.1" },
    analysisDate: NOW,
    analysts: ["praman", "smarchetti", "dokoye"],
    reviewers: [
      { id: "rev-1", name: "Dr. Hossein Ardakani", role: "INTERNAL_REVIEWER", title: "Lead Technical Reviewer", organization: "Nuclear Safety Associates" },
      { id: "rev-2", name: "Priya Raman", role: "INTERNAL_REVIEWER", title: "Independent Reviewer, also Source Term reviewer", organization: "Nuclear Safety Associates" },
      { id: "rev-3", name: "Marcus Feld", role: "INTERNAL_REVIEWER", title: "Independent Reviewer, also Risk Integration reviewer", organization: "Nuclear Safety Associates" },
      { id: "ewhitmore", name: "Dr. Elaine Whitmore", role: "INTERNAL_APPROVER", title: "PRA Technical Authority", organization: "Generic Atomics" },
    ],
    scope: "Radiological consequence analysis for the Generic-2 prismatic high-temperature gas-cooled reactor, computing what the release does to the world, the dose and the land, per event sequence family.",
    limitations: ["Bounding site: the population, the road network and the weather year are bounding assumptions, logged for closure at site selection."],
    lastModifiedDate: NOW,
    lastModifiedBy: "praman",
  },
  conformanceMatrix,
  internalReviewComments: {
    openCount: 4,
    resolvedCount: 1,
    comments: [
      { uuid: "rcc-1", authorRole: "INTERNAL_REVIEWER", authorId: "rev-2", createdAt: "2026-06-12T09:14:00.000Z", associatedSr: "RCRE-A3", text: "The handoff lists the nine inputs for RC-1, so RCRE-A3 needs the traceability to the MS source-term table shown, including the tritium and the silver, to confirm no input is missing.", severity: "MAJOR", resolved: false },
      { uuid: "rcc-2", authorRole: "INTERNAL_REVIEWER", authorId: "rev-1", createdAt: "2026-06-12T10:30:00.000Z", associatedSr: "RCAD-B2", text: "The weather sample is in place, but RCAD-B2 needs the mean-shift check shown to confirm the sample does not bias the consequence mean.", severity: "MAJOR", resolved: false },
      { uuid: "rcc-3", authorRole: "INTERNAL_REVIEWER", authorId: "rev-1", createdAt: "2026-06-13T14:05:00.000Z", associatedSr: "RCPA-A5", text: "The cohorts split compliers from refusers, so RCPA-A5 needs the non-compliance fraction sourced to an evacuation study, not assumed.", severity: "MINOR", resolved: false },
      { uuid: "rcc-4", authorRole: "INTERNAL_REVIEWER", authorId: "rev-2", createdAt: "2026-06-13T15:20:00.000Z", associatedSr: "RCAD-C2", text: "No plume rise is credited, since the low-energy release stays at ground level.", severity: "OBSERVATION", resolved: true, resolution: "No change required, the ground-level release basis is recorded in the plume-rise treatment.", resolvedAt: "2026-06-13T16:30:00.000Z", resolvedBy: "rev-2" },
      { uuid: "rcc-5", authorRole: "INTERNAL_REVIEWER", authorId: "rev-3", createdAt: "2026-06-13T16:00:00.000Z", associatedSr: "RCQ-C2", text: "The propagation samples the particle failure and the dust liftoff together, so RCQ-C2 needs the phenomena dependency shown so the correlation is auditable for RI.", severity: "MINOR", resolved: false },
    ],
  },
  activePeerReviewIds: [],
  activeAuditIds: [],
  praScope: "Full-scope radiological consequence analysis for the Generic-2 HTGR, bounding site, capability category CC-II.",
  scope: {
    metrics: [
      {
        id: "RCM-01",
        name: "Individual dose at boundary",
        quantity: "INDIVIDUAL_DOSE",
        receptor: { kind: "EAB_MAXIMUM" },
        window: { seconds: 2592000, start: "RELEASE_ONSET" },
        protectiveActionsCredited: false,
        statistics: { mean: true, percentiles: [5, 50, 95], exceedanceThresholds: [0.001] },
        criterion: "Plotted with its frequency against the NEI 18-04 F-C Target, using the mean and the 5th to 95th percentile range. The LBE is risk significant when its 95th percentile dose exceeds 2.5 mrem and lies within 1% of the target. The chance of exceeding 100 mrem feeds the cumulative target of 1 per plant-year.",
        basis: "NEI 18-04 Rev. 1, Section 3.2.1 and Figure 3-1 (dose at the EAB for the 30 days after release onset), Section 3.2.2 (mean dose against the target), Section 3.3.5 (5th and 95th percentiles, cumulative targets, 2.5 mrem floor). The EAB of this bounding site is at 425 m.",
      },
    ],
    protectiveActionsModellingDegree: "Evacuation, sheltering, relocation and interdiction are modeled with multiple cohorts and the EPA protective-action guides.",
    meteorologyModellingDegree: "A representative weather year is compiled from the onsite tower with the delta-T stability classification.",
    atmosphericDispersionModellingDegree: "A ground-level segmented-plume model is run over the sampled weather year on a two-dimensional grid.",
    implementsSrs: srs("RCRE-B1", "RCRE-B2"),
  },
  releaseCategoryToConsequence: {
    releaseCategoryInputs,
    releaseCategoryAndSourceTermReviewed: true,
    reviewBasis: "The category definitions and the source-term parameters are reviewed against the nine-input list, traceable to the MS source-term table, including the tritium and the silver species.",
    implementsSrs: srs("RCRE-A1", "RCRE-A2", "RCRE-A3", "RCRE-C1"),
  },
  protectiveActionParameters,
  meteorologicalData,
  atmosphericTransportAndDispersion,
  consequenceQuantification,
  modelUncertainty: {
    uuid: "rc-mu-2",
    name: "RC model uncertainty documentation",
    uncertaintySources: [
      { source: "Coarse-dust dry-deposition velocity", impact: "Trades the near-field groundshine against the far-field concentration." },
      { source: "Non-compliance fraction", impact: "Combines with the long warning time to move the early dose." },
    ],
    relatedAssumptions: [],
    reasonableAlternatives: [],
  },
  documentation,
  configurationControlRecordId: "cc-2026.05.20-001",
  exampleDocuments: [
    { id: "RC-DOC-01", name: "EPA Protective Action Guides Manual", kind: "doc", sizeLabel: "EPA", uploadedLabel: "EPA-400/R-17/001", extracted: "Early-phase evacuation, intermediate-phase relocation and food-pathway dose thresholds behind the protective-action analysis", linked: 4, url: "/api/example-documents/rc/epa-pag" },
    { id: "RC-DOC-02", name: "Meteorological Monitoring Programs for Nuclear Power Plants", kind: "doc", sizeLabel: "NRC", uploadedLabel: "Regulatory Guide 1.23", extracted: "Tower heights, delta-T stability classification and 90 percent data recovery behind the meteorology", linked: 3, url: "/api/example-documents/rc/rg-123" },
    { id: "RC-DOC-03", name: "MACCS Best Practices for Consequence Analysis", kind: "doc", sizeLabel: "SAND", uploadedLabel: "NUREG/CR-7009", extracted: "Deposition velocities, washout coefficients, weather sampling and shielding factors behind the dispersion and dosimetry", linked: 5, url: "/api/example-documents/rc/maccs-best-practices" },
    { id: "RC-DOC-04", name: "HTGR Mechanistic Source Term and Dose Basis", kind: "doc", sizeLabel: "INL", uploadedLabel: "INL/EXT-11-21270", extracted: "The coated-particle release fractions, the graphite dust and the tritium behind the source-term handoff", linked: 3, url: "/api/example-documents/rc/htgr-source-term" },
    { id: "RC-DOC-05", name: "Risk-Informed Performance-Based Guidance for Non-Light-Water Reactor PRA", kind: "doc", sizeLabel: "NEI", uploadedLabel: "NEI 18-04", extracted: "The frequency-consequence target and the quantitative health objectives behind the metric selection", linked: 2, url: "/api/example-documents/rc/nei-18-04" },
  ],
  newlyDevelopedMethodIds: ["NM-091", "NM-094", "NM-097"],
};

export const RC_LINKED_HTGR: RcLinkedData = {
  es: { workbookId: RC_LINKS_HTGR.ES, analysis: ES_ANALYSIS_HTGR },
  ms: { workbookId: RC_LINKS_HTGR.MS, analysis: MS_ANALYSIS_HTGR },
};

export const RC_ANALYSIS_HTGR: RadiologicalConsequenceAnalysis = rcSavedForm(BASE_ANALYSIS, RC_LINKED_HTGR);
