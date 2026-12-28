import {
  PUBLISHED_REPORTING_FLOORS,
  PUBLISHED_RI_CRITERIA,
  type ConsequenceMeasure,
  type ModelUncertaintySource,
  type ReportingThresholds,
  type RiskIntegration,
  type CompiledRiskInput,
  type RiApplicationContext,
  type RiConsequenceStats,
  type RiFrequencySource,
  type RiFrequencyStats,
  type RiInputConsequence,
  type RiInputFamily,
  type RiInputs,
  type RiInputSequence,
  type RiInputContributor,
  type RiInputImportance,
  type RiMeasureResultsFrom,
  type RiResolvedAbsoluteCriteria,
  type RiResolvedCriteriaSet,
  type RiCriterionValue,
  type RiCumulativeTarget,
  type RiCumulativeTargetId,
  type RiFcAnchor,
  type RiMeasureRole,
  type RiRelativeCriteria,
  type RiScopeAspect,
  type RiScopeExclusion,
  type RiStatistic,
} from "interfaces-mef-types/ri/risk-integration";
import { type ParameterDistribution, DistributionType } from "interfaces-mef-types/core/events";
import { type RcConsequenceMetric, type RcMetricReceptor } from "interfaces-mef-types/rc/metrics";
import { EndState } from "interfaces-mef-types/core/events";
import { isEventTreeBranchState, type EventSequence, type EventSequenceAnalysis, type EventSequenceFamily } from "interfaces-mef-types/es/event-sequence-analysis";
import {
  type EventSequenceFamilyQuantification,
  type EventSequenceQuantification,
  type ImportanceAnalysisRecord,
  type ImportanceMeasureEntry,
} from "interfaces-mef-types/esq/event-sequence-quantification";
import { meanFrequencyValue } from "../workbooks/riskWorkbookConnections";
import { sciText, shareText } from "./riShared";
import { type RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { type EsqUncertaintyRunResult } from "interfaces-shared-types/newly-developed-methods/event-tree";
import { rcMetricPresets, rcMetricUnit } from "interfaces-shared-types/rc-workbooks/metrics";
import { type RiUpstream } from "./riWorkbookContext";
import { chainCategories, chainParts, chainPaths, chainResult, riChain, type RiChainPart, type RiChainPath } from "./riChain";
import { TechnicalElementTypes } from "interfaces-mef-types/technical-element";
import {
  CONFORMANCE_ITEMS,
  CUMULATIVE_TARGET_SPECS,
  ELEMENT_CODE_BY_TYPE,
  MEASURE_ROLE_SPECS,
  RELATIVE_CRITERIA_SPECS,
  RI_CRITERIA_SPECS,
  RI_STEPS,
  RI_PERSONA_STEPS,
  type RiAbsoluteNumberKey,
  type RiAbsoluteStatisticKey,
  type RiRelativeKey,
  type AppTypeId,
  type ConformanceItem,
  type RiPersona,
  type RiStep,
} from "./riViewData";

interface CommentView {
  id: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  authorTitle?: string;
  when: string;
  createdAt: string;
  associatedSr?: string;
  section: string;
  targetLabel: string;
  text: string;
  severity: "MAJOR" | "MINOR" | "OBSERVATION";
  resolved: boolean;
  resolution?: string;
}

interface CcScore {
  applicable: number;
  met: number;
  warn: number;
  blocked: number;
  na: number;
  ready: number;
  total: number;
  percent: number;
}

const MS_PER_HOUR = 1000 * 60 * 60;
const MS_PER_DAY = MS_PER_HOUR * 24;

function initialsOf(name: string): string {
  const cleaned = name.startsWith("Dr. ") ? name.slice(4) : name;
  const parts = cleaned.split(" ").filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function relativeFrom(iso: string, now: Date): string {
  const diff = now.getTime() - new Date(iso).getTime();
  if (diff < MS_PER_HOUR) {
    const m = Math.max(1, Math.round(diff / (1000 * 60)));
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  if (diff < MS_PER_DAY) {
    const h = Math.round(diff / MS_PER_HOUR);
    return `${h} hour${h === 1 ? "" : "s"} ago`;
  }
  if (diff < MS_PER_DAY * 2) return "yesterday";
  const d = Math.round(diff / MS_PER_DAY);
  return `${d} days ago`;
}

function appTypeFromMef(ri: RiskIntegration): AppTypeId {
  return applicationContextOf(ri).applicationType === "BASELINE_RISK" ? "baseline_risk" : "fixed_risk_target";
}

function applicationContextOf(ri: RiskIntegration): RiApplicationContext {
  return ri.applicationContext ?? {
    applicationType: ri.riskSignificanceCriteria[0]?.applicationType ?? "FIXED_RISK_TARGET",
    linkedWorkbooks: {},
  };
}

function sameItem(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function withIncludedList(scope: RiskIntegration["scopeDefinition"], aspect: RiScopeAspect, list: string[]): RiskIntegration["scopeDefinition"] {
  if (aspect === "HAZARD_GROUP") return { ...scope, hazardGroups: list };
  if (aspect === "OPERATING_STATE") return { ...scope, plantOperatingStateRefs: list };
  if (aspect === "SOURCE") return { ...scope, radioactiveMaterialSources: list };
  return { ...scope, reactorModules: list };
}

function esqCoverage(upstream: RiUpstream, aspect: RiScopeAspect): string[] | undefined {
  const esqScope = upstream.esq?.modelIntegration?.scopeCoverage;
  if (esqScope === undefined || aspect === "MODULE") return undefined;
  if (aspect === "HAZARD_GROUP") return esqScope.hazardGroups;
  if (aspect === "OPERATING_STATE") return esqScope.plantOperatingStates;
  return esqScope.radionuclideSources;
}

function scopeLinked(upstream: RiUpstream, aspect: RiScopeAspect): boolean {
  return esqCoverage(upstream, aspect) !== undefined;
}

function esqScopeExclusions(upstream: RiUpstream, aspect: RiScopeAspect): RiScopeExclusion[] {
  return (upstream.esq?.modelIntegration?.scopeExclusions ?? [])
    .filter((exclusion) => exclusion.aspect === aspect)
    .map((exclusion) => ({ aspect, item: exclusion.item, reason: exclusion.reason }));
}

const LINKED_SCOPE_ASPECTS: RiScopeAspect[] = ["HAZARD_GROUP", "OPERATING_STATE", "SOURCE"];

function withScopeExclusions(scope: RiskIntegration["scopeDefinition"], list: RiScopeExclusion[]): RiskIntegration["scopeDefinition"] {
  if (list.length === 0 && scope.scopeExclusions === undefined) return scope;
  return { ...scope, scopeExclusions: list };
}

function scopeWithLinkedData(saved: RiskIntegration["scopeDefinition"], upstream: RiUpstream): RiskIntegration["scopeDefinition"] {
  return LINKED_SCOPE_ASPECTS.reduce((scope, aspect) => {
    const coverage = esqCoverage(upstream, aspect);
    if (coverage === undefined) return scope;
    const others = (scope.scopeExclusions ?? []).filter((e) => e.aspect !== aspect);
    return withScopeExclusions(withIncludedList(scope, aspect, [...coverage]), [...others, ...esqScopeExclusions(upstream, aspect)]);
  }, saved);
}

function scopeWithoutLinkedData(view: RiskIntegration["scopeDefinition"], upstream: RiUpstream): RiskIntegration["scopeDefinition"] {
  return LINKED_SCOPE_ASPECTS.reduce((scope, aspect) => {
    if (!scopeLinked(upstream, aspect)) return scope;
    return withScopeExclusions(withIncludedList(scope, aspect, []), (scope.scopeExclusions ?? []).filter((e) => e.aspect !== aspect));
  }, view);
}

function criteriaSetOf(ri: RiskIntegration): RiResolvedCriteriaSet {
  const set = ri.criteriaSet;
  if (set === undefined) return PUBLISHED_RI_CRITERIA;
  return { ...set, absolute: { ...PUBLISHED_RI_CRITERIA.absolute, ...set.absolute } };
}

function withAbsoluteCriteria(ri: RiskIntegration, fn: (a: RiResolvedAbsoluteCriteria) => RiResolvedAbsoluteCriteria): RiskIntegration {
  const set = criteriaSetOf(ri);
  return { ...ri, criteriaSet: { ...set, absolute: fn(set.absolute) } };
}

function withRelativeCriteria(ri: RiskIntegration, fn: (r: RiRelativeCriteria) => RiRelativeCriteria): RiskIntegration {
  const set = criteriaSetOf(ri);
  return { ...ri, criteriaSet: { ...set, relative: fn(set.relative) } };
}

function withAbsoluteField<K extends keyof RiResolvedAbsoluteCriteria>(a: RiResolvedAbsoluteCriteria, key: K, value: RiResolvedAbsoluteCriteria[K]): RiResolvedAbsoluteCriteria {
  const copy = { ...a };
  copy[key] = value;
  return copy;
}

function withRelativeField<K extends keyof RiRelativeCriteria>(r: RiRelativeCriteria, key: K, value: RiRelativeCriteria[K]): RiRelativeCriteria {
  const copy = { ...r };
  copy[key] = value;
  return copy;
}

function nextCriterion<T>(current: RiCriterionValue<T>, value: T, published: T): RiCriterionValue<T> {
  return value === published ? { value } : { value, justification: current.justification ?? "" };
}

function anchorChanged(anchor: RiFcAnchor, index: number): boolean {
  const published = PUBLISHED_RI_CRITERIA.absolute.fcAnchors[index];
  return published === undefined
    || anchor.doseRem !== published.doseRem
    || anchor.frequencyPerPlantYear !== published.frequencyPerPlantYear;
}

function nextAnchor(anchor: RiFcAnchor, index: number): RiFcAnchor {
  const base = { doseRem: anchor.doseRem, frequencyPerPlantYear: anchor.frequencyPerPlantYear };
  return anchorChanged(anchor, index) ? { ...base, justification: anchor.justification ?? "" } : base;
}

function targetChanged(target: RiCumulativeTarget): boolean {
  const published = PUBLISHED_RI_CRITERIA.absolute.cumulativeTargets.find((t) => t.id === target.id);
  return published === undefined || published.limitPerPlantYear !== target.limitPerPlantYear;
}

function nextTarget(target: RiCumulativeTarget): RiCumulativeTarget {
  const base = { id: target.id, limitPerPlantYear: target.limitPerPlantYear };
  return targetChanged(target) ? { ...base, justification: target.justification ?? "" } : base;
}

const STATISTIC_RANK: Record<RiStatistic, number> = { P05: 5, P50: 50, MEAN: 50, P95: 95 };

const PERCENT_KEYS: string[] = ["lbeTargetPercent", "sscCumulativePercent", "aggregatePercent", "individualPercent"];

interface CriteriaIssues {
  numbers: Partial<Record<RiAbsoluteNumberKey, string>>;
  statistics: Partial<Record<RiAbsoluteStatisticKey, string>>;
  anchors: (string | undefined)[];
  targets: Partial<Record<RiCumulativeTargetId, string>>;
  relative: Partial<Record<RiRelativeKey, string>>;
}

function numberIssue(key: string, value: number): string | undefined {
  if (!Number.isFinite(value) || value <= 0) return "Enter a value above zero.";
  if (PERCENT_KEYS.includes(key) && value > 100) return "Enter a share of 100% or less.";
  return undefined;
}

function criteriaIssues(set: RiResolvedCriteriaSet): CriteriaIssues {
  const a = set.absolute;
  const r = set.relative;
  const numbers: Partial<Record<RiAbsoluteNumberKey, string>> = {};
  for (const spec of Object.values(RI_CRITERIA_SPECS).flat()) {
    if (spec.kind !== "number") continue;
    const issue = numberIssue(spec.key, a[spec.key].value);
    if (issue !== undefined) numbers[spec.key] = issue;
  }
  if (numbers.dbeLowerPerPlantYear === undefined && a.dbeLowerPerPlantYear.value >= a.aooLowerPerPlantYear.value) {
    numbers.dbeLowerPerPlantYear = "Must be below the AOO lower bound.";
  }
  if (numbers.bdbeLowerPerPlantYear === undefined && a.bdbeLowerPerPlantYear.value >= a.dbeLowerPerPlantYear.value) {
    numbers.bdbeLowerPerPlantYear = "Must be below the DBE lower bound.";
  }
  const statistics: Partial<Record<RiAbsoluteStatisticKey, string>> = {};
  if (STATISTIC_RANK[a.bandLowerStatistic.value] >= STATISTIC_RANK[a.bandUpperStatistic.value]) {
    statistics.bandLowerStatistic = "Must be below the upper edge.";
  }
  const anchors = a.fcAnchors.map((anchor, index) => {
    if (!(anchor.doseRem > 0) || !(anchor.frequencyPerPlantYear > 0)) return "Enter a dose and a frequency above zero.";
    const previous = a.fcAnchors[index - 1];
    if (previous === undefined) return undefined;
    const ordered = anchor.doseRem >= previous.doseRem && anchor.frequencyPerPlantYear <= previous.frequencyPerPlantYear;
    const same = anchor.doseRem === previous.doseRem && anchor.frequencyPerPlantYear === previous.frequencyPerPlantYear;
    return ordered && !same ? undefined : "Must sit at a higher dose or a lower frequency than the anchor above.";
  });
  const targets: Partial<Record<RiCumulativeTargetId, string>> = {};
  for (const target of a.cumulativeTargets) {
    if (!(target.limitPerPlantYear > 0)) targets[target.id] = "Enter a value above zero.";
  }
  const relative: Partial<Record<RiRelativeKey, string>> = {};
  for (const spec of RELATIVE_CRITERIA_SPECS) {
    const issue = numberIssue(spec.key, r[spec.key].value);
    if (issue !== undefined) relative[spec.key] = issue;
  }
  if (relative.fussellVesely === undefined && r.fussellVesely.value >= 1) relative.fussellVesely = "Enter a value below 1.";
  if (relative.riskAchievementWorth === undefined && r.riskAchievementWorth.value <= 1) relative.riskAchievementWorth = "Enter a value above 1.";
  if (relative.individualPercent === undefined && r.individualPercent.value > r.aggregatePercent.value) {
    relative.individualPercent = "Must not exceed the aggregate share.";
  }
  return { numbers, statistics, anchors, targets, relative };
}

interface CriteriaReview {
  changed: number;
  unjustified: number;
  invalid: number;
}

function missing(justification: string | undefined): boolean {
  return justification === undefined || justification.trim().length === 0;
}

function criteriaReview(set: RiResolvedCriteriaSet, appType: AppTypeId): CriteriaReview {
  const issues = criteriaIssues(set);
  let changed = 0;
  let unjustified = 0;
  function count(isChanged: boolean, justification: string | undefined): void {
    if (!isChanged) return;
    changed += 1;
    if (missing(justification)) unjustified += 1;
  }
  if (appType === "baseline_risk") {
    for (const spec of RELATIVE_CRITERIA_SPECS) {
      const current = set.relative[spec.key];
      count(current.value !== PUBLISHED_RI_CRITERIA.relative[spec.key].value, current.justification);
    }
    return { changed, unjustified, invalid: Object.keys(issues.relative).length };
  }
  const a = set.absolute;
  for (const spec of Object.values(RI_CRITERIA_SPECS).flat()) {
    count(a[spec.key].value !== PUBLISHED_RI_CRITERIA.absolute[spec.key].value, a[spec.key].justification);
  }
  a.fcAnchors.forEach((anchor, index) => count(anchorChanged(anchor, index), anchor.justification));
  a.cumulativeTargets.forEach((target) => count(targetChanged(target), target.justification));
  const invalid = Object.keys(issues.numbers).length
    + Object.keys(issues.statistics).length
    + issues.anchors.filter((issue) => issue !== undefined).length
    + Object.keys(issues.targets).length;
  return { changed, unjustified, invalid };
}

function withFrequencyFloor(ri: RiskIntegration, value: number): RiskIntegration {
  const t = ri.reportingThresholds;
  const published = value === PUBLISHED_REPORTING_FLOORS.minimumReportingFrequencyPerPlantYear;
  return {
    ...ri,
    reportingThresholds: {
      ...t,
      minimumReportingFrequencyPerPlantYear: value,
      frequencyBasis: published ? "STANDARD_DEFAULT" : "JUSTIFIED_ALTERNATIVE",
      frequencyJustification: published ? undefined : t.frequencyJustification ?? "",
    },
  };
}

function withFrequencyJustification(ri: RiskIntegration, text: string): RiskIntegration {
  return { ...ri, reportingThresholds: { ...ri.reportingThresholds, frequencyJustification: text } };
}

function reportingFloorIssue(t: ReportingThresholds): string | undefined {
  return t.minimumReportingFrequencyPerPlantYear > 0 ? undefined : "Enter a value above zero.";
}

function reportingFloorReview(t: ReportingThresholds): CriteriaReview {
  const changed = t.minimumReportingFrequencyPerPlantYear !== PUBLISHED_REPORTING_FLOORS.minimumReportingFrequencyPerPlantYear;
  return {
    changed: changed ? 1 : 0,
    unjustified: changed && missing(t.frequencyJustification) ? 1 : 0,
    invalid: reportingFloorIssue(t) === undefined ? 0 : 1,
  };
}

function applicationCriteriaReview(ri: RiskIntegration, appType: AppTypeId): CriteriaReview {
  const criteria = criteriaReview(criteriaSetOf(ri), appType);
  const floor = reportingFloorReview(ri.reportingThresholds);
  return {
    changed: criteria.changed + floor.changed,
    unjustified: criteria.unjustified + floor.unjustified,
    invalid: criteria.invalid + floor.invalid,
  };
}

function nearlyEqual(a: number | undefined, b: number | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return Math.abs(a - b) <= 0.01 * Math.max(Math.abs(a), Math.abs(b));
}

function sameReceptor(a: RcMetricReceptor, b: RcMetricReceptor): boolean {
  if (a.kind === "AVERAGE_BEYOND_EAB" && b.kind === "AVERAGE_BEYOND_EAB") return nearlyEqual(a.distanceKm, b.distanceKm);
  if (a.kind === "WITHIN_RADIUS" && b.kind === "WITHIN_RADIUS") return nearlyEqual(a.radiusKm, b.radiusKm);
  if (a.kind === "OTHER" && b.kind === "OTHER") return a.description.trim().toLowerCase() === b.description.trim().toLowerCase();
  return a.kind === b.kind;
}

function measureIssues(measure: ConsequenceMeasure): string[] {
  return measure.name.trim().length === 0 ? ["Name the measure."] : [];
}

type RiMeasureRoleSpec = (typeof MEASURE_ROLE_SPECS)[number];

function measureFromPreset(role: RiMeasureRoleSpec): ConsequenceMeasure {
  const preset = rcMetricPresets.find((p) => p.key === role.preset);
  if (preset === undefined) return { name: role.label, role: role.id };
  const metric = structuredClone(preset.metric);
  return {
    name: metric.name,
    role: role.id,
    quantity: metric.quantity,
    receptor: metric.receptor,
    window: metric.window,
    protectiveActionsCredited: metric.protectiveActionsCredited,
  };
}

type RiMeasureSource = { kind: "RC"; metric: RcConsequenceMetric } | { kind: "TYPED" };

function rcMetricsOf(rc: RadiologicalConsequenceAnalysis | undefined): RcConsequenceMetric[] {
  return rc?.scope.metrics ?? [];
}

function measureSourceOf(measure: ConsequenceMeasure, rc: RadiologicalConsequenceAnalysis | undefined): RiMeasureSource {
  const chosen = measure.resultsFrom;
  if (chosen?.kind === "TYPED") return { kind: "TYPED" };
  const metrics = rcMetricsOf(rc);
  const quantity = measure.quantity;
  const receptor = measure.receptor;
  const metric = (chosen === undefined ? undefined : metrics.find((m) => m.id === chosen.metricId))
    ?? (quantity === undefined || receptor === undefined ? undefined : metrics.find((m) => m.quantity === quantity && sameReceptor(m.receptor, receptor)));
  return metric === undefined ? { kind: "TYPED" } : { kind: "RC", metric };
}

function roleMeasureOf(measures: ConsequenceMeasure[], role: RiMeasureRoleSpec): ConsequenceMeasure {
  return measures.find((m) => m.role === role.id) ?? measureFromPreset(role);
}

interface RiMeasureUnit {
  choices: string[];
  unit: string;
}

function measureUnitOf(ri: RiskIntegration, measure: ConsequenceMeasure, rc: RadiologicalConsequenceAnalysis | undefined): RiMeasureUnit {
  const source = measureSourceOf(measure, rc);
  const quantity = source.kind === "RC" ? source.metric.quantity : measure.quantity;
  const published = source.kind === "RC" ? rcMetricUnit(source.metric) : quantity === undefined ? "" : rcMetricUnit({ quantity, customUnit: measure.customUnit });
  const results = ri.inputs?.consequences.find((c) => c.measure === measure.name)?.unit;
  if (quantity === "INDIVIDUAL_DOSE") return { choices: DOSE_UNITS, unit: doseUnitOf(measure.unit) ?? doseUnitOf(results) ?? published };
  if (source.kind === "RC" || appTypeFromMef(ri) !== "baseline_risk") return { choices: [], unit: published };
  const unit = measure.unit ?? results ?? published;
  return { choices: unit.length === 0 || MEASURE_UNITS.includes(unit) ? ["", ...MEASURE_UNITS] : ["", ...MEASURE_UNITS, unit], unit };
}

function measuresInUse(ri: RiskIntegration): ConsequenceMeasure[] {
  const measures = ri.scopeDefinition.consequenceMeasures;
  if (appTypeFromMef(ri) === "baseline_risk") return measures;
  return MEASURE_ROLE_SPECS.map((role) => roleMeasureOf(measures, role));
}

function typedMeasuresInUse(ri: RiskIntegration, rc: RadiologicalConsequenceAnalysis | undefined): ConsequenceMeasure[] {
  return measuresInUse(ri).filter((m) => m.name.trim().length > 0 && measureSourceOf(m, rc).kind === "TYPED");
}

function roleRcMetrics(ri: RiskIntegration, role: RiMeasureRoleSpec, rc: RadiologicalConsequenceAnalysis | undefined): RcConsequenceMetric[] {
  const quantity = measureFromPreset(role).quantity;
  const source = measureSourceOf(roleMeasureOf(ri.scopeDefinition.consequenceMeasures, role), rc);
  return rcMetricsOf(rc).filter((m) => m.quantity === quantity || (source.kind === "RC" && source.metric.id === m.id));
}

function rcMetricsToAdd(ri: RiskIntegration, rc: RadiologicalConsequenceAnalysis | undefined): RcConsequenceMetric[] {
  const taken: string[] = [];
  for (const measure of ri.scopeDefinition.consequenceMeasures) {
    const source = measureSourceOf(measure, rc);
    if (source.kind === "RC") taken.push(source.metric.id);
  }
  return rcMetricsOf(rc).filter((m) => !taken.includes(m.id));
}

function withMeasures(ri: RiskIntegration, fn: (list: ConsequenceMeasure[]) => ConsequenceMeasure[]): RiskIntegration {
  return { ...ri, scopeDefinition: { ...ri.scopeDefinition, consequenceMeasures: fn(ri.scopeDefinition.consequenceMeasures) } };
}

function withRoleResultsFrom(ri: RiskIntegration, role: RiMeasureRoleSpec, resultsFrom: RiMeasureResultsFrom): RiskIntegration {
  return withMeasures(ri, (list) => {
    const index = list.findIndex((m) => m.role === role.id);
    return index < 0
      ? [...list, { ...measureFromPreset(role), resultsFrom }]
      : list.map((m, i) => (i === index ? { ...m, resultsFrom } : m));
  });
}

function withResultsRelabeled(ri: RiskIntegration, measure: string, unit: string): RiskIntegration {
  const inputs = ri.inputs;
  if (inputs === undefined) return ri;
  return {
    ...ri,
    inputs: {
      ...inputs,
      consequences: inputs.consequences.map((c) => {
        if (c.manual === undefined || c.measure !== measure || c.unit === unit) return c;
        return { ...c, unit, statistics: { ...c.statistics, exceedances: statsInUnit(c.statistics, c.unit, unit).exceedances } };
      }),
    },
  };
}

function withRoleUnit(ri: RiskIntegration, role: RiMeasureRoleSpec, unit: string): RiskIntegration {
  const measures = ri.scopeDefinition.consequenceMeasures;
  const index = measures.findIndex((m) => m.role === role.id);
  const out = withMeasures(ri, (list) => (index < 0 ? [...list, { ...measureFromPreset(role), unit }] : list.map((m, i) => (i === index ? { ...m, unit } : m))));
  return withResultsRelabeled(out, roleMeasureOf(measures, role).name, unit);
}

function withMeasureUnit(ri: RiskIntegration, index: number, unit: string): RiskIntegration {
  const measure = ri.scopeDefinition.consequenceMeasures[index];
  const next = unit.trim();
  if (measure === undefined || measure.unit === next) return ri;
  return withResultsRelabeled(withMeasures(ri, (list) => list.map((m, i) => (i === index ? { ...m, unit: next } : m))), measure.name, next);
}

function freeMeasureName(base: string, measures: ConsequenceMeasure[]): string {
  let name = base;
  for (let n = 2; measures.some((m) => sameItem(m.name, name)); n += 1) name = `${base} ${n}`;
  return name;
}

function withTypedMeasureAdded(ri: RiskIntegration): RiskIntegration {
  return withMeasures(ri, (list) => [...list, { name: "", resultsFrom: { kind: "TYPED" } }]);
}

function withRcMeasureAdded(ri: RiskIntegration, metric: RcConsequenceMetric): RiskIntegration {
  return withMeasures(ri, (list) => {
    const measure: ConsequenceMeasure = {
      name: freeMeasureName(metric.name, list),
      quantity: metric.quantity,
      receptor: metric.receptor,
      protectiveActionsCredited: metric.protectiveActionsCredited,
      resultsFrom: { kind: "RC", metricId: metric.id },
    };
    if (metric.customUnit !== undefined) measure.customUnit = metric.customUnit;
    if (metric.window !== undefined) measure.window = metric.window;
    return [...list, measure];
  });
}

function withMeasureRemoved(ri: RiskIntegration, index: number): RiskIntegration {
  const name = ri.scopeDefinition.consequenceMeasures[index]?.name;
  const out = withMeasures(ri, (list) => list.filter((_, i) => i !== index));
  const inputs = ri.inputs;
  if (name === undefined || inputs === undefined) return out;
  const kept: RiInputs = { ...inputs, consequences: inputs.consequences.filter((c) => c.manual === undefined || c.measure !== name) };
  if (inputs.unavailable !== undefined) kept.unavailable = inputs.unavailable.filter((u) => u.measure !== name);
  return { ...out, inputs: kept };
}

function measureNameFree(measures: ConsequenceMeasure[], index: number, name: string): boolean {
  const next = name.trim();
  return next.length > 0 && !measures.some((m, i) => i !== index && sameItem(m.name, next));
}

function withMeasureRenamed(ri: RiskIntegration, index: number, name: string): RiskIntegration {
  const measures = ri.scopeDefinition.consequenceMeasures;
  const from = measures[index]?.name;
  const next = name.trim();
  if (from === undefined || next === from || !measureNameFree(measures, index, next)) return ri;
  const out: RiskIntegration = withMeasures(ri, (list) => list.map((m, i) => (i === index ? { ...m, name: next } : m)));
  const inputs = ri.inputs;
  if (inputs !== undefined) {
    const renamed: RiInputs = { ...inputs, consequences: inputs.consequences.map((c) => (c.measure === from ? { ...c, measure: next } : c)) };
    if (inputs.unavailable !== undefined) renamed.unavailable = inputs.unavailable.map((u) => (u.measure === from ? { ...u, measure: next } : u));
    out.inputs = renamed;
  }
  const dispatch = ri.riskIntegrationFeedbackDispatch;
  const feedback = dispatch?.radiologicalConsequenceFeedback;
  const metricFeedback = feedback?.metricFeedback;
  if (dispatch !== undefined && feedback !== undefined && metricFeedback !== undefined) {
    out.riskIntegrationFeedbackDispatch = {
      ...dispatch,
      radiologicalConsequenceFeedback: { ...feedback, metricFeedback: metricFeedback.map((r) => (r.metric === from ? { ...r, metric: next } : r)) },
    };
  }
  return out;
}

const Z95 = 1.6448536269514722;

function statsOf(mean: number, p05?: number, p50?: number, p95?: number): RiFrequencyStats {
  const stats: RiFrequencyStats = { mean };
  if (p05 !== undefined) stats.p05 = p05;
  if (p50 !== undefined) stats.p50 = p50;
  if (p95 !== undefined) stats.p95 = p95;
  return stats;
}

function quantificationStats(q: EventSequenceFamilyQuantification): RiFrequencyStats {
  const bounds = lognormalBounds(q.frequencyDistribution);
  return statsOf(meanFrequencyValue(q.meanFrequency), q.percentile05 ?? bounds?.p05, q.percentile50 ?? bounds?.mean, q.percentile95 ?? bounds?.p95);
}

function sigmaOf(stats: RiFrequencyStats): number {
  const { p05, p95 } = stats;
  if (p05 === undefined || p95 === undefined || !(p05 > 0) || !(p95 > p05)) return 0;
  return Math.log(p95 / p05) / (2 * Z95);
}

function combineFrequencies(parts: RiFrequencyStats[]): RiFrequencyStats {
  const mean = parts.reduce((total, s) => total + s.mean, 0);
  const variance = parts.reduce((total, s) => {
    const sigma = sigmaOf(s);
    return total + s.mean * s.mean * (Math.exp(sigma * sigma) - 1);
  }, 0);
  const total = Number(mean.toPrecision(12));
  if (!(mean > 0) || !(variance > 0)) return { mean: total };
  const s2 = Math.log(1 + variance / (mean * mean));
  const sigma = Math.sqrt(s2);
  const mu = Math.log(mean) - s2 / 2;
  const approx = (value: number): number => Number(value.toPrecision(3));
  return { mean: total, p05: approx(Math.exp(mu - Z95 * sigma)), p50: approx(Math.exp(mu)), p95: approx(Math.exp(mu + Z95 * sigma)) };
}

function familyInput(family: EventSequenceFamily, esq: EventSequenceQuantification | undefined): RiInputFamily {
  const parts = (esq?.familyQuantifications ?? []).filter((q) => (q.eventSequenceFamilyReference?.entityId ?? q.eventSequenceFamilyRef) === family.uuid);
  const first = parts[0];
  const frequency = parts.length > 1
    ? combineFrequencies(parts.map(quantificationStats))
    : first !== undefined
      ? quantificationStats(first)
      : family.meanFrequency !== undefined ? { mean: meanFrequencyValue(family.meanFrequency) } : undefined;
  const source: RiFrequencySource | undefined = parts.length > 0 ? "ESQ" : family.meanFrequency !== undefined ? "ES" : undefined;
  const input: RiInputFamily = {
    id: family.uuid,
    name: family.name,
    plantOperatingStateId: family.representativePlantOperatingStateId,
    initiatingEventId: family.representativeInitiatingEventId,
    releaseCategoryIds: [...(family.releaseCategoryIds ?? [])],
    endState: family.endState,
    memberSequenceIds: [...family.memberSequenceIds],
    quantificationIds: parts.map((q) => q.uuid),
    included: true,
  };
  if (source !== undefined) input.frequencySource = source;
  if (frequency !== undefined) {
    input.imported = frequency;
    input.frequency = { ...frequency };
  }
  return input;
}

function sequenceInput(sequence: EventSequence, es: EventSequenceAnalysis, esq: EventSequenceQuantification | undefined, familyOf: Map<string, string>): RiInputSequence {
  const estimate = (esq?.sequenceFrequencyEstimates ?? []).find((e) => e.eventSequenceRef === sequence.uuid);
  const tree = (es.eventTrees ?? []).find((t) => t.uuid === sequence.eventTreeId);
  const frequency = estimate !== undefined
    ? statsOf(meanFrequencyValue(estimate.meanFrequency), estimate.percentile05, estimate.percentile50, estimate.percentile95)
    : sequence.meanFrequency !== undefined ? { mean: meanFrequencyValue(sequence.meanFrequency) } : undefined;
  const familyId = sequence.sequenceFamilyId ?? familyOf.get(sequence.uuid);
  const input: RiInputSequence = {
    id: sequence.uuid,
    name: sequence.name,
    plantOperatingStateId: sequence.plantOperatingStateId,
    initiatingEventId: sequence.initiatingEventId,
    topEvents: Object.entries(sequence.functionalEventStates ?? {}).flatMap(([key, state]) => {
      if (isEventTreeBranchState(state)) return [];
      const event = tree?.functionalEvents[key];
      return [{ event: event?.label ?? event?.name ?? key, state }];
    }),
    endState: sequence.endState,
    reactorSourceCombinations: [...(sequence.affectedReactorSourceCombinations ?? [])],
  };
  if (familyId !== undefined) input.familyId = familyId;
  if (sequence.releaseCategoryId !== undefined) input.releaseCategoryId = sequence.releaseCategoryId;
  if (frequency !== undefined) {
    input.frequencySource = estimate !== undefined ? "ESQ" : "ES";
    input.imported = frequency;
    input.frequency = { ...frequency };
  }
  return input;
}

function cloneConsequenceStats(stats: RiConsequenceStats): RiConsequenceStats {
  const copy: RiConsequenceStats = {
    percentiles: stats.percentiles.map((p) => ({ percentile: p.percentile, value: p.value })),
    exceedances: stats.exceedances.map((x) => ({ threshold: x.threshold, probability: x.probability })),
  };
  if (stats.mean !== undefined) copy.mean = stats.mean;
  return copy;
}

function consequenceInputs(ri: RiskIntegration, rc: RadiologicalConsequenceAnalysis): RiInputConsequence[] {
  const metrics = rc.scope.metrics ?? [];
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
  const measureOf = new Map<string, string>();
  for (const measure of measuresInUse(ri)) {
    const source = measureSourceOf(measure, rc);
    if (source.kind === "RC" && !measureOf.has(source.metric.id)) measureOf.set(source.metric.id, measure.name);
  }
  function row(categoryId: string, metricId: string, measure: string, unit: string, stats: RiConsequenceStats): RiInputConsequence {
    const sourceTermId = categories.find((c) => c.releaseCategory === categoryId)?.sourceTermDefinitionRef;
    const input: RiInputConsequence = {
      releaseCategoryId: categoryId,
      measure,
      rcMetricId: metricId,
      unit,
      imported: stats,
      statistics: cloneConsequenceStats(stats),
    };
    if (sourceTermId !== undefined) input.sourceTermId = sourceTermId;
    return input;
  }
  const results = rc.consequenceQuantification.caseRecords?.results ?? [];
  if (results.length > 0) {
    return results.flatMap((r) => {
      const measure = measureOf.get(r.metricId);
      return measure === undefined ? [] : [row(r.categoryId, r.metricId, measure, r.unit, cloneConsequenceStats(r.statistics))];
    });
  }
  const rows: RiInputConsequence[] = [];
  for (const entry of rc.consequenceQuantification.eventSequenceConsequences) {
    const categoryId = entry.releaseCategoryReference;
    if (categoryId === undefined) continue;
    for (const result of entry.consequenceResults) {
      const metricId = metrics.find((m) => m.name === result.metric)?.id ?? result.metric;
      const measure = measureOf.get(metricId);
      if (measure === undefined) continue;
      if (rows.some((r) => r.releaseCategoryId === categoryId && r.rcMetricId === metricId)) continue;
      const bounds = lognormalBounds(result.uncertaintyDistribution);
      const percentiles = bounds === undefined ? [] : [
        { percentile: 5, value: bounds.p05 },
        { percentile: 50, value: bounds.mean },
        { percentile: 95, value: bounds.p95 },
      ];
      rows.push(row(categoryId, metricId, measure, result.unit ?? "", { mean: result.meanValue, percentiles, exceedances: [] }));
    }
  }
  return rows;
}

interface RiLinkedRows {
  families: RiInputFamily[];
  sequences: RiInputSequence[];
  contributors: RiInputContributor[];
  importance: RiInputImportance[];
}

function riLinkedRows(es: EventSequenceAnalysis | undefined, esq: EventSequenceQuantification | undefined): RiLinkedRows {
  const familyOf = new Map<string, string>();
  for (const family of es?.eventSequenceFamilies ?? []) {
    for (const member of family.memberSequenceIds) familyOf.set(member, family.uuid);
  }
  return {
    families: es === undefined ? [] : es.eventSequenceFamilies.map((family) => familyInput(family, esq)),
    sequences: es === undefined ? [] : es.eventSequences.map((sequence) => sequenceInput(sequence, es, esq, familyOf)),
    contributors: (esq?.familyQuantifications ?? []).flatMap((q) => (q.contributionBreakdown ?? []).map((c): RiInputContributor => ({
      familyId: q.eventSequenceFamilyReference?.entityId ?? q.eventSequenceFamilyRef,
      quantificationId: q.uuid,
      quantificationMean: meanFrequencyValue(q.meanFrequency),
      name: c.contributorRef,
      type: c.contributorType,
      fraction: c.fractionalContribution,
    }))),
    importance: (esq?.importanceAnalyses ?? []).flatMap((analysis) => analysis.measures.map((m) => importanceInput(analysis, m))),
  };
}

function importanceInput(analysis: ImportanceAnalysisRecord, m: ImportanceMeasureEntry): RiInputImportance {
  const row: RiInputImportance = { analysisId: analysis.uuid, scope: analysis.scope, entityType: m.entityType, entity: m.entityRef };
  if (analysis.familyRef !== undefined) row.familyRef = analysis.familyRef;
  if (analysis.sequenceRef !== undefined) row.sequenceRef = analysis.sequenceRef;
  if (m.systemRef !== undefined) row.systemRef = m.systemRef;
  if (m.fussellVesely !== undefined) row.fussellVesely = m.fussellVesely;
  if (m.riskAchievementWorth !== undefined) row.riskAchievementWorth = m.riskAchievementWorth;
  if (m.riskReductionWorth !== undefined) row.riskReductionWorth = m.riskReductionWorth;
  if (m.birnbaum !== undefined) row.birnbaum = m.birnbaum;
  return row;
}

function withFrequencyStat(stats: RiFrequencyStats | undefined, key: "mean" | "p05" | "p50" | "p95", value: number | undefined): RiFrequencyStats | undefined {
  if (key === "mean") return value === undefined ? undefined : statsOf(value, stats?.p05, stats?.p50, stats?.p95);
  if (stats === undefined) return undefined;
  return statsOf(
    stats.mean,
    key === "p05" ? value : stats.p05,
    key === "p50" ? value : stats.p50,
    key === "p95" ? value : stats.p95,
  );
}

function withInputs(ri: RiskIntegration, fn: (inputs: RiInputs) => RiInputs): RiskIntegration {
  return ri.inputs === undefined ? ri : { ...ri, inputs: fn(ri.inputs) };
}

type RiInputCard = "sequences" | "families" | "consequences";

interface RiInputProblem {
  card: RiInputCard;
  key: string;
  text: string;
}

const PERCENTILE_ORDER_PROBLEM = "The 5th, 50th and 95th percentiles must increase.";

function outOfOrder(values: (number | undefined)[]): boolean {
  const known = values.filter((v): v is number => v !== undefined);
  return known.some((v, i) => i > 0 && v < (known[i - 1] ?? v));
}

function resultHasValue(statistics: RiConsequenceStats): boolean {
  return statistics.mean !== undefined || statistics.percentiles.length > 0 || statistics.exceedances.length > 0;
}

function resultKey(measure: string, category: string): string {
  return `${measure}|${category}`;
}

function riInputProblems(ri: RiskIntegration): RiInputProblem[] {
  const inputs = ri.inputs;
  if (inputs === undefined) return [];
  const problems: RiInputProblem[] = [];
  for (const entry of riChain(inputs).families) {
    const family = entry.family;
    const typed = family.manual !== undefined;
    const releases = family.endState === EndState.RADIONUCLIDE_RELEASE;
    const flag = (text: string): void => {
      problems.push({ card: "families", key: family.id, text });
    };
    if (typed && family.name.trim().length === 0) flag("Enter the family name.");
    if (releases && family.frequency === undefined) flag(typed ? "Enter the mean frequency." : "ESQ and ES give no frequency.");
    if (family.frequency !== undefined && outOfOrder([family.frequency.p05, family.frequency.p50, family.frequency.p95])) flag(PERCENTILE_ORDER_PROBLEM);
    if (releases && family.releaseCategoryIds.length === 0) flag(typed ? "Enter the release category." : "ES gives no release category.");
    if (entry.members.some((member) => member.sequence.familyShare !== undefined) && shareText(entry.shareTotal) !== shareText(1)) {
      problems.push({ card: "sequences", key: family.id, text: `The shares add to ${shareText(entry.shareTotal)}. They must add to ${shareText(1)}.` });
    }
  }
  const fixed = appTypeFromMef(ri) === "fixed_risk_target";
  const categories = chainCategories(inputs);
  for (const measure of measuresInUse(ri)) {
    const results = categories.map((category) => ({ category, result: chainResult(inputs, category, measure.name) }));
    const started = results.some(({ result }) => result !== undefined && resultHasValue(result.statistics));
    for (const { category, result } of results) {
      const key = resultKey(measure.name, category);
      if (result === undefined || !resultHasValue(result.statistics)) {
        if (fixed && started) problems.push({ card: "consequences", key, text: "No result." });
        continue;
      }
      const percentiles = [...result.statistics.percentiles].sort((a, b) => a.percentile - b.percentile).map((p) => p.value);
      if (outOfOrder(percentiles)) problems.push({ card: "consequences", key, text: PERCENTILE_ORDER_PROBLEM });
    }
  }
  return problems;
}

function emptyInputs(): RiInputs {
  return { sources: [], families: [], sequences: [], consequences: [] };
}

function withInputsCreated(ri: RiskIntegration, fn: (inputs: RiInputs) => RiInputs): RiskIntegration {
  return { ...ri, inputs: fn(ri.inputs ?? emptyInputs()) };
}

function withSequenceRenamed(ri: RiskIntegration, from: string, to: string): RiskIntegration {
  const next = to.trim();
  const inputs = ri.inputs;
  if (inputs === undefined || next.length === 0 || next === from || inputs.sequences.some((s) => s.id !== from && sameItem(s.id, next))) return ri;
  const renamed: RiInputs = {
    ...inputs,
    sequences: inputs.sequences.map((s) => (s.id === from ? { ...s, id: next } : s)),
    families: inputs.families.map((f) => (f.memberSequenceIds.includes(from) ? { ...f, memberSequenceIds: f.memberSequenceIds.map((id) => (id === from ? next : id)) } : f)),
  };
  if (inputs.importance !== undefined) renamed.importance = inputs.importance.map((m) => (m.sequenceRef === from ? { ...m, sequenceRef: next } : m));
  return { ...ri, inputs: renamed };
}

function sequenceCodeFree(inputs: RiInputs | undefined, from: string, to: string): boolean {
  const next = to.trim();
  return next.length > 0 && !(inputs?.sequences ?? []).some((s) => s.id !== from && sameItem(s.id, next));
}

function withTypedFamilyAdded(ri: RiskIntegration): RiskIntegration {
  return withInputsCreated(ri, (inputs) => {
    const family: RiInputFamily = {
      id: nextId("FAM", inputs.families.map((f) => f.id)),
      name: "",
      plantOperatingStateId: "",
      initiatingEventId: "",
      releaseCategoryIds: [],
      endState: EndState.SUCCESSFUL_MITIGATION,
      memberSequenceIds: [],
      quantificationIds: [],
      included: true,
      manual: { source: "" },
    };
    return { ...inputs, families: [...inputs.families, family] };
  });
}

function withTypedResultsInUse(before: RiInputs, after: RiInputs): RiInputs {
  const was = chainCategories(before);
  const now = chainCategories(after);
  const gone = was.filter((category) => !now.includes(category));
  if (gone.length === 0) return after;
  const added = now.filter((category) => !was.includes(category));
  const renamed = gone.length === 1 && added.length === 1 ? added[0] : undefined;
  const target = renamed === undefined || after.consequences.some((c) => c.releaseCategoryId === renamed) ? undefined : renamed;
  return {
    ...after,
    consequences: after.consequences.flatMap((c) => {
      if (c.manual === undefined || !gone.includes(c.releaseCategoryId)) return [c];
      return target === undefined ? [] : [{ ...c, releaseCategoryId: target }];
    }),
  };
}

function withFamilyPatched(ri: RiskIntegration, id: string, patch: Pick<RiInputFamily, "name"> | Pick<RiInputFamily, "endState" | "releaseCategoryIds">): RiskIntegration {
  return withInputs(ri, (inputs) => withTypedResultsInUse(inputs, { ...inputs, families: inputs.families.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
}

function withFamilyFrequency(ri: RiskIntegration, id: string, key: "mean" | "p05" | "p50" | "p95", value: number | undefined): RiskIntegration {
  return withInputs(ri, (inputs) => ({
    ...inputs,
    families: inputs.families.map((f) => {
      if (f.id !== id) return f;
      const { frequency: current, ...rest } = f;
      const frequency = withFrequencyStat(current, key, value);
      return frequency === undefined ? rest : { ...rest, frequency };
    }),
  }));
}

function withFamilyRemoved(ri: RiskIntegration, id: string): RiskIntegration {
  return withInputs(ri, (inputs) => {
    const members = new Set(inputs.families.find((f) => f.id === id)?.memberSequenceIds ?? []);
    return withTypedResultsInUse(inputs, {
      ...inputs,
      families: inputs.families.filter((f) => f.id !== id),
      sequences: inputs.sequences.filter((s) => s.familyId !== id && !members.has(s.id)),
      ...(inputs.contributors === undefined ? {} : { contributors: inputs.contributors.filter((c) => c.manual === undefined || c.familyId !== id) }),
      ...(inputs.importance === undefined ? {} : { importance: inputs.importance.filter((m) => m.manual === undefined || m.familyRef !== id) }),
    });
  });
}

function withTypedSequenceAdded(ri: RiskIntegration, familyId: string): RiskIntegration {
  return withInputs(ri, (inputs) => {
    const family = inputs.families.find((f) => f.id === familyId);
    if (family === undefined) return inputs;
    const sequence: RiInputSequence = {
      id: nextId("SEQ", inputs.sequences.map((s) => s.id)),
      name: "",
      familyId,
      plantOperatingStateId: "",
      initiatingEventId: "",
      topEvents: [],
      endState: family.endState,
      reactorSourceCombinations: [],
      manual: { source: "" },
    };
    return {
      ...inputs,
      sequences: [...inputs.sequences, sequence],
      families: inputs.families.map((f) => (f.id === familyId ? { ...f, memberSequenceIds: [...f.memberSequenceIds, sequence.id] } : f)),
    };
  });
}

function withSequencePatched(ri: RiskIntegration, id: string, patch: Pick<RiInputSequence, "plantOperatingStateId"> | Pick<RiInputSequence, "initiatingEventId"> | Pick<RiInputSequence, "topEvents">): RiskIntegration {
  return withInputs(ri, (inputs) => ({ ...inputs, sequences: inputs.sequences.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
}

function withSequenceShare(ri: RiskIntegration, id: string, share: number | undefined): RiskIntegration {
  return withInputs(ri, (inputs) => ({
    ...inputs,
    sequences: inputs.sequences.map((s) => {
      if (s.id !== id) return s;
      const { familyShare: _current, ...rest } = s;
      return share === undefined ? rest : { ...rest, familyShare: share };
    }),
  }));
}

function withSequenceRemoved(ri: RiskIntegration, id: string): RiskIntegration {
  return withInputs(ri, (inputs) => ({
    ...inputs,
    sequences: inputs.sequences.filter((s) => s.id !== id),
    families: inputs.families.map((f) => (f.memberSequenceIds.includes(id) ? { ...f, memberSequenceIds: f.memberSequenceIds.filter((member) => member !== id) } : f)),
  }));
}

function withTypedResult(
  ri: RiskIntegration,
  category: string,
  measure: string,
  unit: string,
  edit: (statistics: RiConsequenceStats, unit: string) => RiConsequenceStats,
): RiskIntegration {
  return withInputsCreated(ri, (inputs) => {
    const index = inputs.consequences.findIndex((c) => c.releaseCategoryId === category && c.measure === measure);
    const current = index < 0 ? undefined : inputs.consequences[index];
    const statistics = edit(current === undefined ? { percentiles: [], exceedances: [] } : statsInUnit(current.statistics, current.unit, unit), unit);
    if (!resultHasValue(statistics)) return { ...inputs, consequences: inputs.consequences.filter((_, i) => i !== index) };
    if (current !== undefined) return { ...inputs, consequences: inputs.consequences.map((c, i) => (i === index ? { ...c, unit, statistics } : c)) };
    const row: RiInputConsequence = {
      releaseCategoryId: category,
      measure,
      rcMetricId: nextId("M", inputs.consequences.filter((c) => c.manual !== undefined).map((c) => c.rcMetricId)),
      unit,
      statistics,
      manual: { source: "" },
    };
    return { ...inputs, consequences: [...inputs.consequences, row] };
  });
}

type RiCategory = "AOO" | "DBE" | "BDBE";

interface RiCategoryBounds {
  aoo: number;
  dbe: number;
  floor: number;
}

type RiDoseState = "value" | "no-release" | "not-reported" | "no-measure";

interface RiFamilyDose {
  state: RiDoseState;
  rem?: number;
}

interface RiFamilyCategory {
  family: RiInputFamily;
  category?: RiCategory;
  below: boolean;
  also: RiCategory[];
  highConsequence?: boolean;
}

function frequencyAt(stats: RiFrequencyStats | undefined, statistic: RiStatistic): number | undefined {
  if (stats === undefined) return undefined;
  switch (statistic) {
    case "MEAN": return stats.mean;
    case "P05": return stats.p05;
    case "P50": return stats.p50;
    case "P95": return stats.p95;
  }
}

function consequenceAt(stats: RiConsequenceStats, statistic: RiStatistic): number | undefined {
  switch (statistic) {
    case "MEAN": return stats.mean;
    case "P05": return stats.percentiles.find((p) => p.percentile === 5)?.value;
    case "P50": return stats.percentiles.find((p) => p.percentile === 50)?.value;
    case "P95": return stats.percentiles.find((p) => p.percentile === 95)?.value;
  }
}

type RiDoseUnit = "Sv" | "mSv" | "rem" | "mrem";

const DOSE_UNITS: RiDoseUnit[] = ["Sv", "mSv", "rem", "mrem"];

const PER_EVENT = "per event";

const MEASURE_UNITS: string[] = [...DOSE_UNITS, "person-Sv", "person-rem", PER_EVENT, "km²", "USD"];

const REM_PER_DOSE_UNIT: Record<RiDoseUnit, number> = { Sv: 100, mSv: 0.1, rem: 1, mrem: 0.001 };

function doseUnitOf(unit: string | undefined): RiDoseUnit | undefined {
  return DOSE_UNITS.find((known) => known === unit);
}

function remPerUnit(unit: string): number | undefined {
  const known = doseUnitOf(unit);
  return known === undefined ? undefined : REM_PER_DOSE_UNIT[known];
}

function statsInUnit(stats: RiConsequenceStats, from: string, to: string): RiConsequenceStats {
  const source = remPerUnit(from);
  const target = remPerUnit(to);
  if (from === to || source === undefined || target === undefined) return stats;
  const scaled = (value: number): number => Number(((value * source) / target).toPrecision(12));
  const out: RiConsequenceStats = {
    percentiles: stats.percentiles.map((p) => ({ percentile: p.percentile, value: scaled(p.value) })),
    exceedances: stats.exceedances.map((x) => ({ threshold: scaled(x.threshold), probability: x.probability })),
  };
  if (stats.mean !== undefined) out.mean = scaled(stats.mean);
  return out;
}

function categoryBounds(a: RiResolvedAbsoluteCriteria): RiCategoryBounds {
  return { aoo: a.aooLowerPerPlantYear.value, dbe: a.dbeLowerPerPlantYear.value, floor: a.bdbeLowerPerPlantYear.value };
}

function categoryAt(value: number, bounds: RiCategoryBounds): RiCategory | undefined {
  if (value >= bounds.aoo) return "AOO";
  if (value >= bounds.dbe) return "DBE";
  if (value >= bounds.floor) return "BDBE";
  return undefined;
}

function bandCategories(lower: number, upper: number, bounds: RiCategoryBounds): RiCategory[] {
  const ranges: [RiCategory, number, number][] = [
    ["AOO", bounds.aoo, Number.POSITIVE_INFINITY],
    ["DBE", bounds.dbe, bounds.aoo],
    ["BDBE", bounds.floor, bounds.dbe],
  ];
  return ranges.filter(([, low, high]) => upper >= low && lower < high).map(([category]) => category);
}

function familyDose(ri: RiskIntegration, family: RiInputFamily, statistic: RiStatistic): RiFamilyDose {
  if (family.endState !== EndState.RADIONUCLIDE_RELEASE) return { state: "no-release" };
  const measure = measuresInUse(ri).find((m) => m.role === "EAB_DOSE");
  if (measure === undefined) return { state: "no-measure" };
  const values: number[] = [];
  for (const category of family.releaseCategoryIds) {
    const result = chainResult(ri.inputs, category, measure.name);
    const value = result === undefined ? undefined : consequenceAt(result.statistics, statistic);
    const factor = result === undefined ? undefined : remPerUnit(result.unit);
    if (value === undefined || factor === undefined) return { state: "not-reported" };
    values.push(value * factor);
  }
  if (values.length === 0) return { state: "not-reported" };
  return { state: "value", rem: Math.max(...values) };
}

function familyCategories(ri: RiskIntegration): RiFamilyCategory[] {
  const inputs = ri.inputs;
  if (inputs === undefined) return [];
  const a = criteriaSetOf(ri).absolute;
  const bounds = categoryBounds(a);
  return inputs.families.map((family): RiFamilyCategory => {
    const stats = family.frequency;
    const central = frequencyAt(stats, a.categoryStatistic.value);
    const lower = frequencyAt(stats, a.bandLowerStatistic.value);
    const upper = frequencyAt(stats, a.bandUpperStatistic.value);
    const floorValue = frequencyAt(stats, a.bdbeFloorStatistic.value);
    const byCentral = central === undefined ? undefined : categoryAt(central, bounds);
    const byFloorRule = central !== undefined && byCentral === undefined && floorValue !== undefined && floorValue >= bounds.floor;
    const category: RiCategory | undefined = byFloorRule ? "BDBE" : byCentral;
    const also = lower !== undefined && upper !== undefined ? bandCategories(lower, upper, bounds).filter((c) => c !== category) : [];
    const view: RiFamilyCategory = { family, below: central !== undefined && category === undefined, also };
    if (category !== undefined) view.category = category;
    if (category === "BDBE" || also.includes("BDBE")) {
      const dose = familyDose(ri, family, a.highConsequenceStatistic.value);
      if (dose.state === "no-release") view.highConsequence = false;
      else if (dose.rem !== undefined) view.highConsequence = dose.rem > a.highConsequenceDoseRem.value;
    }
    return view;
  });
}

function lg(value: number): number {
  return Math.log(value) / Math.LN10;
}

function targetAnchors(a: RiResolvedAbsoluteCriteria): RiFcAnchor[] {
  return a.fcAnchors.filter((p) => p.doseRem > 0 && p.frequencyPerPlantYear > 0);
}

function targetFrequencyAt(anchors: RiFcAnchor[], doseRem: number): number | undefined {
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  if (first === undefined || last === undefined || !(doseRem > 0)) return undefined;
  if (doseRem <= first.doseRem) return (first.frequencyPerPlantYear * first.doseRem) / doseRem;
  for (let i = 0; i + 1 < anchors.length; i += 1) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (doseRem > b.doseRem) continue;
    if (b.doseRem === a.doseRem) return a.frequencyPerPlantYear;
    const t = (lg(doseRem) - lg(a.doseRem)) / (lg(b.doseRem) - lg(a.doseRem));
    return Math.pow(10, lg(a.frequencyPerPlantYear) + t * (lg(b.frequencyPerPlantYear) - lg(a.frequencyPerPlantYear)));
  }
  return last.frequencyPerPlantYear;
}

interface RiFcFamily {
  view: RiFamilyCategory;
  release: boolean;
  tested: boolean;
  belowFloor: boolean;
  freqMean?: number;
  freqLow?: number;
  freqHigh?: number;
  doseMean?: number;
  doseLow?: number;
  doseHigh?: number;
  targetShare?: number;
  withinTarget?: boolean;
  significanceShare?: number;
  significant?: boolean;
}

function fcFamilies(ri: RiskIntegration): RiFcFamily[] {
  const a = criteriaSetOf(ri).absolute;
  const anchors = targetAnchors(a);
  const floorRem = a.lbeDoseFloorMrem.value / 1000;
  const percent = a.lbeTargetPercent.value;
  return familyCategories(ri).map((view): RiFcFamily => {
    const family = view.family;
    const release = family.endState === EndState.RADIONUCLIDE_RELEASE;
    const doseAt = (statistic: RiStatistic): number | undefined => (release ? familyDose(ri, family, statistic).rem : 0);
    const row: RiFcFamily = { view, release, tested: view.category !== undefined, belowFloor: false };
    const freqMean = frequencyAt(family.frequency, "MEAN");
    const freqLow = frequencyAt(family.frequency, "P05");
    const freqHigh = frequencyAt(family.frequency, "P95");
    const doseMean = doseAt("MEAN");
    const doseLow = doseAt("P05");
    const doseHigh = doseAt("P95");
    if (freqMean !== undefined) row.freqMean = freqMean;
    if (freqLow !== undefined) row.freqLow = freqLow;
    if (freqHigh !== undefined) row.freqHigh = freqHigh;
    if (doseMean !== undefined) row.doseMean = doseMean;
    if (doseLow !== undefined) row.doseLow = doseLow;
    if (doseHigh !== undefined) row.doseHigh = doseHigh;
    if (!row.tested) return row;

    const fcFrequency = frequencyAt(family.frequency, a.fcStatistic.value);
    const fcDose = doseAt(a.fcStatistic.value);
    if (fcFrequency !== undefined && fcDose !== undefined) {
      const target = fcDose === 0 ? undefined : targetFrequencyAt(anchors, fcDose);
      row.withinTarget = fcDose === 0 || (target !== undefined && fcFrequency <= target);
      if (target !== undefined) row.targetShare = fcFrequency / target;
      else if (release && fcDose === 0) row.targetShare = 0;
    }

    const sigFrequency = frequencyAt(family.frequency, a.lbeFrequencyStatistic.value);
    const sigDose = doseAt(a.lbeDoseStatistic.value);
    if (sigDose !== undefined && sigDose <= floorRem) {
      row.significant = false;
      row.belowFloor = true;
    } else if (sigFrequency !== undefined && sigDose !== undefined) {
      const target = targetFrequencyAt(anchors, sigDose);
      if (target !== undefined) {
        row.significanceShare = sigFrequency / target;
        row.significant = row.significanceShare >= percent / 100;
      }
    }
    return row;
  });
}

const CUMULATIVE_ROLES: Record<RiCumulativeTargetId, { role: RiMeasureRole; thresholdRem?: number }> = {
  DOSE_100_MREM_EXCEEDANCE: { role: "EAB_DOSE", thresholdRem: 0.1 },
  EARLY_FATALITY_RISK: { role: "EARLY_FATALITY_RISK" },
  LATENT_CANCER_RISK: { role: "LATENT_CANCER_RISK" },
};

interface RiIntegratedMetric {
  key: string;
  label: string;
  unit: string;
  measureName?: string;
  targetId?: RiCumulativeTargetId;
  limit?: number;
  rows: RiChainPart[];
  total: number;
  missing: string[];
}

function exceedanceAt(consequence: RiInputConsequence, thresholdRem: number): number | undefined {
  const factor = remPerUnit(consequence.unit);
  if (factor === undefined) return undefined;
  return consequence.statistics.exceedances.find((x) => Math.abs(x.threshold * factor - thresholdRem) <= 1e-9 * Math.max(1, thresholdRem))?.probability;
}

function integratedMetric(
  ri: RiskIntegration,
  key: string,
  label: string,
  unit: string,
  measureName: string | undefined,
  statistic: RiStatistic,
  pick: (consequence: RiInputConsequence) => number | undefined,
): RiIntegratedMetric {
  const rows = chainParts(ri.inputs, measureName, (family) => frequencyAt(family.frequency, statistic), pick);
  const metric: RiIntegratedMetric = {
    key,
    label,
    unit,
    rows,
    total: rows.reduce((sum, r) => sum + (r.contribution ?? 0), 0),
    missing: rows.filter((r) => r.missing).map((r) => r.family.id),
  };
  if (measureName !== undefined) metric.measureName = measureName;
  return metric;
}

function cumulativeMetrics(ri: RiskIntegration, at?: RiStatistic): RiIntegratedMetric[] {
  const a = criteriaSetOf(ri).absolute;
  const statistic = at ?? a.cumulativeStatistic.value;
  const measures = measuresInUse(ri);
  return a.cumulativeTargets.map((target) => {
    const spec = CUMULATIVE_ROLES[target.id];
    const measure = measures.find((m) => m.role === spec.role);
    const threshold = spec.thresholdRem;
    const pick = threshold === undefined
      ? (c: RiInputConsequence): number | undefined => consequenceAt(c.statistics, statistic)
      : (c: RiInputConsequence): number | undefined => exceedanceAt(c, threshold);
    const metric = integratedMetric(ri, target.id, CUMULATIVE_TARGET_SPECS[target.id].label, "per plant-year", measure?.name, statistic, pick);
    return { ...metric, targetId: target.id, limit: target.limitPerPlantYear };
  });
}

function measureTotals(ri: RiskIntegration, at?: RiStatistic): RiIntegratedMetric[] {
  const statistic = at ?? criteriaSetOf(ri).absolute.cumulativeStatistic.value;
  return measuresInUse(ri).map((m) => {
    const unit = ri.inputs?.consequences.find((c) => c.measure === m.name)?.unit ?? "";
    return integratedMetric(ri, `measure:${m.name}`, m.name, unit.length > 0 ? `${unit} per plant-year` : "per plant-year", m.name, statistic, (c) => consequenceAt(c.statistics, statistic));
  });
}

function integratedRiskMetrics(ri: RiskIntegration, at?: RiStatistic): RiIntegratedMetric[] {
  if (appTypeFromMef(ri) === "baseline_risk") return measureTotals(ri, at);
  const targets = cumulativeMetrics(ri, at);
  const covered = targets.filter((t) => t.targetId !== "DOSE_100_MREM_EXCEEDANCE").map((t) => t.measureName);
  return [...targets, ...measureTotals(ri, at).filter((m) => !covered.includes(m.measureName))];
}

function contributionMetrics(ri: RiskIntegration, at?: RiStatistic): RiIntegratedMetric[] {
  return appTypeFromMef(ri) === "baseline_risk" ? measureTotals(ri, at) : cumulativeMetrics(ri, at);
}

function totalComplete(metric: RiIntegratedMetric): boolean {
  return metric.measureName !== undefined && metric.rows.length > 0 && metric.missing.length === 0;
}

type RiContributionDimension = "family" | "category" | "state" | "source" | "initiating" | "sequence";

const NOT_RECORDED = "Not recorded in ES";

type RiLabelDimension = Exclude<RiContributionDimension, "family" | "category">;

function pathLabels(path: RiChainPath, dimension: RiLabelDimension): [string, number][] {
  const { family, sequence } = path;
  const labelled = sequence ?? family;
  switch (dimension) {
    case "state": return [[labelled.plantOperatingStateId, 1]];
    case "initiating": return [[labelled.initiatingEventId, 1]];
    case "sequence": return [[sequence === undefined ? `${family.id}, no sequence data` : sequence.id, 1]];
    case "source": {
      const combinations = sequence?.reactorSourceCombinations ?? [];
      return combinations.length === 0 ? [[NOT_RECORDED, 1]] : combinations.map((combination): [string, number] => [combination, 1 / combinations.length]);
    }
  }
}

interface RiContributionRow {
  key: string;
  values: number[];
}

function contributionsBy(ri: RiskIntegration, metrics: RiIntegratedMetric[], dimension: RiContributionDimension): RiContributionRow[] {
  const table = new Map<string, number[]>();
  metrics.forEach((metric, index) => {
    const add = (key: string, value: number): void => {
      const values = table.get(key) ?? metrics.map(() => 0);
      values[index] = (values[index] ?? 0) + value;
      table.set(key, values);
    };
    for (const row of metric.rows) {
      const contribution = row.contribution;
      if (contribution === undefined || !(contribution > 0)) continue;
      if (dimension === "family") add(row.family.id, contribution);
      else if (dimension === "category") add(row.category ?? "No release", contribution);
      else {
        for (const path of chainPaths(ri.inputs, row.family)) {
          for (const [key, split] of pathLabels(path, dimension)) add(key, contribution * path.share * split);
        }
      }
    }
  });
  return [...table.entries()].map(([key, values]) => ({ key, values })).sort((a, b) => (b.values[0] ?? 0) - (a.values[0] ?? 0));
}

function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}

type RiDistribution = { kind: "lognormal"; mu: number; sigma: number } | { kind: "point"; value: number };

function conditionalDistribution(stats: RiConsequenceStats): RiDistribution | undefined {
  const p05 = consequenceAt(stats, "P05");
  const p50 = consequenceAt(stats, "P50");
  const p95 = consequenceAt(stats, "P95");
  if (p05 !== undefined && p95 !== undefined && p05 > 0 && p95 > p05) {
    return { kind: "lognormal", mu: (Math.log(p05) + Math.log(p95)) / 2, sigma: (Math.log(p95) - Math.log(p05)) / (2 * Z95) };
  }
  if (p50 !== undefined && p95 !== undefined && p50 > 0 && p95 > p50) {
    return { kind: "lognormal", mu: Math.log(p50), sigma: (Math.log(p95) - Math.log(p50)) / Z95 };
  }
  const known = [p05, p50, p95].filter((v): v is number => v !== undefined);
  const single = known[0];
  if (single !== undefined && single > 0 && known.every((v) => v === single)) return { kind: "point", value: single };
  return undefined;
}

function chanceAbove(distribution: RiDistribution, value: number): number {
  if (distribution.kind === "point") return value < distribution.value ? 1 : 0;
  if (!(value > 0)) return 1;
  return 0.5 * erfc((Math.log(value) - distribution.mu) / (distribution.sigma * Math.SQRT2));
}

function distributionRange(distribution: RiDistribution): [number, number] {
  if (distribution.kind === "point") return [distribution.value / 3, distribution.value * 3];
  return [Math.exp(distribution.mu - 3 * distribution.sigma), Math.exp(distribution.mu + 3 * distribution.sigma)];
}

interface RiCurvePoint {
  value: number;
  frequency: number;
}

interface RiMeasureScale {
  unit: string;
  factor: number;
}

function measureScale(ri: RiskIntegration, measure: ConsequenceMeasure, rc: RadiologicalConsequenceAnalysis | undefined): RiMeasureScale {
  const unit = measureUnitOf(ri, measure, rc).unit;
  const stored = ri.inputs?.consequences.find((c) => c.measure === measure.name)?.unit;
  const from = stored === undefined ? undefined : remPerUnit(stored);
  const to = remPerUnit(unit);
  return { unit, factor: from === undefined || to === undefined ? 1 : from / to };
}

function exceedanceCurve(ri: RiskIntegration, measure: ConsequenceMeasure, rc: RadiologicalConsequenceAnalysis | undefined): RiCurvePoint[] {
  const parts: { frequency: number; fits: RiDistribution[] }[] = [];
  for (const family of ri.inputs?.families ?? []) {
    if (family.endState !== EndState.RADIONUCLIDE_RELEASE) continue;
    const frequency = frequencyAt(family.frequency, "MEAN");
    const fits = family.releaseCategoryIds.map((category) => {
      const result = chainResult(ri.inputs, category, measure.name);
      return result === undefined ? undefined : conditionalDistribution(result.statistics);
    });
    const known = fits.filter((f): f is RiDistribution => f !== undefined);
    if (frequency === undefined || known.length === 0 || known.length < fits.length) return [];
    parts.push({ frequency, fits: known });
  }
  if (!parts.some((p) => p.fits.some((f) => f.kind === "lognormal"))) return [];
  const factor = measureScale(ri, measure, rc).factor;
  const lows = parts.flatMap((p) => p.fits.map((f) => distributionRange(f)[0]));
  const highs = parts.flatMap((p) => p.fits.map((f) => distributionRange(f)[1]));
  const start = Math.floor(lg(Math.min(...lows)));
  const end = Math.ceil(lg(Math.max(...highs)));
  const steps = Math.max(1, (end - start) * 16);
  const points: RiCurvePoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const value = Math.pow(10, start + ((end - start) * i) / steps);
    const frequency = parts.reduce((sum, p) => sum + p.frequency * Math.max(...p.fits.map((f) => chanceAbove(f, value))), 0);
    if (frequency > 0) points.push({ value: value * factor, frequency });
  }
  return points;
}

interface RiRanked {
  key: string;
  value: number;
}

type RiBreakdownId =
  | "state" | "initiating" | "sequence" | "family" | "category" | "source"
  | "function" | "basicEvent" | "eventCategory"
  | "equipment" | "ccf" | "human" | "maintenance";

interface RiBreakdownItem {
  id: RiBreakdownId;
  ranked: RiRanked[];
}

const CONTRIBUTOR_CATEGORIES: Record<string, string> = {
  CCF: "Common-cause failures",
  HUMAN_FAILURE_EVENT: "Human errors",
  EQUIPMENT_FAILURE: "Component failures",
  BASIC_EVENT: "Component failures",
  INITIATING_EVENT: "Initiating events",
  MAINTENANCE_UNAVAILABILITY: "Maintenance unavailability",
  OTHER: "Other",
  BARRIER_FAILURE_MODE: "Barrier failure modes",
};

const BASIC_EVENT_TYPES = ["CCF", "HUMAN_FAILURE_EVENT", "EQUIPMENT_FAILURE", "BASIC_EVENT", "MAINTENANCE_UNAVAILABILITY"];

function contributorCategory(type: string): string {
  return CONTRIBUTOR_CATEGORIES[type] ?? type;
}

function ranked(map: Map<string, number>): RiRanked[] {
  return [...map.entries()]
    .filter(([, value]) => value > 0)
    .map(([key, value]): RiRanked => ({ key, value }))
    .sort((a, b) => b.value - a.value);
}

function quantificationTotals(records: RiInputContributor[]): Map<string, number> {
  const totals = new Map<string, number>();
  const seen = new Set<string>();
  for (const record of records) {
    if (record.manual !== undefined || seen.has(record.quantificationId)) continue;
    seen.add(record.quantificationId);
    totals.set(record.familyId, (totals.get(record.familyId) ?? 0) + record.quantificationMean);
  }
  return totals;
}

function quantificationShare(record: RiInputContributor, totals: Map<string, number>): number | undefined {
  if (record.manual !== undefined) return 1;
  const total = totals.get(record.familyId) ?? 0;
  return total > 0 ? record.quantificationMean / total : undefined;
}

function contributorValues(ri: RiskIntegration, metric: RiIntegratedMetric): Map<string, { type: string; value: number }> {
  const records = ri.inputs?.contributors ?? [];
  const byFamily = new Map(metric.rows.map((row): [string, number] => [row.family.id, row.contribution ?? 0]));
  const totals = quantificationTotals(records);
  const values = new Map<string, { type: string; value: number }>();
  for (const record of records) {
    const familyValue = byFamily.get(record.familyId) ?? 0;
    const share = quantificationShare(record, totals);
    if (!(familyValue > 0) || share === undefined) continue;
    const value = familyValue * share * record.fraction;
    const current = values.get(record.name);
    values.set(record.name, { type: current?.type ?? record.type, value: (current?.value ?? 0) + value });
  }
  return values;
}

interface RiFamilyBasicEvent {
  name: string;
  type: string;
  share: number;
}

function familyBasicEvents(inputs: RiInputs | undefined, familyId: string): RiFamilyBasicEvent[] {
  const records = inputs?.contributors ?? [];
  const totals = quantificationTotals(records);
  const rows = new Map<string, RiFamilyBasicEvent>();
  for (const record of records) {
    const share = quantificationShare(record, totals);
    if (record.familyId !== familyId || share === undefined) continue;
    const row = rows.get(record.name) ?? { name: record.name, type: record.type, share: 0 };
    rows.set(record.name, { ...row, share: row.share + share * record.fraction });
  }
  return [...rows.values()].sort((a, b) => b.share - a.share);
}

function withBasicEventAdded(ri: RiskIntegration, familyId: string): RiskIntegration {
  return withInputs(ri, (inputs) => {
    const current = inputs.contributors ?? [];
    const row: RiInputContributor = {
      familyId,
      quantificationId: nextId("C", current.filter((c) => c.manual !== undefined).map((c) => c.quantificationId)),
      quantificationMean: 0,
      name: "",
      type: "EQUIPMENT_FAILURE",
      fraction: 0,
      manual: { source: "" },
    };
    return { ...inputs, contributors: [...current, row] };
  });
}

function withBasicEventPatched(
  ri: RiskIntegration,
  index: number,
  patch: Pick<RiInputContributor, "name"> | Pick<RiInputContributor, "type"> | Pick<RiInputContributor, "fraction">,
): RiskIntegration {
  return withInputs(ri, (inputs) => ({ ...inputs, contributors: (inputs.contributors ?? []).map((c, at) => (at === index ? { ...c, ...patch } : c)) }));
}

function withBasicEventRemoved(ri: RiskIntegration, index: number): RiskIntegration {
  return withInputs(ri, (inputs) => ({ ...inputs, contributors: (inputs.contributors ?? []).filter((_, at) => at !== index) }));
}

function importanceFamilyOf(inputs: RiInputs | undefined, entry: RiInputImportance): RiInputFamily | undefined {
  const families = inputs?.families ?? [];
  if (entry.scope === "OVERALL") return undefined;
  if (entry.scope === "PER_SEQUENCE") {
    const code = entry.sequenceRef;
    const owner = inputs?.sequences.find((s) => s.id === code)?.familyId;
    return families.find((f) => f.id === owner) ?? families.find((f) => code !== undefined && f.memberSequenceIds.includes(code));
  }
  const ref = entry.familyRef;
  if (ref === undefined) return undefined;
  return families.find((f) => f.id === ref) ?? families.find((f) => f.quantificationIds.includes(ref));
}

function withImportanceAdded(ri: RiskIntegration): RiskIntegration {
  return withInputsCreated(ri, (inputs) => {
    const current = inputs.importance ?? [];
    const row: RiInputImportance = {
      analysisId: nextId("I", current.filter((m) => m.manual !== undefined).map((m) => m.analysisId)),
      scope: "OVERALL",
      entityType: "BASIC_EVENT",
      entity: "",
      manual: { source: "" },
    };
    return { ...inputs, importance: [...current, row] };
  });
}

function withImportanceEdited(ri: RiskIntegration, index: number, edit: (row: RiInputImportance) => RiInputImportance): RiskIntegration {
  return withInputs(ri, (inputs) => ({ ...inputs, importance: (inputs.importance ?? []).map((m, at) => (at === index ? edit(m) : m)) }));
}

function importanceInFamily(row: RiInputImportance, familyId: string | undefined): RiInputImportance {
  const next: RiInputImportance = { ...row, scope: familyId === undefined ? "OVERALL" : "PER_FAMILY" };
  delete next.sequenceRef;
  if (familyId === undefined) delete next.familyRef;
  else next.familyRef = familyId;
  return next;
}

function importanceWithValue(row: RiInputImportance, key: "fussellVesely" | "riskAchievementWorth", value: number | undefined): RiInputImportance {
  const next: RiInputImportance = { ...row };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

function withImportanceRemoved(ri: RiskIntegration, index: number): RiskIntegration {
  return withInputs(ri, (inputs) => ({ ...inputs, importance: (inputs.importance ?? []).filter((_, at) => at !== index) }));
}

function functionValues(ri: RiskIntegration, metric: RiIntegratedMetric): Map<string, number> {
  const values = new Map<string, number>();
  for (const row of metric.rows) {
    const contribution = row.contribution ?? 0;
    if (!(contribution > 0)) continue;
    for (const path of chainPaths(ri.inputs, row.family)) {
      for (const event of path.sequence?.topEvents ?? []) {
        if (event.state === "FAILURE") values.set(event.event, (values.get(event.event) ?? 0) + contribution * path.share);
      }
    }
  }
  return values;
}

function breakdownItems(ri: RiskIntegration, metric: RiIntegratedMetric): RiBreakdownItem[] {
  const dimension = (d: RiContributionDimension): RiRanked[] => contributionsBy(ri, [metric], d).map((r) => ({ key: r.key, value: r.values[0] ?? 0 })).filter((r) => r.value > 0);
  const contributors = contributorValues(ri, metric);
  const ofTypes = (types: string[]): RiRanked[] => {
    const map = new Map<string, number>();
    for (const [name, entry] of contributors) {
      if (types.includes(entry.type)) map.set(name, entry.value);
    }
    return ranked(map);
  };
  const categories = new Map<string, number>();
  for (const entry of contributors.values()) {
    const label = contributorCategory(entry.type);
    categories.set(label, (categories.get(label) ?? 0) + entry.value);
  }
  return [
    { id: "state", ranked: dimension("state") },
    { id: "initiating", ranked: dimension("initiating") },
    { id: "sequence", ranked: dimension("sequence") },
    { id: "family", ranked: dimension("family") },
    { id: "category", ranked: dimension("category") },
    { id: "source", ranked: dimension("source") },
    { id: "function", ranked: ranked(functionValues(ri, metric)) },
    { id: "basicEvent", ranked: ofTypes(BASIC_EVENT_TYPES) },
    { id: "eventCategory", ranked: ranked(categories) },
    { id: "equipment", ranked: ofTypes(["EQUIPMENT_FAILURE", "BASIC_EVENT"]) },
    { id: "ccf", ranked: ofTypes(["CCF"]) },
    { id: "human", ranked: ofTypes(["HUMAN_FAILURE_EVENT"]) },
    { id: "maintenance", ranked: ofTypes(["MAINTENANCE_UNAVAILABILITY"]) },
  ];
}

const BASIC_EVENT_ITEMS: RiBreakdownId[] = ["equipment", "ccf", "human", "maintenance", "basicEvent"];
const SET_RULE_ITEMS: RiBreakdownId[] = ["family", "sequence", "function"];

function absoluteBar(ri: RiskIntegration, metric: RiIntegratedMetric): number | undefined {
  if (appTypeFromMef(ri) !== "fixed_risk_target" || metric.limit === undefined) return undefined;
  return (metric.limit * criteriaSetOf(ri).absolute.sscCumulativePercent.value) / 100;
}

function barMetricOf(ri: RiskIntegration, metric: RiIntegratedMetric): RiIntegratedMetric {
  const a = criteriaSetOf(ri).absolute;
  if (metric.targetId === undefined || a.sscCumulativeStatistic.value === a.cumulativeStatistic.value) return metric;
  return cumulativeMetrics(ri, a.sscCumulativeStatistic.value).find((m) => m.targetId === metric.targetId) ?? metric;
}

function testedValues(ri: RiskIntegration, metric: RiIntegratedMetric, item: RiBreakdownItem): number[] {
  const barMetric = barMetricOf(ri, metric);
  if (barMetric === metric) return item.ranked.map((r) => r.value);
  const values = new Map((breakdownItems(ri, barMetric).find((i) => i.id === item.id)?.ranked ?? []).map((r): [string, number] => [r.key, r.value]));
  return item.ranked.map((r) => values.get(r.key) ?? 0);
}

function breakdownSignificance(ri: RiskIntegration, metric: RiIntegratedMetric, item: RiBreakdownItem): (boolean | undefined)[] {
  if (appTypeFromMef(ri) === "fixed_risk_target") {
    const bar = absoluteBar(ri, metric);
    if (bar === undefined) return item.ranked.map(() => undefined);
    return testedValues(ri, metric, item).map((value) => value > bar);
  }
  const relative = criteriaSetOf(ri).relative;
  const total = metric.total;
  if (!(total > 0)) return item.ranked.map(() => undefined);
  if (BASIC_EVENT_ITEMS.includes(item.id)) return item.ranked.map((r) => r.value / total > relative.fussellVesely.value);
  if (!SET_RULE_ITEMS.includes(item.id)) return item.ranked.map(() => undefined);
  let cumulative = 0;
  return item.ranked.map((r) => {
    const share = r.value / total;
    const inSet = cumulative < relative.aggregatePercent.value / 100;
    cumulative += share;
    return inSet || share > relative.individualPercent.value / 100;
  });
}

function nextId(prefix: string, ids: string[]): string {
  let next = 1;
  for (const id of ids) {
    if (!id.startsWith(`${prefix}-`)) continue;
    const value = Number(id.slice(prefix.length + 1));
    if (Number.isInteger(value) && value >= next) next = value + 1;
  }
  return `${prefix}-${next}`;
}

function elementTypeOf(code: string): TechnicalElementTypes | undefined {
  return Object.values(TechnicalElementTypes).find((type) => ELEMENT_CODE_BY_TYPE[type] === code);
}

type RiRegisterWorkbook = "ESQ" | "MS" | "RC";

interface RiRegisterCandidate {
  from: RiRegisterWorkbook;
  element: TechnicalElementTypes;
  name: string;
  description: string;
  assumptions: string[];
}

function registerCandidates(upstream: RiUpstream): RiRegisterCandidate[] {
  const out: RiRegisterCandidate[] = [];
  const push = (from: RiRegisterWorkbook, element: TechnicalElementTypes | undefined, name: string, description: string, assumptions: string[]): void => {
    if (element === undefined || name.trim().length === 0) return;
    if (!out.some((c) => c.element === element && sameItem(c.name, name))) out.push({ from, element, name, description, assumptions });
  };
  for (const a of upstream.esq?.modelUncertaintySourceAssessments ?? []) push("ESQ", elementTypeOf(a.sourceElementCode), a.uncertaintySource, a.effectOnFamilyFrequencies, a.relatedAssumptions);
  for (const a of upstream.ms?.modelUncertaintyAssessments ?? []) push("MS", TechnicalElementTypes.MECHANISTIC_SOURCE_TERM_ANALYSIS, a.uncertaintySource, a.consequenceEffect, a.relatedAssumptions);
  for (const a of upstream.rc?.consequenceQuantification.modelUncertaintyAssessments ?? []) push("RC", TechnicalElementTypes.CONSEQUENCE_ANALYSIS, a.uncertaintySource, a.effectOnMetrics, a.relatedAssumptions);
  return out;
}

interface RiUncertaintySourceRow {
  source: ModelUncertaintySource;
  linked: boolean;
  effect: string;
}

function uncertaintySourceRows(ri: RiskIntegration, upstream: RiUpstream): RiUncertaintySourceRow[] {
  const candidates = registerCandidates(upstream);
  return ri.modelUncertaintySources.map((source) => {
    const linked = source.overridesLink !== true
      && candidates.some((candidate) => candidate.element === source.originatingElement && sameItem(candidate.name, source.name));
    return { source, linked, effect: linked ? source.description : source.impactAssessment };
  });
}

function frequencyDistribution(stats: RiFrequencyStats | undefined): RiDistribution | undefined {
  if (stats === undefined) return undefined;
  const { mean, p05, p50, p95 } = stats;
  if (p05 !== undefined && p95 !== undefined && p05 > 0 && p95 > p05) {
    return { kind: "lognormal", mu: (Math.log(p05) + Math.log(p95)) / 2, sigma: (Math.log(p95) - Math.log(p05)) / (2 * Z95) };
  }
  if (p50 !== undefined && p95 !== undefined && p50 > 0 && p95 > p50) {
    return { kind: "lognormal", mu: Math.log(p50), sigma: (Math.log(p95) - Math.log(p50)) / Z95 };
  }
  return mean > 0 ? { kind: "point", value: mean } : undefined;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSampler(random: () => number): () => number {
  return () => {
    const u = Math.max(random(), Number.MIN_VALUE);
    const v = random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
}

function draw(distribution: RiDistribution, normal: () => number): number {
  return distribution.kind === "point" ? distribution.value : Math.exp(distribution.mu + distribution.sigma * normal());
}

interface RiTotalValues {
  mean: number;
  p05: number;
  p50: number;
  p95: number;
}

interface RiPlantTotal {
  id: string;
  metric: RiIntegratedMetric;
  measure: ConsequenceMeasure | undefined;
  unit: string;
  totalUnit: string;
  factor: number;
  values: RiTotalValues | undefined;
  limitShare: number | undefined;
  withinLimit: boolean | undefined;
}

const PROPAGATION_SAMPLES = 10000;
const PROPAGATION_SEED = 20260930;

function sampledTotals(ri: RiskIntegration, metrics: RiIntegratedMetric[]): Float64Array[] {
  const families = ri.inputs?.families ?? [];
  const frequencyOf = new Map<string, RiDistribution>();
  for (const f of families) {
    const d = frequencyDistribution(f.frequency);
    if (d !== undefined) frequencyOf.set(f.id, d);
  }
  const valueOf = new Map<string, RiDistribution>();
  const terms = metrics.map((metric) => metric.rows.flatMap((row) => {
    const frequency = frequencyOf.get(row.family.id);
    if (frequency === undefined || row.contribution === undefined || !(row.contribution > 0) || row.conditional === undefined) return [];
    const key = `${metric.key}|${row.category ?? row.family.id}`;
    if (!valueOf.has(key)) {
      const result = row.category === undefined ? undefined : chainResult(ri.inputs, row.category, metric.measureName);
      const fitted = metric.targetId === "DOSE_100_MREM_EXCEEDANCE" || result === undefined ? undefined : conditionalDistribution(result.statistics);
      valueOf.set(key, fitted ?? { kind: "point", value: row.conditional });
    }
    return [{ familyId: row.family.id, key }];
  }));
  const random = seededRandom(PROPAGATION_SEED);
  const normal = normalSampler(random);
  const totals = metrics.map(() => new Float64Array(PROPAGATION_SAMPLES));
  const freqKeys = [...frequencyOf.keys()];
  const valueKeys = [...valueOf.keys()];
  const freqSample = new Map<string, number>();
  const valueSample = new Map<string, number>();
  for (let i = 0; i < PROPAGATION_SAMPLES; i += 1) {
    for (const id of freqKeys) {
      const d = frequencyOf.get(id);
      if (d !== undefined) freqSample.set(id, draw(d, normal));
    }
    for (const key of valueKeys) {
      const d = valueOf.get(key);
      if (d !== undefined) valueSample.set(key, draw(d, normal));
    }
    terms.forEach((list, m) => {
      let total = 0;
      for (const term of list) total += (freqSample.get(term.familyId) ?? 0) * (valueSample.get(term.key) ?? 0);
      const bucket = totals[m];
      if (bucket !== undefined) bucket[i] = total;
    });
  }
  return totals.map((values) => values.sort());
}

function totalAt(values: RiTotalValues, statistic: RiStatistic): number {
  switch (statistic) {
    case "MEAN": return values.mean;
    case "P05": return values.p05;
    case "P50": return values.p50;
    case "P95": return values.p95;
  }
}

function totalUnitOf(unit: string): string {
  return unit.length === 0 || unit === PER_EVENT ? "per plant-year" : `${unit} per plant-year`;
}

function totalIds(metrics: RiIntegratedMetric[]): string[] {
  return metrics.map((metric, index) => {
    const repeated = metrics.some((other, at) => at !== index && other.key === metric.key);
    return repeated ? `${index}:${metric.key}` : metric.key;
  });
}

function plantTotals(ri: RiskIntegration, rc: RadiologicalConsequenceAnalysis | undefined): RiPlantTotal[] {
  const metrics = integratedRiskMetrics(ri, "MEAN");
  const ids = totalIds(metrics);
  const samples = sampledTotals(ri, metrics);
  const fixed = appTypeFromMef(ri) === "fixed_risk_target";
  const statistic = criteriaSetOf(ri).absolute.cumulativeStatistic.value;
  const measures = measuresInUse(ri);
  return metrics.flatMap((metric, index): RiPlantTotal[] => {
    if (fixed && metric.targetId === undefined) return [];
    const measure = measures.find((m) => m.name === metric.measureName);
    const scale = measure === undefined ? undefined : measureScale(ri, measure, rc);
    const unit = scale?.unit ?? "";
    const id = ids[index] ?? metric.key;
    const factor = metric.targetId === undefined ? scale?.factor ?? 1 : 1;
    const total: RiPlantTotal = { id, metric, measure, unit, totalUnit: totalUnitOf(unit), factor, values: undefined, limitShare: undefined, withinLimit: undefined };
    const sorted = samples[index];
    if (sorted === undefined || !totalComplete(metric)) return [total];
    const at = (q: number): number => (sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0) * factor;
    const values: RiTotalValues = { mean: metric.total * factor, p05: at(0.05), p50: at(0.5), p95: at(0.95) };
    total.values = values;
    const limit = metric.limit;
    if (limit === undefined) return [total];
    const tested = totalAt(values, statistic);
    total.withinLimit = tested <= limit;
    if (limit > 0) total.limitShare = tested / limit;
    return [total];
  });
}

interface RiCausePart {
  key: string;
  value: number;
  share?: number;
  limitShare?: number;
  significant?: boolean;
}

interface RiCause {
  id: RiBreakdownId;
  parts: RiCausePart[];
  tested: boolean;
}

function causesOf(ri: RiskIntegration, total: RiPlantTotal): RiCause[] {
  if (total.values === undefined) return [];
  const metrics = integratedRiskMetrics(ri);
  const tested = metrics[totalIds(metrics).indexOf(total.id)];
  const testedItems = tested === undefined ? [] : breakdownItems(ri, tested);
  const bar = absoluteBar(ri, total.metric);
  const limit = total.metric.limit;
  const sum = total.metric.total;
  return breakdownItems(ri, total.metric).map((item): RiCause => {
    const basis = testedItems.find((i) => i.id === item.id);
    const flags = new Map<string, boolean>();
    const limitShares = new Map<string, number>();
    if (tested !== undefined && basis !== undefined) {
      const result = breakdownSignificance(ri, tested, basis);
      const values = bar !== undefined && limit !== undefined && limit > 0 ? testedValues(ri, tested, basis) : [];
      basis.ranked.forEach((r, index) => {
        const flag = result[index];
        if (flag !== undefined) flags.set(r.key, flag);
        const value = values[index];
        if (value !== undefined && limit !== undefined) limitShares.set(r.key, value / limit);
      });
    }
    return {
      id: item.id,
      tested: bar !== undefined || flags.size > 0,
      parts: item.ranked.map((r): RiCausePart => {
        const part: RiCausePart = { key: r.key, value: r.value * total.factor };
        if (sum > 0) part.share = r.value / sum;
        const limitShare = limitShares.get(r.key);
        if (limitShare !== undefined) part.limitShare = limitShare;
        const significant = flags.get(r.key);
        if (significant !== undefined) part.significant = significant;
        return part;
      }),
    };
  });
}

interface RiFrequencyRange {
  mean: number;
  p05: number;
  p95: number;
}

interface RiSampledFrequencies {
  sequences: Map<string, RiFrequencyRange>;
  categories: Map<string, RiFrequencyRange>;
}

function sampledFrequencies(result: EsqUncertaintyRunResult): RiSampledFrequencies {
  const sequences = new Map<string, RiFrequencyRange>();
  const repeated = new Set<string>();
  for (const entry of result.sequences ?? []) {
    const id = entry.sequenceIds[entry.sequenceIds.length - 1];
    if (id === undefined) continue;
    if (sequences.has(id)) repeated.add(id);
    sequences.set(id, { mean: entry.mean, p05: entry.p05, p95: entry.p95 });
  }
  for (const id of repeated) sequences.delete(id);
  const categories = new Map<string, RiFrequencyRange>();
  for (const group of result.groups ?? []) {
    if (group.kind === "RELEASE_CATEGORY" && group.treeId === null) categories.set(group.key, { mean: group.mean, p05: group.p05, p95: group.p95 });
  }
  return { sequences, categories };
}

type RiUncertaintyCauseId = "sequence" | "family" | "category";

type RiUncertainInput = "Frequency" | "Consequence";

interface RiUncertaintyRow {
  key: string;
  input: RiUncertainInput;
  low: number;
  high: number;
  ratio: number;
}

interface RiUncertaintyCause {
  id: RiUncertaintyCauseId;
  rows: RiUncertaintyRow[];
}

function uncertaintyRow(
  total: RiPlantTotal,
  key: string,
  input: RiUncertainInput,
  part: number,
  mean: number | undefined,
  p05: number | undefined,
  p95: number | undefined,
): RiUncertaintyRow[] {
  if (mean === undefined || p05 === undefined || p95 === undefined) return [];
  if (!(part > 0) || !(mean > 0) || !(p95 > p05)) return [];
  const low = (total.metric.total - part * (1 - p05 / mean)) * total.factor;
  const high = (total.metric.total + part * (p95 / mean - 1)) * total.factor;
  return low > 0 ? [{ key, input, low, high, ratio: high / low }] : [];
}

function uncertaintyCauses(ri: RiskIntegration, total: RiPlantTotal, sampled: RiSampledFrequencies | undefined): RiUncertaintyCause[] {
  if (total.values === undefined) return [];
  const metric = total.metric;
  const families: RiUncertaintyRow[] = [];
  const categoryParts = new Map<string, number>();
  const sequenceParts = new Map<string, number>();
  for (const row of metric.rows) {
    const part = row.contribution ?? 0;
    if (!(part > 0)) continue;
    const stats = row.family.frequency;
    families.push(...uncertaintyRow(total, row.family.id, "Frequency", part, stats?.mean, stats?.p05, stats?.p95));
    if (row.category !== undefined) categoryParts.set(row.category, (categoryParts.get(row.category) ?? 0) + part);
    for (const path of chainPaths(ri.inputs, row.family)) {
      if (path.sequence === undefined) continue;
      sequenceParts.set(path.sequence.id, (sequenceParts.get(path.sequence.id) ?? 0) + part * path.share);
    }
  }
  const sequences: RiUncertaintyRow[] = [];
  for (const [id, part] of sequenceParts) {
    const range = sampled?.sequences.get(id);
    sequences.push(...uncertaintyRow(total, id, "Frequency", part, range?.mean, range?.p05, range?.p95));
  }
  const categories: RiUncertaintyRow[] = [];
  const exceedance = metric.targetId === "DOSE_100_MREM_EXCEEDANCE";
  for (const [category, part] of categoryParts) {
    const range = sampled?.categories.get(category);
    categories.push(...uncertaintyRow(total, category, "Frequency", part, range?.mean, range?.p05, range?.p95));
    const statistics = exceedance ? undefined : chainResult(ri.inputs, category, metric.measureName)?.statistics;
    if (statistics === undefined) continue;
    categories.push(...uncertaintyRow(total, category, "Consequence", part, statistics.mean, consequenceAt(statistics, "P05"), consequenceAt(statistics, "P95")));
  }
  const ranked = (rows: RiUncertaintyRow[]): RiUncertaintyRow[] => [...rows].sort((a, b) => b.ratio - a.ratio);
  return [
    { id: "sequence", rows: ranked(sequences) },
    { id: "family", rows: ranked(families) },
    { id: "category", rows: ranked(categories) },
  ];
}

const SCALED_CAUSES: readonly RiBreakdownId[] = ["state", "initiating", "sequence", "family", "category", "source", "function"];

const TOTAL_ROUNDING = 1e-9;

interface RiSensitivityRow {
  key: string;
  zero: number;
  scaled?: number;
}

function causeScales(id: RiBreakdownId): boolean {
  return SCALED_CAUSES.includes(id);
}

function sensitivityCauses(ri: RiskIntegration, total: RiPlantTotal): RiCause[] {
  const base = total.values?.mean;
  if (base === undefined || !(base > 0)) return [];
  return causesOf(ri, total).filter((cause) => cause.id !== "eventCategory" && cause.parts.length > 0);
}

function sensitivityRows(total: RiPlantTotal, cause: RiCause, factor: number): RiSensitivityRow[] {
  const base = total.values?.mean;
  if (base === undefined) return [];
  const scales = causeScales(cause.id);
  return cause.parts.map((part): RiSensitivityRow => {
    const rest = base - part.value;
    const row: RiSensitivityRow = { key: part.key, zero: Math.abs(rest) <= TOTAL_ROUNDING * base ? 0 : rest };
    if (scales) row.scaled = base + (factor - 1) * part.value;
    return row;
  });
}

interface RiCaseRow {
  id: string;
  name: string;
  value: number;
  change: number;
  limitShare?: number;
  withinLimit?: boolean;
}

function linkedCaseName(esq: EventSequenceQuantification, caseId: string): string {
  for (const study of esq.sensitivityStudies ?? []) {
    const source = study.dataAnalysisCaseRef?.caseId;
    if (source === undefined) continue;
    if (caseId === `${source}-LOW`) return `${study.name} · low`;
    if (caseId === `${source}-HIGH`) return `${study.name} · high`;
  }
  return caseId;
}

function caseRows(total: RiPlantTotal, esq: EventSequenceQuantification | undefined): RiCaseRow[] {
  const base = total.values?.mean;
  if (esq === undefined || base === undefined || !(base > 0)) return [];
  const before = new Map<string, number>();
  for (const family of esq.solve?.families ?? []) {
    const value = family.run?.annualFrequency;
    if (value !== undefined) before.set(family.familyId, value);
  }
  const own = (esq.sensitivityWork?.cases ?? []).map((entry) => ({ id: entry.id, name: entry.name, run: entry.run }));
  const linked = (esq.sensitivityWork?.linkedCaseRuns ?? [])
    .filter((entry) => !own.some((other) => other.id === entry.caseId))
    .map((entry) => ({ id: entry.caseId, name: linkedCaseName(esq, entry.caseId), run: entry.run }));
  const metric = total.metric;
  const limit = metric.limit;
  return [...own, ...linked].flatMap((entry): RiCaseRow[] => {
    const run = entry.run;
    if (run === undefined) return [];
    const after = new Map(run.families.map((family): [string, number] => [family.familyId, family.annualFrequency]));
    let sum = 0;
    for (const row of metric.rows) {
      const part = row.contribution ?? 0;
      const from = before.get(row.family.id);
      const to = after.get(row.family.id);
      sum += from !== undefined && from > 0 && to !== undefined ? part * (to / from) : part;
    }
    const value = sum * total.factor;
    const out: RiCaseRow = { id: entry.id, name: entry.name, value, change: value / base - 1 };
    if (limit !== undefined) {
      out.withinLimit = sum <= limit;
      if (limit > 0) out.limitShare = sum / limit;
    }
    return [out];
  });
}

function countText(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function conformanceMeta(ri: RiskIntegration, code: string): string | undefined {
  const inputs = ri.inputs;
  switch (code) {
    case "RI-A1": return countText(measuresInUse(ri).length, "measure", "measures");
    case "RI-A4": return `${sciText(ri.reportingThresholds.minimumReportingFrequencyPerPlantYear)} per yr`;
    case "RI-B1": return inputs === undefined ? "No inputs" : countText(inputs.families.length, "family", "families");
    case "RI-B6": return inputs?.contributors === undefined ? "No contributors" : countText(new Set(inputs.contributors.map((c) => c.name)).size, "contributor", "contributors");
    case "RI-C1": return countText(ri.modelUncertaintySources.length, "source", "sources");
    default: return undefined;
  }
}

function filterConformance(ri: RiskIntegration, ccId: string, appType: AppTypeId): ConformanceItem[] {
  const statusBySr = new Map<string, string>();
  for (const entry of ri.conformanceMatrix) {
    const ccUpper = ccId.replace("cc-", "").toUpperCase();
    if (entry.capabilityCategory === `CC-${ccUpper}`) statusBySr.set(entry.sr, entry.status);
  }
  return CONFORMANCE_ITEMS.filter((it) => it.requiredAt.includes(ccId)).map((base) => {
    const meta = conformanceMeta(ri, base.id);
    const it = meta === undefined ? base : { ...base, meta };
    if (it.appOnly !== undefined && it.appOnly !== appType) {
      return { ...it, status: "na" as const, meta: "Not applicable to this application" };
    }
    const matrixStatus = statusBySr.get(it.id);
    if (matrixStatus === "MET") return { ...it, status: "ok" as const };
    if (matrixStatus === "NOT_MET") return { ...it, status: "blocked" as const };
    if (matrixStatus === "NOT_APPLICABLE") return { ...it, status: "na" as const };
    if (matrixStatus === "PARTIAL") return { ...it, status: "warn" as const };
    return { ...it, status: "warn" as const };
  });
}

function groupBySection(items: ConformanceItem[]): [string, ConformanceItem[]][] {
  const sections = new Map<string, ConformanceItem[]>();
  for (const it of items) {
    const list = sections.get(it.section) ?? [];
    list.push(it);
    sections.set(it.section, list);
  }
  return Array.from(sections.entries());
}

function ccScore(ri: RiskIntegration, ccId: string, appType: AppTypeId): CcScore {
  const items = filterConformance(ri, ccId, appType);
  const total = items.length;
  const na = items.filter((it) => it.status === "na").length;
  const met = items.filter((it) => it.status === "ok").length;
  const warn = items.filter((it) => it.status === "warn").length;
  const blocked = items.filter((it) => it.status === "blocked").length;
  const applicable = total - na;
  const ready = met + na;
  const percent = total === 0 ? 0 : Math.round((ready / total) * 100);
  return { applicable, met, warn, blocked, na, ready, total, percent };
}

function commentsView(ri: RiskIntegration, now: Date = new Date()): CommentView[] {
  const reviewers = ri.metadata.reviewers;
  return ri.internalReviewComments.comments.map((c) => {
    const author = reviewers.find((r) => r.id === c.authorId);
    const item = c.associatedSr !== undefined ? CONFORMANCE_ITEMS.find((it) => it.id === c.associatedSr) : undefined;
    return {
      id: c.uuid,
      authorId: c.authorId,
      authorName: author?.name ?? c.authorId,
      authorInitials: initialsOf(author?.name ?? c.authorId),
      authorTitle: author?.title,
      when: relativeFrom(c.createdAt, now),
      createdAt: c.createdAt,
      associatedSr: c.associatedSr,
      section: item?.section ?? "Documentation (HLR-RI-D)",
      targetLabel: item?.text ?? "General",
      text: c.text,
      severity: c.severity ?? "OBSERVATION",
      resolved: c.resolved,
      resolution: c.resolution,
    };
  });
}

function stepsForPersona(persona: RiPersona): RiStep[] {
  const ids = RI_PERSONA_STEPS[persona];
  return RI_STEPS.filter((s) => ids.includes(s.id));
}

function stepsFromMef(ri: RiskIntegration, persona: RiPersona): RiStep[] {
  const base = stepsForPersona(persona);
  const appType = appTypeFromMef(ri);
  const criteria = applicationCriteriaReview(ri, appType);
  const measures = measuresInUse(ri);
  const applicationComplete = measures.length > 0
    && measures.every((m) => measureIssues(m).length === 0)
    && criteria.unjustified === 0
    && criteria.invalid === 0;
  const inputsComplete = ri.inputs !== undefined
    && ri.inputs.families.length > 0
    && riInputProblems(ri).length === 0;
  const familiesComplete = inputsComplete
    && fcFamilies(ri).every((row) => !row.tested || (row.significant !== undefined && row.withinTarget !== undefined));
  const totalsComplete = inputsComplete
    && contributionMetrics(ri, "MEAN").every(totalComplete);
  const draftComplete = ri.workflowState !== "DRAFT" && ri.workflowState !== "REVISION_REQUIRED";
  const reviewComplete = ri.workflowState === "FINAL";

  function status(complete: boolean): "complete" | "idle" {
    return complete ? "complete" : "idle";
  }

  const shown = appType === "baseline_risk" ? base.filter((s) => s.id !== "families") : base;

  return shown.map((step, index) => {
    const s = { ...step, num: String(index + 1).padStart(2, "0") };
    switch (s.id) {
      case "application": return { ...s, status: status(applicationComplete) };
      case "inputs": return { ...s, status: status(inputsComplete) };
      case "families": return { ...s, status: status(familiesComplete) };
      case "integrate":
      case "aggregate": return { ...s, status: status(totalsComplete) };
      case "uncertainty": return { ...s, status: status(totalsComplete) };
      case "draft": return { ...s, status: status(draftComplete) };
      case "review": return { ...s, status: status(reviewComplete) };
      default: return { ...s, status: "idle" as const };
    }
  });
}

function compiledById(ri: RiskIntegration, familyRef: string): CompiledRiskInput | undefined {
  return ri.compiledRiskInputs.find((c) => c.eventSequenceFamilyRef === familyRef);
}

function lognormalBounds(distribution: ParameterDistribution | undefined): { mean: number; p05: number; p95: number } | undefined {
  if (distribution === undefined || distribution.type !== DistributionType.LOGNORMAL) return undefined;
  return {
    mean: distribution.median,
    p05: distribution.median / distribution.errorFactor,
    p95: distribution.median * distribution.errorFactor,
  };
}

export {
  filterConformance,
  groupBySection,
  ccScore,
  commentsView,
  stepsForPersona,
  stepsFromMef,
  initialsOf,
  appTypeFromMef,
  applicationContextOf,
  scopeWithLinkedData,
  scopeWithoutLinkedData,
  criteriaSetOf,
  withAbsoluteCriteria,
  withRelativeCriteria,
  withAbsoluteField,
  withRelativeField,
  nextCriterion,
  anchorChanged,
  nextAnchor,
  targetChanged,
  nextTarget,
  criteriaIssues,
  withFrequencyFloor,
  withFrequencyJustification,
  reportingFloorIssue,
  applicationCriteriaReview,
  measureSourceOf,
  measuresInUse,
  typedMeasuresInUse,
  roleMeasureOf,
  roleRcMetrics,
  rcMetricsToAdd,
  withRoleResultsFrom,
  withTypedMeasureAdded,
  withRcMeasureAdded,
  withMeasureRemoved,
  withMeasureRenamed,
  measureNameFree,
  riLinkedRows,
  consequenceInputs,
  sameItem,
  riInputProblems,
  resultKey,
  withTypedFamilyAdded,
  withFamilyPatched,
  withFamilyFrequency,
  withFamilyRemoved,
  withTypedSequenceAdded,
  withSequencePatched,
  withSequenceShare,
  withSequenceRenamed,
  withSequenceRemoved,
  sequenceCodeFree,
  withTypedResult,
  measureUnitOf,
  statsInUnit,
  withRoleUnit,
  withMeasureUnit,
  remPerUnit,
  targetAnchors,
  fcFamilies,
  exceedanceCurve,
  registerCandidates,
  uncertaintySourceRows,
  plantTotals,
  causesOf,
  sampledFrequencies,
  uncertaintyCauses,
  causeScales,
  sensitivityCauses,
  sensitivityRows,
  caseRows,
  familyBasicEvents,
  withBasicEventAdded,
  withBasicEventPatched,
  withBasicEventRemoved,
  importanceFamilyOf,
  withImportanceAdded,
  withImportanceEdited,
  importanceInFamily,
  importanceWithValue,
  withImportanceRemoved,
  compiledById,
  lognormalBounds,
  type CriteriaIssues,
  type CriteriaReview,
  type RiInputProblem,
  type RiInputCard,
  type RiLinkedRows,
  type RiRegisterCandidate,
  type RiRegisterWorkbook,
  type RiFamilyCategory,
  type RiFcFamily,
  type RiCurvePoint,
  type RiBreakdownId,
  type RiPlantTotal,
  type RiCause,
  type RiCausePart,
  type RiSampledFrequencies,
  type RiUncertaintyCause,
  type RiUncertaintyCauseId,
  type RiUncertaintyRow,
  type RiSensitivityRow,
  type RiCaseRow,
  type RiMeasureSource,
  type RiMeasureRoleSpec,
  type CommentView,
  type CcScore,
};
