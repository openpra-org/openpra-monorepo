import type { RadiologicalConsequenceAnalysis, RcSubElement } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcCaseStep } from "interfaces-mef-types/rc/case-records";
import { caseChecks, currentRcCase } from "./case-records";
import { rcLatestCategoryResult, rcTypedConsequences } from "./family-consequences";
import { rcFamilyReferenceMatches } from "./linked-data";
import { rcMetricIssues } from "./metrics";
import { rcRunInputsChanged } from "./run-inputs";

export interface RcStepLinks {
  es?: { workbookId: string; categoryIds?: string[] };
  unavailable?: string[];
}

export { rcFamilyReferenceMatches };

export function rcScopeChecks(rc: RadiologicalConsequenceAnalysis, links: RcStepLinks = {}): string[] {
  const items: string[] = [];
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
  const metrics = rc.scope.metrics ?? [];
  if (!rc.linkedWorkbooks?.ES) items.push("Link the Event Sequence Analysis workbook that defines the release categories.");
  for (const code of links.unavailable ?? []) items.push(`The linked ${code} workbook is unavailable. Fix the link in Step 01.`);
  if (!categories.length) items.push(rc.linkedWorkbooks?.ES ? "The linked ES workbook lists no release category." : "Add a release category.");
  const listed = links.es?.categoryIds;
  if (listed !== undefined) {
    for (const category of categories.filter((entry) => !listed.includes(entry.releaseCategory)))
      items.push(`${category.releaseCategory}: linked row not found. The ES workbook does not list this release category.`);
  }
  for (const category of categories) {
    const source = caseChecks(currentRcCase(rc, category.releaseCategory)).find((check) => check.key === "source");
    for (const item of source?.items ?? []) items.push(`${category.releaseCategory}: ${item}`);
  }
  if (!metrics.length) items.push("Define at least one consequence metric.");
  for (const metric of metrics) for (const issue of rcMetricIssues(metric)) items.push(`${metric.id}: ${issue}`);
  return items;
}

export function rcQuantificationChecks(rc: RadiologicalConsequenceAnalysis): string[] {
  const items: string[] = [];
  const records = rc.consequenceQuantification.caseRecords, typed = rcTypedConsequences(rc);
  for (const category of rc.releaseCategoryToConsequence.releaseCategoryInputs) {
    const id = category.releaseCategory, data = currentRcCase(rc, id);
    for (const metric of data.metrics ?? []) {
      const name = metric.name.trim() || metric.id;
      const result = rcLatestCategoryResult(records, id, metric.id);
      if (result === undefined) {
        if (!typed.some((entry) => entry.categoryId === id && entry.result.metric === name)) items.push(`${id}: set the values of record for ${name}.`);
        continue;
      }
      const snapshot = records?.snapshots.find((entry) => entry.id === result.snapshotId);
      if (rcRunInputsChanged(snapshot, metric.id, data)) items.push(`${id}: the values of record for ${name} use older inputs.`);
    }
  }
  return items;
}

const caseSubElements: Record<RcCaseStep, RcSubElement> = { source: "RCRE", site: "RCPA", weather: "RCME", transport: "RCAD" };

export function rcSubElementChecks(rc: RadiologicalConsequenceAnalysis, links: RcStepLinks = {}): Record<RcSubElement, string[]> {
  const checks: Record<RcSubElement, string[]> = { RCRE: rcScopeChecks(rc, links), RCPA: [], RCME: [], RCAD: [], RCQ: rcQuantificationChecks(rc) };
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => category.releaseCategory);
  const perCategory = new Set<RcCaseStep>(["transport"]);
  (categories.length ? categories : [""]).forEach((categoryId, index) => {
    for (const check of caseChecks(currentRcCase(rc, categoryId))) {
      if (check.key === "source") continue;
      if (!perCategory.has(check.key) && index > 0) continue;
      const target = checks[caseSubElements[check.key]];
      for (const item of check.items) {
        const text = perCategory.has(check.key) && categoryId ? `${categoryId}: ${item}` : item;
        if (!target.includes(text)) target.push(text);
      }
    }
  });
  return checks;
}
