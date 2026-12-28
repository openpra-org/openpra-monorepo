import type {
  ModelUncertaintySource,
  RiInputContributor,
  RiInputImportance,
  RiInputs,
  RiLinkedUncertaintyDetail,
  RiskIntegration,
} from "interfaces-mef-types/ri/risk-integration";
import { type EventSequenceAnalysis } from "interfaces-mef-types/es/event-sequence-analysis";
import { chainCategories } from "./riChain";
import { type RiUpstream } from "./riWorkbookContext";
import { ELEMENT_CODE_BY_TYPE, type RiLinkCode } from "./riViewData";
import { loadLinkedEs, loadLinkedEsq, loadLinkedMs, loadLinkedPos, loadLinkedRc } from "./riWorkbookApi";
import {
  applicationContextOf,
  consequenceInputs,
  registerCandidates,
  riLinkedRows,
  sameItem,
  scopeWithLinkedData,
  scopeWithoutLinkedData,
  type RiLinkedRows,
  type RiRegisterCandidate,
} from "./riSelectors";

interface RiTableView<Row, Detail> {
  rows: Row[];
  leftovers: Detail[];
}

interface RiTableSaved<Row, Detail> {
  rows: Row[];
  details: Detail[];
}

type RiMutation = (ri: RiskIntegration) => RiskIntegration;

const NO_UPSTREAM: RiUpstream = { options: { POS: [], ES: [], ESQ: [], MS: [], RC: [] } };

const LINKED_ROWS = new WeakMap<RiUpstream, RiLinkedRows>();

const REGISTER_SRS: ModelUncertaintySource["implementsSrs"] = [{ sr: "RI-C1", hlr: "C" }, { sr: "RI-C3", hlr: "C" }];

function linkedRowsOf(upstream: RiUpstream): RiLinkedRows {
  const cached = LINKED_ROWS.get(upstream);
  if (cached !== undefined) return cached;
  const rows = riLinkedRows(upstream.es, upstream.esq);
  LINKED_ROWS.set(upstream, rows);
  return rows;
}

function filled(text: string | undefined): text is string {
  return text !== undefined && text.trim().length > 0;
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((entry, index) => entry === right[index]);
}

function typedOnly<Row extends { manual?: { source: string } }>(rows: Row[] | undefined): Row[] {
  return (rows ?? []).filter((row) => row.manual !== undefined);
}

function inputsHoldCopies(inputs: RiInputs | undefined): boolean {
  if (inputs === undefined) return false;
  return inputs.families.some((row) => row.manual === undefined)
    || inputs.sequences.some((row) => row.manual === undefined)
    || inputs.consequences.some((row) => row.manual === undefined)
    || (inputs.contributors ?? []).some((row) => row.manual === undefined)
    || (inputs.importance ?? []).some((row) => row.manual === undefined);
}

function inputsHaveContent(inputs: RiInputs): boolean {
  return inputs.families.length > 0
    || inputs.sequences.length > 0
    || inputs.consequences.length > 0
    || (inputs.contributors ?? []).length > 0
    || (inputs.importance ?? []).length > 0
    || (inputs.unavailable ?? []).length > 0
    || (inputs.linkedFamilyDetails ?? []).length > 0
    || (inputs.linkedSequenceDetails ?? []).length > 0
    || (inputs.linkedConsequenceDetails ?? []).length > 0;
}

function inputsView(ri: RiskIntegration, upstream: RiUpstream): RiInputs | undefined {
  const saved = ri.inputs;
  const rc = upstream.rc;
  const fromEs = upstream.es !== undefined;
  const fromEsq = upstream.esq !== undefined;
  if (saved === undefined && !fromEs && !fromEsq && rc === undefined) return undefined;
  const linked = linkedRowsOf(upstream);
  const contributors: RiInputContributor[] | undefined = fromEsq ? [...linked.contributors, ...typedOnly(saved?.contributors)] : saved?.contributors;
  const importance: RiInputImportance[] | undefined = fromEsq ? [...linked.importance, ...typedOnly(saved?.importance)] : saved?.importance;
  return {
    ...(saved?.importedAt === undefined ? {} : { importedAt: saved.importedAt }),
    sources: saved?.sources ?? [],
    families: fromEs ? [...linked.families, ...typedOnly(saved?.families)] : saved?.families ?? [],
    sequences: fromEs ? [...linked.sequences, ...typedOnly(saved?.sequences)] : saved?.sequences ?? [],
    consequences: rc === undefined ? saved?.consequences ?? [] : [...consequenceInputs(ri, rc), ...typedOnly(saved?.consequences)],
    ...(contributors === undefined ? {} : { contributors }),
    ...(importance === undefined ? {} : { importance }),
    ...(saved?.unavailable === undefined ? {} : { unavailable: saved.unavailable }),
    ...(saved?.linkedFamilyDetails === undefined ? {} : { linkedFamilyDetails: saved.linkedFamilyDetails }),
    ...(saved?.linkedSequenceDetails === undefined ? {} : { linkedSequenceDetails: saved.linkedSequenceDetails }),
    ...(saved?.linkedConsequenceDetails === undefined ? {} : { linkedConsequenceDetails: saved.linkedConsequenceDetails }),
  };
}

function inputsSaved(view: RiskIntegration, upstream: RiUpstream): RiInputs | undefined {
  const inputs = view.inputs;
  if (inputs === undefined) return undefined;
  const fromEs = upstream.es !== undefined;
  const fromEsq = upstream.esq !== undefined;
  const fromRc = upstream.rc !== undefined;
  if (!fromEs && !fromEsq && !fromRc) return inputs;
  const contributors = fromEsq ? typedOnly(inputs.contributors) : inputs.contributors;
  const importance = fromEsq ? typedOnly(inputs.importance) : inputs.importance;
  const rows: RiInputs = {
    sources: [],
    families: fromEs ? typedOnly(inputs.families) : inputs.families,
    sequences: fromEs ? typedOnly(inputs.sequences) : inputs.sequences,
    consequences: fromRc ? typedOnly(inputs.consequences) : inputs.consequences,
    ...(contributors === undefined || (fromEsq && contributors.length === 0) ? {} : { contributors }),
    ...(importance === undefined || (fromEsq && importance.length === 0) ? {} : { importance }),
    ...(inputs.unavailable === undefined ? {} : { unavailable: inputs.unavailable }),
    ...(inputs.linkedFamilyDetails === undefined ? {} : { linkedFamilyDetails: inputs.linkedFamilyDetails }),
    ...(inputs.linkedSequenceDetails === undefined ? {} : { linkedSequenceDetails: inputs.linkedSequenceDetails }),
    ...(inputs.linkedConsequenceDetails === undefined ? {} : { linkedConsequenceDetails: inputs.linkedConsequenceDetails }),
  };
  if (!inputsHaveContent(rows)) return undefined;
  if (!inputsHoldCopies(rows)) return rows;
  return { ...rows, sources: inputs.sources, ...(inputs.importedAt === undefined ? {} : { importedAt: inputs.importedAt }) };
}

function uncertaintyMatches(row: { originatingElement: ModelUncertaintySource["originatingElement"]; name: string }, candidate: RiRegisterCandidate): boolean {
  return row.originatingElement === candidate.element && sameItem(row.name, candidate.name);
}

function linkedUncertaintyId(candidate: RiRegisterCandidate): string {
  return `${ELEMENT_CODE_BY_TYPE[candidate.element] ?? candidate.element}:${candidate.name.trim().toLowerCase()}`;
}

function uncertaintyDetailOf(row: ModelUncertaintySource): RiLinkedUncertaintyDetail {
  return {
    uuid: row.uuid,
    originatingElement: row.originatingElement,
    name: row.name,
    ...(row.impactScope === undefined || row.impactScope.length === 0 ? {} : { impactScope: row.impactScope }),
    ...(row.affectedMetrics.length === 0 ? {} : { affectedMetrics: row.affectedMetrics }),
    ...(filled(row.impactAssessment) ? { impactAssessment: row.impactAssessment } : {}),
    ...(filled(row.frequencyImpactRef) ? { frequencyImpactRef: row.frequencyImpactRef } : {}),
    ...(filled(row.consequenceImpactRef) ? { consequenceImpactRef: row.consequenceImpactRef } : {}),
    ...(filled(row.characterizationMethod) ? { characterizationMethod: row.characterizationMethod } : {}),
    ...(row.alternatives === undefined || row.alternatives.length === 0 ? {} : { alternatives: row.alternatives }),
    ...(row.recommendations === undefined || row.recommendations.length === 0 ? {} : { recommendations: row.recommendations }),
  };
}

function uncertaintyDetailHasContent(detail: RiLinkedUncertaintyDetail, candidate: RiRegisterCandidate): boolean {
  return Object.keys(detail).length > 3 || detail.uuid !== linkedUncertaintyId(candidate);
}

function linkedUncertainty(candidate: RiRegisterCandidate, own: RiLinkedUncertaintyDetail | undefined): ModelUncertaintySource {
  return {
    uuid: own?.uuid ?? linkedUncertaintyId(candidate),
    name: candidate.name,
    description: candidate.description,
    originatingElement: candidate.element,
    ...(own?.impactScope === undefined ? {} : { impactScope: own.impactScope }),
    affectedMetrics: own?.affectedMetrics ?? [],
    impactAssessment: own?.impactAssessment ?? "",
    ...(own?.frequencyImpactRef === undefined ? {} : { frequencyImpactRef: own.frequencyImpactRef }),
    ...(own?.consequenceImpactRef === undefined ? {} : { consequenceImpactRef: own.consequenceImpactRef }),
    ...(own?.characterizationMethod === undefined ? {} : { characterizationMethod: own.characterizationMethod }),
    ...(candidate.assumptions.length === 0 ? {} : { relatedAssumptions: candidate.assumptions }),
    ...(own?.alternatives === undefined ? {} : { alternatives: own.alternatives }),
    ...(own?.recommendations === undefined ? {} : { recommendations: own.recommendations }),
    implementsSrs: REGISTER_SRS,
  };
}

function uncertaintiesView(saved: RiskIntegration, candidates: RiRegisterCandidate[]): RiTableView<ModelUncertaintySource, RiLinkedUncertaintyDetail> {
  const rows = saved.modelUncertaintySources;
  const details = saved.linkedUncertaintyDetails ?? [];
  if (candidates.length === 0) return { rows, leftovers: details };
  const used = new Set<ModelUncertaintySource>();
  const attached = new Set<RiLinkedUncertaintyDetail>();
  const linked = candidates.map((candidate): ModelUncertaintySource => {
    const typed = rows.find((row) => row.overridesLink === true && uncertaintyMatches(row, candidate));
    if (typed !== undefined) {
      used.add(typed);
      return typed;
    }
    const detail = details.find((entry) => uncertaintyMatches(entry, candidate));
    if (detail !== undefined) {
      attached.add(detail);
      return linkedUncertainty(candidate, detail);
    }
    const copy = rows.find((row) => row.overridesLink !== true && uncertaintyMatches(row, candidate));
    if (copy === undefined) return linkedUncertainty(candidate, undefined);
    used.add(copy);
    const unchanged = copy.description === candidate.description && sameList(copy.relatedAssumptions ?? [], candidate.assumptions);
    return unchanged ? linkedUncertainty(candidate, uncertaintyDetailOf(copy)) : { ...copy, overridesLink: true };
  });
  return {
    rows: [...linked, ...rows.filter((row) => !used.has(row))],
    leftovers: details.filter((detail) => !attached.has(detail)),
  };
}

function uncertaintiesSaved(view: RiskIntegration, candidates: RiRegisterCandidate[]): RiTableSaved<ModelUncertaintySource, RiLinkedUncertaintyDetail> {
  const leftovers = view.linkedUncertaintyDetails ?? [];
  if (candidates.length === 0) return { rows: view.modelUncertaintySources, details: leftovers };
  const taken = new Set<RiRegisterCandidate>();
  const rows: ModelUncertaintySource[] = [];
  const details: RiLinkedUncertaintyDetail[] = [];
  for (const row of view.modelUncertaintySources) {
    const candidate = candidates.find((entry) => !taken.has(entry) && uncertaintyMatches(row, entry));
    if (candidate === undefined) {
      rows.push(row);
      continue;
    }
    taken.add(candidate);
    if (row.overridesLink === true) {
      rows.push(row);
      continue;
    }
    const detail = uncertaintyDetailOf(row);
    if (uncertaintyDetailHasContent(detail, candidate)) details.push(detail);
  }
  for (const leftover of leftovers) {
    if (!details.some((detail) => detail.originatingElement === leftover.originatingElement && sameItem(detail.name, leftover.name))) details.push(leftover);
  }
  return { rows, details };
}

function riWithLinkedData(saved: RiskIntegration, upstream: RiUpstream = NO_UPSTREAM): RiskIntegration {
  const inputs = inputsView(saved, upstream);
  const register = uncertaintiesView(saved, registerCandidates(upstream));
  const { inputs: _inputs, modelUncertaintySources: _register, linkedUncertaintyDetails: _uncertainties, ...rest } = saved;
  return {
    ...rest,
    scopeDefinition: scopeWithLinkedData(saved.scopeDefinition, upstream),
    ...(inputs === undefined ? {} : { inputs }),
    modelUncertaintySources: register.rows,
    ...(register.leftovers.length === 0 ? {} : { linkedUncertaintyDetails: register.leftovers }),
  };
}

function riWithoutLinkedData(view: RiskIntegration, upstream: RiUpstream = NO_UPSTREAM): RiskIntegration {
  const inputs = inputsSaved(view, upstream);
  const register = uncertaintiesSaved(view, registerCandidates(upstream));
  const { inputs: _inputs, modelUncertaintySources: _register, linkedUncertaintyDetails: _uncertainties, ...rest } = view;
  return {
    ...rest,
    scopeDefinition: scopeWithoutLinkedData(view.scopeDefinition, upstream),
    ...(inputs === undefined ? {} : { inputs }),
    modelUncertaintySources: register.rows,
    ...(register.details.length === 0 ? {} : { linkedUncertaintyDetails: register.details }),
  };
}

function riShowsSavedCopies(ri: RiskIntegration): boolean {
  return ri.workflowState !== "DRAFT" && ri.workflowState !== "REVISION_REQUIRED" && inputsHoldCopies(ri.inputs);
}

function countText(count: number, one: string, many: string): string | undefined {
  return count === 0 ? undefined : `${String(count)} ${count === 1 ? one : many}`;
}

function riRowsReplacedByLink(ri: RiskIntegration, code: RiLinkCode): string | undefined {
  const inputs = ri.inputs;
  if (inputs === undefined || applicationContextOf(ri).linkedWorkbooks[code] !== undefined) return undefined;
  const parts: (string | undefined)[] = code === "ES"
    ? [countText(inputs.families.length, "family", "families"), countText(inputs.sequences.length, "sequence", "sequences")]
    : code === "ESQ"
      ? [countText((inputs.contributors ?? []).length, "contributor", "contributors"), countText((inputs.importance ?? []).length, "importance measure", "importance measures")]
      : code === "RC"
        ? [countText(inputs.consequences.length, "result", "results")]
        : [];
  const named = parts.filter(filled);
  return named.length === 0 ? undefined : named.join(" and ");
}

function withFamilyRowsReplaced(ri: RiskIntegration, es: EventSequenceAnalysis): RiskIntegration {
  const inputs = ri.inputs;
  if (inputs === undefined) return ri;
  const linked = chainCategories({ ...inputs, families: riLinkedRows(es, undefined).families });
  return {
    ...ri,
    inputs: { ...inputs, families: [], sequences: [], consequences: inputs.consequences.filter((row) => row.manual === undefined || linked.includes(row.releaseCategoryId)) },
  };
}

function withQuantificationRowsReplaced(ri: RiskIntegration): RiskIntegration {
  const inputs = ri.inputs;
  if (inputs === undefined) return ri;
  const { contributors: _contributors, importance: _importance, ...rest } = inputs;
  return { ...ri, inputs: rest };
}

function withConsequenceRowsReplaced(ri: RiskIntegration): RiskIntegration {
  const inputs = ri.inputs;
  return inputs === undefined ? ri : { ...ri, inputs: { ...inputs, consequences: [] } };
}

function unchanged(ri: RiskIntegration): RiskIntegration {
  return ri;
}

async function loadRiLinkReplacement(code: RiLinkCode, workbookId: string): Promise<RiMutation> {
  if (code === "ES") {
    const es = await loadLinkedEs(workbookId);
    return (ri) => withFamilyRowsReplaced(ri, es);
  }
  if (code === "ESQ") {
    await loadLinkedEsq(workbookId);
    return withQuantificationRowsReplaced;
  }
  if (code === "RC") {
    await loadLinkedRc(workbookId);
    return withConsequenceRowsReplaced;
  }
  if (code === "MS") {
    await loadLinkedMs(workbookId);
    return unchanged;
  }
  await loadLinkedPos(workbookId);
  return unchanged;
}

export {
  loadRiLinkReplacement,
  riRowsReplacedByLink,
  riShowsSavedCopies,
  riWithLinkedData,
  riWithoutLinkedData,
  type RiMutation,
};
