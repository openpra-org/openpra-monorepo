import { type RcMetricReceptor } from "interfaces-mef-types/rc/metrics";
import {
  RI_SR_CATALOG,
  type RiCumulativeTargetId,
  type RiMeasureRole,
  type RiLinkedWorkbooks,
  type RiStatistic,
} from "interfaces-mef-types/ri/risk-integration";

type StepStatus = "complete" | "in-progress" | "idle";
type HlrTone = "a" | "b" | "c" | "d";

interface RiStep {
  id: string;
  num: string;
  label: string;
  sub: string;
  status: StepStatus;
  hlr?: string;
  hlrTone?: HlrTone;
  terminal?: boolean;
}

const RI_STEPS: RiStep[] = [
  { id: "application", num: "01", hlr: "A", hlrTone: "a", label: "Application", sub: "Decision, criteria and measures", status: "idle" },
  { id: "inputs", num: "02", hlr: "B", hlrTone: "b", label: "Inputs", sub: "Families, sequences and consequences", status: "idle" },
  { id: "families", num: "03", hlr: "B", hlrTone: "b", label: "Families", sub: "Category, F-C target and risk significance", status: "idle" },
  { id: "integrate", num: "04", hlr: "B", hlrTone: "b", label: "Totals", sub: "Plant totals and the exceedance curve", status: "idle" },
  { id: "aggregate", num: "05", hlr: "B", hlrTone: "b", label: "Causes", sub: "The 14 causes of each total", status: "idle" },
  { id: "uncertainty", num: "06", hlr: "C", hlrTone: "c", label: "Uncertainty", sub: "Sources and sensitivity studies", status: "idle" },
  { id: "draft", num: "07", label: "Draft", sub: "Produce RI report", status: "idle", terminal: true },
  { id: "review", num: "08", label: "Review", sub: "Reviewer comments", status: "idle", terminal: true },
  { id: "approval", num: "09", label: "Approval", sub: "Everyone signs", status: "idle", terminal: true },
];

type RiPersona = "preparer" | "reviewer" | "approver";

interface PersonaSpec {
  id: RiPersona;
  label: string;
  tone: "primary" | "external" | "approver";
  blurb: string;
}

const RI_PERSONAS: Record<RiPersona, PersonaSpec> = {
  preparer: { id: "preparer", label: "Preparer", tone: "primary", blurb: "Lead author of the draft · responds to reviewers and submits for approval" },
  reviewer: { id: "reviewer", label: "Reviewer", tone: "external", blurb: "View + comment only · the team overlaps with the ES, ESQ, MS and RC reviewers" },
  approver: { id: "approver", label: "Approver", tone: "approver", blurb: "Final internal sign-off · view + comment only on prior steps" },
};

const ALL_STEP_IDS = RI_STEPS.map((s) => s.id);
const RI_PERSONA_STEPS: Record<RiPersona, string[]> = {
  preparer: ALL_STEP_IDS,
  reviewer: ALL_STEP_IDS.filter((id) => id !== "approval"),
  approver: ALL_STEP_IDS,
};

interface CapabilityCategory {
  id: string;
  name: string;
  tag: string;
}

const CAPABILITY_CATEGORIES: CapabilityCategory[] = [
  { id: "cc-i", name: "CC-I", tag: "Point estimate" },
  { id: "cc-ii", name: "CC-II", tag: "Mean and propagated" },
];

type PlantStageId = "pre_operational" | "operational";

const PLANT_STAGES: { id: PlantStageId; name: string }[] = [
  { id: "pre_operational", name: "Pre-operational" },
  { id: "operational", name: "Operational" },
];

type AppTypeId = "fixed_risk_target" | "baseline_risk";

interface ApplicationTypeSpec {
  id: AppTypeId;
  name: string;
}

const APPLICATION_TYPES: ApplicationTypeSpec[] = [
  { id: "fixed_risk_target", name: "Compare with the licensing targets" },
  { id: "baseline_risk", name: "Rank the risk contributors" },
];

type RiLinkCode = keyof RiLinkedWorkbooks;

const RI_LINK_CODES: RiLinkCode[] = ["POS", "ES", "ESQ", "MS", "RC"];

const RI_LINK_ROUTES: Record<RiLinkCode, string> = {
  POS: "/pos-workbooks",
  ES: "/es-workbooks",
  ESQ: "/esq-workbooks",
  MS: "/ms-workbooks",
  RC: "/rc-workbooks",
};

const EXAMPLE_VARIANT_LABELS: Record<string, string> = {
  htgr: "Generic HTGR",
  sfr: "Generic SFR",
  hcl: "HCL",
};

function exampleLinkVariant(id: string): string | undefined {
  return id.startsWith("example-") ? id.split("-").slice(2).join("-") : undefined;
}

function exampleLinkLabel(id: string): string | undefined {
  const variant = exampleLinkVariant(id);
  if (variant === undefined) return undefined;
  return `${EXAMPLE_VARIANT_LABELS[variant] ?? variant} example`;
}

const RI_SOURCE_SECTIONS: Record<RiLinkCode, string[]> = {
  POS: ["operating-states"],
  ES: ["event-trees", "sequences", "families"],
  ESQ: ["frequencies", "importance", "coverage", "uncertainty"],
  MS: ["uncertainty"],
  RC: ["consequences", "uncertainty"],
};

type RiAbsoluteNumberKey =
  | "aooLowerPerPlantYear"
  | "dbeLowerPerPlantYear"
  | "bdbeLowerPerPlantYear"
  | "highConsequenceDoseRem"
  | "lbeTargetPercent"
  | "lbeDoseFloorMrem"
  | "sscCumulativePercent";

type RiAbsoluteStatisticKey =
  | "fcStatistic"
  | "categoryStatistic"
  | "bandLowerStatistic"
  | "bandUpperStatistic"
  | "bdbeFloorStatistic"
  | "highConsequenceStatistic"
  | "lbeFrequencyStatistic"
  | "lbeDoseStatistic"
  | "sscCumulativeStatistic"
  | "cumulativeStatistic";

type RiRelativeKey = "aggregatePercent" | "individualPercent" | "fussellVesely" | "riskAchievementWorth";

type RiNumberFormat = "sci" | "plain";

type RiCriterionSpec =
  | { kind: "number"; key: RiAbsoluteNumberKey; label: string; unit: string; format: RiNumberFormat; source: string }
  | { kind: "statistic"; key: RiAbsoluteStatisticKey; label: string; source: string; percentilesOnly?: boolean };

type RiCriteriaSubTab = "target" | "categories" | "significance" | "cumulative";

const RI_CRITERIA_SUBTABS: { id: RiCriteriaSubTab; label: string }[] = [
  { id: "target", label: "F-C target" },
  { id: "categories", label: "Frequency categories" },
  { id: "significance", label: "Significance rules" },
  { id: "cumulative", label: "Cumulative targets" },
];

const RI_STATISTICS: { id: RiStatistic; label: string }[] = [
  { id: "MEAN", label: "Mean" },
  { id: "P05", label: "5th percentile" },
  { id: "P50", label: "Median" },
  { id: "P95", label: "95th percentile" },
];

const RI_STATISTIC_SHORT: Record<RiStatistic, string> = { MEAN: "Mean", P05: "5th", P50: "50th", P95: "95th" };

const NEI_SET_LABEL = "NEI 18-04 Rev 1 (August 2019), endorsed by RG 1.233";
const RELATIVE_SET_LABEL = "ASME/ANS RA-S-1.4-2021, Table 1.9-1";
const CRITERIA_SET_SHORT: Record<AppTypeId, string> = {
  fixed_risk_target: "NEI 18-04 Rev 1 (August 2019)",
  baseline_risk: RELATIVE_SET_LABEL,
};

const FC_ANCHOR_SPECS: { label: string; source: string }[] = [
  { label: "10 CFR 20 iso-risk", source: "Section 3.2.1, Figure 3-1" },
  { label: "Iso-risk meets the EPA PAG dose", source: "Section 3.2.1, Figure 3-1" },
  { label: "EPA PAG dose at the AOO boundary", source: "Section 3.2.1, Figure 3-1" },
  { label: "10 CFR 50.34 dose at the DBE boundary", source: "Section 3.2.1, Figure 3-1" },
  { label: "Prompt fatality QHO at the BDBE floor", source: "Section 3.2.1, Figure 3-1" },
];

const RI_CRITERIA_SPECS: Record<RiCriteriaSubTab, RiCriterionSpec[]> = {
  target: [
    { kind: "statistic", key: "fcStatistic", label: "Statistic for each family against the target", source: "Task 7a" },
  ],
  categories: [
    { kind: "number", key: "aooLowerPerPlantYear", label: "AOO lower bound", unit: "per plant-year", format: "sci", source: "Table 3-1" },
    { kind: "number", key: "dbeLowerPerPlantYear", label: "DBE lower bound", unit: "per plant-year", format: "sci", source: "Table 3-1" },
    { kind: "number", key: "bdbeLowerPerPlantYear", label: "BDBE lower bound", unit: "per plant-year", format: "sci", source: "Table 3-1, Section 3.2.1" },
    { kind: "statistic", key: "categoryStatistic", label: "Statistic for the category", source: "Table 3-1, Task 7a" },
    { kind: "statistic", key: "bandLowerStatistic", label: "Band-crossing rule, lower edge", source: "Task 7a", percentilesOnly: true },
    { kind: "statistic", key: "bandUpperStatistic", label: "Band-crossing rule, upper edge", source: "Task 7a", percentilesOnly: true },
    { kind: "statistic", key: "bdbeFloorStatistic", label: "Statistic for the BDBE lower bound", source: "Section 3.2.1, Task 4" },
    { kind: "number", key: "highConsequenceDoseRem", label: "High-consequence BDBE dose", unit: "rem", format: "plain", source: "Task 5a, 10 CFR 50.34" },
    { kind: "statistic", key: "highConsequenceStatistic", label: "Statistic for the high-consequence dose", source: "Task 7a" },
  ],
  significance: [
    { kind: "number", key: "lbeTargetPercent", label: "Family significance: share of the F-C target", unit: "%", format: "plain", source: "Section 3.3.5, Figure 3-4" },
    { kind: "number", key: "lbeDoseFloorMrem", label: "Family significance: dose floor", unit: "mrem", format: "plain", source: "Section 3.3.5" },
    { kind: "statistic", key: "lbeFrequencyStatistic", label: "Family significance: frequency statistic", source: "Section 3.3.5" },
    { kind: "statistic", key: "lbeDoseStatistic", label: "Family significance: dose statistic", source: "Section 3.3.5" },
    { kind: "number", key: "sscCumulativePercent", label: "Cause significance: share of each cumulative limit", unit: "%", format: "plain", source: "Section 4.2.2, Task 7c" },
    { kind: "statistic", key: "sscCumulativeStatistic", label: "Cause significance: statistic", source: "Section 4.2.2" },
  ],
  cumulative: [
    { kind: "statistic", key: "cumulativeStatistic", label: "Statistic for the cumulative evaluation", source: "Task 7b" },
  ],
};

const CUMULATIVE_TARGET_SPECS: Record<RiCumulativeTargetId, { label: string; receptor: string; source: string }> = {
  DOSE_100_MREM_EXCEEDANCE: { label: "Frequency of exceeding 100 mrem", receptor: "Site boundary", source: "10 CFR 20, Task 7b" },
  EARLY_FATALITY_RISK: { label: "Individual early fatality risk", receptor: "Within 1 mile of the EAB", source: "Safety goal QHO, Task 7b" },
  LATENT_CANCER_RISK: { label: "Individual latent cancer fatality risk", receptor: "Within 10 miles of the EAB", source: "Safety goal QHO, Task 7b" },
};

const MEASURE_ROLE_SPECS: { id: RiMeasureRole; label: string; short: string; preset: string }[] = [
  { id: "EAB_DOSE", label: "F-C target and 100 mrem target", short: "F-C and 100 mrem", preset: "lmp-fc" },
  { id: "EARLY_FATALITY_RISK", label: "Early fatality target (QHO)", short: "Early fatality QHO", preset: "qho-early" },
  { id: "LATENT_CANCER_RISK", label: "Latent cancer target (QHO)", short: "Latent cancer QHO", preset: "qho-latent" },
];

const TYPED_RESULTS_LABEL = "Typed in Step 02";

const REPORTING_FLOOR_LABEL = "Minimum reporting frequency";

const REPORTING_FLOOR_SOURCE = "RA-S-1.4, RI-A4";

const MEASURE_RECEPTOR_LABELS: Record<RcMetricReceptor["kind"], string> = {
  EAB_MAXIMUM: "EAB maximum",
  DISTANCE_PROFILE: "Maximum by distance",
  AVERAGE_BEYOND_EAB: "Average beyond the EAB",
  WITHIN_RADIUS: "Within a radius",
  OTHER: "Other receptors",
};

const RELATIVE_CRITERIA_SPECS: { key: RiRelativeKey; label: string; unit: string }[] = [
  { key: "aggregatePercent", label: "Families and sequences: aggregate share of the risk", unit: "%" },
  { key: "individualPercent", label: "Families and sequences: individual share of the risk", unit: "%" },
  { key: "fussellVesely", label: "Basic events, SSCs and HFEs: Fussell-Vesely importance", unit: "" },
  { key: "riskAchievementWorth", label: "Basic events, SSCs and HFEs: risk achievement worth", unit: "" },
];

type ConformanceStatus = "ok" | "warn" | "blocked" | "na";

interface ConformanceItem {
  id: string;
  section: string;
  hlr: string;
  text: string;
  status: ConformanceStatus;
  requiredAt: string[];
  appOnly?: AppTypeId;
  meta?: string;
  linkedNM?: string;
}

const HLR_SECTIONS: Record<string, string> = {
  A: "Risk-significance criteria (HLR-RI-A)",
  B: "Integrated risk (HLR-RI-B)",
  C: "Risk uncertainty (HLR-RI-C)",
  D: "Documentation (HLR-RI-D)",
};

const HLR_TONES: Record<string, HlrTone> = { A: "a", B: "b", C: "c", D: "d" };

const RI_SR_DESCRIPTIONS: Record<string, string> = {
  "RI-A1": "Define the consequence measures for the intended applications",
  "RI-A2": "Define relative risk-significance criteria accounting for frequency and consequence",
  "RI-A3": "Define absolute risk-significance criteria against the frequency-consequence target",
  "RI-A4": "Set the minimum reporting frequency or justify an alternative",
  "RI-A5": "Set the minimum reporting consequence or justify an alternative",
  "RI-B1": "Compile the family frequencies from ESQ and the consequences from RC",
  "RI-B2": "Calculate point estimates at CC-I or quantify with means and the exceedance curve at CC-II",
  "RI-B3": "Identify each source and hazard contribution and review the conservatism differences",
  "RI-B4": "Include the multi-reactor and multi-source release contributions",
  "RI-B5": "Justify that the within-family variations are not risk-significant",
  "RI-B6": "Identify the risk-significant contributors at an insight-grade level",
  "RI-B7": "Identify the codes and their limits across every hazard, state, category and sequence",
  "RI-C1": "Compile the key model uncertainties from every element, screened-out items included",
  "RI-C2": "Review the grouping uncertainty so it does not make a family artificially significant",
  "RI-C3": "Assess the compiled uncertainties against each metric",
  "RI-C4": "Characterize the range at CC-I or propagate the distributions with correlation at CC-II",
  "RI-D1": "Document the criteria, results, insights and traceability to the contributors",
  "RI-D2": "Document the model-uncertainty sources, assumptions and alternatives",
};

const RI_SR_META: Record<string, string> = {
  "RI-B3": "Aggregation honesty",
  "RI-B5": "Anti-masking",
};

const RI_SR_APP_ONLY: Record<string, AppTypeId> = {
  "RI-A2": "baseline_risk",
  "RI-A3": "fixed_risk_target",
};

const RI_SR_LINKED_NM: Record<string, string> = {
  "RI-B3": "NM-101",
  "RI-C4": "NM-104",
};

function buildConformanceItems(): ConformanceItem[] {
  return Object.keys(RI_SR_CATALOG).map((code) => {
    const meta = RI_SR_CATALOG[code];
    const appOnly = RI_SR_APP_ONLY[code];
    return {
      id: code,
      section: HLR_SECTIONS[meta.hlr] ?? `HLR-RI-${meta.hlr}`,
      hlr: meta.hlr,
      text: `${code}: ${RI_SR_DESCRIPTIONS[code] ?? code}`,
      status: "warn" as const,
      requiredAt: ["cc-i", "cc-ii"],
      appOnly,
      meta: RI_SR_META[code] ?? (appOnly === "baseline_risk" ? "Baseline-risk only" : appOnly === "fixed_risk_target" ? "Fixed-risk-target only" : undefined),
      linkedNM: RI_SR_LINKED_NM[code],
    };
  });
}

const CONFORMANCE_ITEMS: ConformanceItem[] = buildConformanceItems();

interface LinkSpec {
  id: string;
  code: string;
  element: string;
  icon: string;
  tone: "freq" | "cons";
  role: string;
  workbook: string;
  version: number;
  status: string;
  synced: string;
  delivers: string;
  count: string;
  note: string;
}

const RI_UPSTREAM_LINKS: LinkSpec[] = [
  {
    id: "esq",
    code: "ESQ",
    element: "Event Sequence Quantification",
    icon: "Tree",
    tone: "freq",
    role: "Frequency jaw",
    workbook: "ESQ Workbook Example",
    version: 2,
    status: "approved",
    synced: "May 30, 2026",
    delivers: "The event sequence family frequencies with their distributions",
    count: "5 families",
    note: "ESQ-D delivers the family frequencies, which RI-B1 compiles as the frequency side.",
  },
  {
    id: "rc",
    code: "RC",
    element: "Radiological Consequence",
    icon: "Wind",
    tone: "cons",
    role: "Consequence jaw",
    workbook: "RC Workbook Example",
    version: 1,
    status: "in_review",
    synced: "May 28, 2026",
    delivers: "The family-by-family consequence table by metric",
    count: "3 categories",
    note: "RCQ-D delivers the consequence table, which RI-B1 compiles as the consequence side.",
  },
];

const CCDF_NOTE = "The curve shows the frequency of exceeding each dose level, drawn at CC-II.";

const ELEMENT_CODE_BY_TYPE: Record<string, string> = {
  "plant-operating-states-analysis": "POS",
  "initiating-event-analysis": "IE",
  "event-sequence-analysis": "ES",
  "success-criteria-development": "SC",
  "systems-analysis": "SY",
  "human-reliability-analysis": "HR",
  "data-analysis": "DA",
  "event-sequence-quantification": "ESQ",
  "mechanistic-source-term-analysis": "MS",
  "consequence-analysis": "RC",
};

const ELEMENT_NAME_BY_CODE: Record<string, string> = {
  POS: "Plant Operating States",
  IE: "Initiating Events",
  ES: "Event Sequence Analysis",
  SC: "Success Criteria",
  SY: "Systems Analysis",
  HR: "Human Reliability",
  DA: "Data Analysis",
  ESQ: "Event Sequence Quantification",
  MS: "Mechanistic Source Term",
  RC: "Radiological Consequence",
};

const RI_TOC: [string, string][] = [
  ["Executive Summary", "5"],
  ["Introduction", "6"],
  ["    Purpose, Scope & Relationship", "6"],
  ["    Document Layout", "6"],
  ["    Quality Assurance & Freeze Date", "6"],
  ["Assumptions and Limitations", "7"],
  ["Risk Criteria for the Safety Case", "8"],
  ["Methodology", "9"],
  ["    Frequency-Consequence Target for Individual LBEs", "9"],
  ["    Cumulative Targets for Integrated Risk", "9"],
  ["    Risk Significance Criteria for LBEs", "9"],
  ["    Risk Significance Criteria for SSCs", "9"],
  ["    Risk Significance Criteria for other PRA Items", "9"],
  ["Results", "10"],
  ["    Frequencies and Consequences of Individual LBEs", "10"],
  ["    Cumulative Risk Results", "10"],
  ["    Risk Significant LBEs", "10"],
  ["    Risk Significant SSCs", "10"],
  ["    Other Risk Significant PRA Items", "10"],
  ["Risk Insights and Recommendations", "11"],
  ["References", "12"],
];

export type {
  RiStep,
  StepStatus,
  HlrTone,
  RiPersona,
  PersonaSpec,
  CapabilityCategory,
  AppTypeId,
  ApplicationTypeSpec,
  ConformanceItem,
  ConformanceStatus,
  LinkSpec,
  RiLinkCode,
  RiAbsoluteNumberKey,
  RiAbsoluteStatisticKey,
  RiRelativeKey,
  RiNumberFormat,
  RiCriterionSpec,
  RiCriteriaSubTab,
};

export {
  RI_STEPS,
  RI_PERSONAS,
  RI_PERSONA_STEPS,
  CAPABILITY_CATEGORIES,
  PLANT_STAGES,
  type PlantStageId,
  APPLICATION_TYPES,
  RI_LINK_CODES,
  RI_LINK_ROUTES,
  RI_SOURCE_SECTIONS,
  exampleLinkVariant,
  exampleLinkLabel,
  RI_CRITERIA_SUBTABS,
  RI_STATISTICS,
  RI_STATISTIC_SHORT,
  NEI_SET_LABEL,
  RELATIVE_SET_LABEL,
  CRITERIA_SET_SHORT,
  FC_ANCHOR_SPECS,
  RI_CRITERIA_SPECS,
  CUMULATIVE_TARGET_SPECS,
  RELATIVE_CRITERIA_SPECS,
  MEASURE_ROLE_SPECS,
  TYPED_RESULTS_LABEL,
  REPORTING_FLOOR_LABEL,
  REPORTING_FLOOR_SOURCE,
  MEASURE_RECEPTOR_LABELS,
  CONFORMANCE_ITEMS,
  HLR_SECTIONS,
  HLR_TONES,
  RI_SR_LINKED_NM,
  RI_UPSTREAM_LINKS,
  CCDF_NOTE,
  ELEMENT_CODE_BY_TYPE,
  ELEMENT_NAME_BY_CODE,
  RI_TOC,
};
