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
import { MS_ANALYSIS } from "./ms-seed";
import { ES_ANALYSIS } from "./es-seed";
import { type SRReference, type SRConformance, type SRStatus } from "interfaces-mef-types/core/pra-common";

const NOW = "2026-06-04T12:00:00.000Z";
const CREATED = "2026-05-29T09:00:00.000Z";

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
  "RCPA-A11": "The speeds, the delays and the shelter availability are adjusted for the seismic hazard group.",
  "RCME-A1": "The hourly site data is compiled, with the bounding-site representativeness under review.",
  "RCME-A3": "The data recovery is 92 percent, above the ninety percent floor, with the substitution reviewed.",
  "RCAD-B2": "The weather sample shifts the mean by 7 percent, with the mean-shift check being documented.",
  "RCAD-C2": "No credit is taken for plume rise at CC-I, and the buoyancy algorithms earn it at CC-II.",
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

const MS_INVENTORY_IDS = ["SRC-1", "SRC-2"];
const RC_LINKS_SFR = { ES: "example-es-sfr", MS: "example-ms-sfr" };

function msCategory(releaseCategory: string, sourceTermDefinitionRef: string, releaseCharacteristics: ReleaseCharacteristics): ReleaseCategoryInputs {
  const definition = MS_ANALYSIS.sourceTermDefinitions.find((entry) => entry.uuid === sourceTermDefinitionRef)!;
  const converted = rcSourceTermFromMs(definition, MS_ANALYSIS.sourceInventories.filter((entry) => MS_INVENTORY_IDS.includes(entry.uuid)));
  if (!converted.values || converted.issues.length) throw new Error(`SFR ${releaseCategory} source term: ${converted.issues.join(" ")}`);
  return withSourceTermSummary({
    releaseCategory,
    sourceTermDefinitionRef,
    sourceTerm: { revision: rcSourceFingerprint(converted.values), values: converted.values, msSource: { workbookId: RC_LINKS_SFR.MS, sourceTermId: sourceTermDefinitionRef, inventoryIds: MS_INVENTORY_IDS } },
    eventSequenceFamilyReferences: ES_ANALYSIS.eventSequenceFamilies
      .filter((family) => family.releaseCategoryIds?.includes(releaseCategory) === true)
      .map((family) => ({ referenceType: "EVENT_SEQUENCE_FAMILY" as const, workbookId: RC_LINKS_SFR.ES, entityId: family.uuid })),
    releaseCharacteristics,
  });
}

const releaseCategoryInputs: ReleaseCategoryInputs[] = [
  msCategory("RC-1", "ST-3", {
    importantRadionuclides: ["Xe-133", "Kr-85", "Na-24", "I-131", "Cs-137", "Cs-134", "Te-132", "Sb-127", "Sr-90", "Ba-140", "Ru-103", "Ru-106", "Ce-144", "La-140", "Pu-239", "Pu-241", "Na-22"],
    importantRadionuclidesJustification: "The species driving early dose are the noble gases and the sodium-fire activation product Na-24 for cloudshine, the iodine for the thyroid intake, and the cesium and tellurium for the groundshine and inhalation, with the strontium and refractory species carried for the long-term dose.",
    warningTime: 4,
    warningTimeDescription: "About 4 hours from the general emergency declaration to the start of the release.",
    hazardsImpactingProtectiveActions: "The seismic hazard that caused the release also degrades the road network and the shelter availability, so the protective-action credit is reduced for this hazard group.",
    releaseEnergy: 2.0,
    releaseEnergyDescription: "2.0 MW thermal from the sodium-pool fire that drives the plume buoyancy.",
    releasedParticleSize: 1,
    releasedParticleSizeDescription: "Sub-micron to few-micron AMAD spectrum peaking near 1 micron, with a coarse tail to 10 microns from the sodium-fire aerosol.",
    releaseUncertainties: "The release fractions carry the MS-D4 propagated distributions, an error factor near 2.7 on the cesium fraction and near 2.4 on the iodine.",
  }),
  msCategory("RC-2", "ST-2", {
    importantRadionuclides: ["Xe-133", "Kr-85", "I-131", "Cs-137", "Cs-134", "Te-132"],
    importantRadionuclidesJustification: "The pool scrubbing and the building filtration strip the refractory aerosol, so the filtered release is dominated by the noble gases, the residual iodine and the penetrating cesium.",
    warningTime: 8,
    warningTimeDescription: "About 8 hours from the declaration to the start of the delayed release.",
    hazardsImpactingProtectiveActions: "The internal event leaves the road network and the shelters intact, so the full protective-action credit applies.",
    releaseEnergy: 0.4,
    releaseEnergyDescription: "0.4 MW thermal, insufficient for a credited plume rise.",
    releasedParticleSize: 0.5,
    releasedParticleSizeDescription: "Sub-micron mode after the pool scrubbing removes the coarse aerosol.",
    releaseUncertainties: "The release fractions carry the MS-D4 propagated distribution, an error factor near 2.9 on the cesium fraction.",
  }),
  msCategory("RC-3", "ST-1", {
    importantRadionuclides: ["Xe-133"],
    importantRadionuclidesJustification: "The intact-containment release is noble gas only, so only the cloudshine pathway carries any dose.",
    warningTimeDescription: "The release stays below the protective-action threshold, so no warning time is credited.",
    hazardsImpactingProtectiveActions: "No protective action is triggered by the design-leakage release.",
    releaseEnergyDescription: "Negligible, treated as a ground-level release.",
    releasedParticleSizeDescription: "No aerosol, noble gas only.",
    releaseUncertainties: "The release is characterized per MS-D2 against the cover-gas leak-rate range.",
  }),
];

const protectiveActionParameters: ProtectiveActionAnalysis = {
  siteAndReceptors: { revision: 1, settings: { boundaryDistanceMetres: 400 } },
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
  modelUncertainty: { sources: [], assumptions: [], alternatives: [] },
  implementsSrs: srs("RCAD-A1", "RCAD-A2", "RCAD-A3", "RCAD-A4", "RCAD-A5", "RCAD-A6", "RCAD-A7", "RCAD-A8", "RCAD-B1", "RCAD-B2", "RCAD-C1", "RCAD-C2", "RCAD-C3", "RCAD-C4", "RCAD-C5", "RCAD-C6", "RCAD-D1", "RCAD-D2", "RCAD-D3", "RCAD-D4", "RCAD-E1", "RCAD-E2", "RCAD-E3", "RCAD-E4", "RCAD-E5", "RCAD-E6", "RCAD-E7", "RCAD-F1", "RCAD-F2", "RCAD-F3"),
};

const consequenceQuantification: ConsequenceQuantificationAnalysis = {
  consequenceCodesUsed: [
    { code: "Consequence pipeline code", benchmarkBasis: "Benchmarked against a hand Gaussian-plume calculation for the simple cases and cross-checked against an independent Lagrangian puff model." },
    { code: "Weather-sampling driver", benchmarkBasis: "Validated to reproduce the full-year mean dispersion factor within ten percent." },
  ],
  modelAndCodeLimitations: [
    { code: "Consequence pipeline code", feature: "Plume-duration regime", limitation: "The segmented-plume model is bounded to the validated release-duration range of the 72-hour early release." },
    { code: "Consequence pipeline code", feature: "Spatial limit", limitation: "The grid is bounded to the validated 80 km downwind distance." },
    { code: "Consequence pipeline code", feature: "Flat earth versus terrain", limitation: "The flat-earth assumption is justified for the inland bounding site." },
  ],
  eventSequenceConsequences: [],
  implementsSrs: srs("RCQ-A1", "RCQ-A2", "RCQ-A3", "RCQ-B1", "RCQ-B2", "RCQ-B3", "RCQ-C1", "RCQ-C2", "RCQ-D1", "RCQ-D2", "RCQ-D3"),
};

const documentation: RcDocumentation = {
  processDescription: "The source term is received per category, the site and the people are characterized, the plume is transported, and the dose is quantified per event sequence family, per ASME/ANS RA-S-1.4 HLR-RCRE through HLR-RCQ.",
  inputsDescription: "RC takes the source-term table from MS, the release-category definitions from ES, and the consequence metric from RI.",
  appliedMethods: "A segmented-plume dispersion calculation, stratified weather sampling and pathway dose integration with recognized dose-conversion libraries, each one an accepted way to do its sub-task.",
  resultsSummary: "",
  rcreProcess: "The nine consequence inputs are extracted per release category, the bounding site is described and justified, and the scoping declaration covers the four downstream sub-elements.",
  rcpaProcess: "The EAB distance is 400 m. No receptor distances and no receptor height are set.",
  rcpaModelUncertaintySources: "The non-compliance fraction and the bounding road-network model are the leading protective-action model uncertainties.",
  rcpaBoundingSiteDocumentation: "The population, the land use and the road network are bounding assumptions, logged for closure at site selection.",
  rcmeProcess: "The hourly weather year is compiled from the onsite tower at 92 percent recovery, with the delta-T stability classification and the substitution reviewed by a qualified meteorologist.",
  rcmeModelUncertaintySources: "The weather-year representativeness is the leading meteorology model uncertainty.",
  rcmeBoundingSiteDocumentation: "The weather year is a bounding representative set until the selected-site tower data replaces it.",
  rcadProcess: "No deposition velocity is set. Radioactive decay covers the parent nuclides only.",
  rcadModelUncertaintySources: "The wet-deposition washout model and the dry-deposition velocity are the leading dispersion model uncertainties.",
  rcadBoundingSiteDocumentation: "The flat-earth dispersion is bounded to the inland bounding site.",
  rcqProcess: "The benchmarked codes quantify the consequence per family, the output is reviewed for errors and silent zeros, and the risk-significant contributors are identified per HLR-RI-B.",
  rcqModelUncertaintySources: "The model uncertainties from every sub-element funnel into the consequence distribution, propagated with the phenomena dependencies.",
  rcqLimitations: "The flat-earth dispersion and the bounding-site demographics bound the quantification until the site is selected.",
  praTaskInterfaces: "RC takes the source term from MS, the categories from ES and the metric from RI, and it delivers the family-by-family consequence table that Risk Integration pairs with the ESQ frequency to close the risk equation.",
  implementsSrs: srs("RCPA-C3", "RCME-B3", "RCAD-F3", "RCQ-D1", "RCQ-D2", "RCQ-D3"),
};

const BASE_ANALYSIS: RadiologicalConsequenceAnalysis = {
  uuid: "rc-generic-1",
  name: "RC Workbook 2",
  type: TechnicalElementTypes.CONSEQUENCE_ANALYSIS,
  version: "1",
  created: CREATED,
  modified: NOW,
  owner: "praman",
  workflowState: "DRAFT",
  workflowHistory: [{ state: "DRAFT", enteredAt: CREATED, actor: "praman" }],
  capabilityCategory: "CC-II",
  plantStage: "PRE_OPERATIONAL",
  linkedWorkbooks: RC_LINKS_SFR,
  metadata: {
    versionInfo: { version: "1", lastUpdated: NOW, schemaVersion: "0.0.1" },
    analysisDate: NOW,
    analysts: ["praman", "smarchetti", "dokoye"],
    reviewers: [
      { id: "rev-1", name: "Dr. Hossein Ardakani", role: "INTERNAL_REVIEWER", title: "Lead Technical Reviewer", organization: "Nuclear Safety Associates" },
      { id: "rev-2", name: "Priya Raman", role: "INTERNAL_REVIEWER", title: "Independent Reviewer, also Source Term reviewer", organization: "Nuclear Safety Associates" },
      { id: "rev-3", name: "Tomas Berg", role: "INTERNAL_REVIEWER", title: "Independent Reviewer, also Risk Integration reviewer", organization: "Nuclear Safety Associates" },
      { id: "ewhitmore", name: "Dr. Elaine Whitmore", role: "INTERNAL_APPROVER", title: "PRA Technical Authority", organization: "Generic Atomics" },
    ],
    scope: "Radiological consequence analysis for the Generic-1 sodium-cooled fast reactor, computing what the release does to the world, the dose and the land, per event sequence family.",
    limitations: ["Bounding site: the population, the road network and the weather year are bounding assumptions, logged for closure at site selection."],
    lastModifiedDate: NOW,
    lastModifiedBy: "praman",
  },
  conformanceMatrix,
  internalReviewComments: {
    openCount: 4,
    resolvedCount: 1,
    comments: [
      { uuid: "rcc-1", authorRole: "INTERNAL_REVIEWER", authorId: "rev-2", createdAt: "2026-06-02T09:14:00.000Z", associatedSr: "RCRE-A3", text: "The handoff lists the nine inputs for RC-1, so RCRE-A3 needs the traceability to the MS source-term table shown to confirm no input is missing.", severity: "MAJOR", resolved: false },
      { uuid: "rcc-2", authorRole: "INTERNAL_REVIEWER", authorId: "rev-1", createdAt: "2026-06-02T10:30:00.000Z", associatedSr: "RCAD-B2", text: "The weather sample is in place, but RCAD-B2 needs the mean-shift check shown to confirm the sample does not bias the consequence mean.", severity: "MAJOR", resolved: false },
      { uuid: "rcc-3", authorRole: "INTERNAL_REVIEWER", authorId: "rev-1", createdAt: "2026-06-03T14:05:00.000Z", associatedSr: "RCPA-A5", text: "The cohorts split compliers from refusers, so RCPA-A5 needs the non-compliance fraction sourced to an evacuation study, not assumed.", severity: "MINOR", resolved: false },
      { uuid: "rcc-4", authorRole: "INTERNAL_REVIEWER", authorId: "rev-2", createdAt: "2026-06-03T15:20:00.000Z", associatedSr: "RCAD-C2", text: "The credit fence forbids plume rise at CC-I and earns it at CC-II.", severity: "OBSERVATION", resolved: true, resolution: "No change required, the buoyancy algorithm and its justification are recorded for the CC-II credit.", resolvedAt: "2026-06-03T16:30:00.000Z", resolvedBy: "rev-2" },
      { uuid: "rcc-5", authorRole: "INTERNAL_REVIEWER", authorId: "rev-3", createdAt: "2026-06-03T16:00:00.000Z", associatedSr: "RCQ-C2", text: "The propagation samples the weather and the wet deposition together, so RCQ-C2 needs the phenomena dependency shown so the correlation is auditable for RI.", severity: "MINOR", resolved: false },
    ],
  },
  activePeerReviewIds: [],
  activeAuditIds: [],
  praScope: "Full-scope radiological consequence analysis for the Generic-1 SFR, bounding site, capability category CC-II.",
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
        basis: "NEI 18-04 Rev. 1, Section 3.2.1 and Figure 3-1 (dose at the EAB for the 30 days after release onset), Section 3.2.2 (mean dose against the target), Section 3.3.5 (5th and 95th percentiles, cumulative targets, 2.5 mrem floor). The EAB of this bounding site is at 400 m.",
      },
    ],
    protectiveActionsModellingDegree: "Evacuation, sheltering, relocation and interdiction are modeled with multiple cohorts and the EPA protective-action guides.",
    meteorologyModellingDegree: "A representative weather year is compiled from the onsite tower with the delta-T stability classification.",
    atmosphericDispersionModellingDegree: "A segmented-plume model is run over the sampled weather year on a two-dimensional grid.",
    implementsSrs: srs("RCRE-B1", "RCRE-B2"),
  },
  releaseCategoryToConsequence: {
    releaseCategoryInputs,
    releaseCategoryAndSourceTermReviewed: true,
    reviewBasis: "The category definitions and the source-term parameters are reviewed against the nine-input list, traceable to the MS source-term table.",
    implementsSrs: srs("RCRE-A1", "RCRE-A2", "RCRE-A3", "RCRE-C1"),
  },
  protectiveActionParameters,
  meteorologicalData,
  atmosphericTransportAndDispersion,
  consequenceQuantification,
  modelUncertainty: {
    uuid: "rc-mu-1",
    name: "RC model uncertainty documentation",
    uncertaintySources: [
      { source: "Wet-deposition washout model", impact: "Shifts the groundshine and the downwind concentration together." },
      { source: "Non-compliance fraction", impact: "Combines with the warning time to move the early dose." },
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
    { id: "RC-DOC-04", name: "Reactor Safety Goal and Consequence Parameter Study", kind: "doc", sizeLabel: "SAND", uploadedLabel: "NUREG/CR-4551", extracted: "Cohort shielding, relocation criteria and economic cost parameters behind the protective-action and economic analysis", linked: 4, url: "/api/example-documents/rc/nureg-1150" },
    { id: "RC-DOC-05", name: "Risk-Informed Performance-Based Guidance for Non-Light-Water Reactor PRA", kind: "doc", sizeLabel: "NEI", uploadedLabel: "NEI 18-04", extracted: "The frequency-consequence target and the quantitative health objectives behind the metric selection", linked: 2, url: "/api/example-documents/rc/nei-18-04" },
  ],
  newlyDevelopedMethodIds: ["NM-091", "NM-094", "NM-097"],
};

export const RC_LINKED_SFR: RcLinkedData = {
  es: { workbookId: RC_LINKS_SFR.ES, analysis: ES_ANALYSIS },
  ms: { workbookId: RC_LINKS_SFR.MS, analysis: MS_ANALYSIS },
};

export const RC_ANALYSIS: RadiologicalConsequenceAnalysis = rcSavedForm(BASE_ANALYSIS, RC_LINKED_SFR);
