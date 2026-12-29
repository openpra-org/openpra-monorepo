import type { EventSequenceAnalysis, EventSequenceFamily } from "interfaces-mef-types/es/event-sequence-analysis";
import type { MechanisticSourceTermAnalysis } from "interfaces-mef-types/ms/mechanistic-source-term-analysis";
import type {
  RadiologicalConsequenceAnalysis,
  RcLinkedSourceTerm,
  ReleaseCategoryInputs,
  ReleaseCharacteristics,
} from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcSourceTerm, RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { EventSequenceFamilyWorkbookReference } from "interfaces-mef-types/modeling/references";
import { withRcFamilyConsequences } from "./family-consequences";
import { rcMsInventoryIds, rcMsSourceTermFor, rcSourceTermFromMs } from "./ms-source-term";
import { withSourceTermSummary } from "./source-term-summary";

export type RcLinkedEsAnalysis = Pick<EventSequenceAnalysis, "eventSequenceFamilies" | "releaseCategoryMappings">;
export type RcLinkedMsAnalysis = Pick<MechanisticSourceTermAnalysis, "sourceTermDefinitions" | "sourceInventories" | "transportBarrierAssessments" | "releaseCategories">;

export interface RcLinkedData {
  es?: { workbookId: string; analysis: RcLinkedEsAnalysis };
  ms?: { workbookId: string; analysis: RcLinkedMsAnalysis };
}

export interface RcSourceChoice {
  sourceTermId: string;
  inventoryIds: string[];
}

export interface RcSourceLink {
  choice: RcSourceChoice;
  values?: RcSourceTermValues;
  issues: string[];
}

const NO_LINKED_DATA: RcLinkedData = {};

function sourceSignature(values: RcSourceTermValues): string {
  return JSON.stringify([
    values.groups.map((group) => [group.id, group.name]),
    values.inventory.map((row) => [row.name, row.activityBq, row.group]),
    values.releases.map((release) => [release.id, release.startSeconds ?? null, release.durationSeconds ?? null, release.heightMetres ?? null, release.fractions]),
  ]);
}

export function rcTextFingerprint(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619) >>> 0;
  return hash === 0 ? 1 : hash;
}

export function rcSourceFingerprint(values: RcSourceTermValues): number {
  return rcTextFingerprint(sourceSignature(values));
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

function sameChoice(left: RcSourceChoice | undefined, right: RcSourceChoice | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return left.sourceTermId === right.sourceTermId && sameIds(left.inventoryIds, right.inventoryIds);
}

function defaultChoice(ms: RcLinkedMsAnalysis, categoryId: string): RcSourceChoice | undefined {
  const definition = rcMsSourceTermFor(ms, categoryId);
  return definition === undefined ? undefined : { sourceTermId: definition.uuid, inventoryIds: rcMsInventoryIds(ms, categoryId) };
}

function savedChoice(category: ReleaseCategoryInputs): RcSourceChoice | undefined {
  const held = category.linkedSourceTerm ?? category.sourceTerm?.msSource;
  return held === undefined ? undefined : { sourceTermId: held.sourceTermId, inventoryIds: held.inventoryIds };
}

export function rcSourceLink(category: ReleaseCategoryInputs, ms: RcLinkedMsAnalysis): RcSourceLink | undefined {
  const choice = savedChoice(category) ?? defaultChoice(ms, category.releaseCategory);
  if (choice === undefined) return undefined;
  const definition = ms.sourceTermDefinitions.find((entry) => entry.uuid === choice.sourceTermId);
  if (definition === undefined) return { choice, issues: [`The linked MS workbook has no source term ${choice.sourceTermId}.`] };
  const conversion = rcSourceTermFromMs(definition, ms.sourceInventories.filter((inventory) => choice.inventoryIds.includes(inventory.uuid)));
  return { choice, ...(conversion.values === undefined ? {} : { values: conversion.values }), issues: conversion.issues };
}

export function rcSourceWithoutLink(source: RcSourceTerm): RcSourceTerm {
  if (source.msSource === undefined) return source;
  const { msSource: _link, ...rest } = source;
  return rest;
}

function linkedRevision(category: ReleaseCategoryInputs, values: RcSourceTermValues): number {
  const fingerprint = rcSourceFingerprint(values);
  const copy = category.sourceTerm;
  if (copy !== undefined) return copy.revision;
  const baseline = category.linkedSourceTerm;
  return baseline?.revision !== undefined && baseline.fingerprint === fingerprint ? baseline.revision : fingerprint;
}

function copyIsLinked(category: ReleaseCategoryInputs, link: RcSourceLink | undefined): boolean {
  const copy = category.sourceTerm;
  return copy?.msSource !== undefined && link?.values !== undefined && sourceSignature(copy.values) === sourceSignature(link.values);
}

function sourceView(category: ReleaseCategoryInputs, ms: RcLinkedData["ms"], linkedToMs: boolean): ReleaseCategoryInputs {
  if (ms === undefined) {
    const held = category.sourceTerm;
    return linkedToMs || held?.msSource === undefined ? category : { ...category, sourceTerm: rcSourceWithoutLink(held) };
  }
  const link = rcSourceLink(category, ms.analysis);
  const saved = category.sourceTerm;
  if (saved !== undefined && !copyIsLinked(category, link)) return withSourceTermSummary({ ...category, sourceTerm: rcSourceWithoutLink(saved) });
  if (link?.values === undefined) return category;
  return withSourceTermSummary({
    ...category,
    sourceTerm: { revision: linkedRevision(category, link.values), values: link.values, msSource: { workbookId: ms.workbookId, sourceTermId: link.choice.sourceTermId, inventoryIds: link.choice.inventoryIds } },
    sourceTermDefinitionRef: link.choice.sourceTermId,
  });
}

function withoutSummary(characteristics: ReleaseCharacteristics): ReleaseCharacteristics {
  const { numberOfPlumes: _plumes, radionuclideGroupFractions: _fractions, releasePhaseTimings: _timings, releaseHeight: _height, releaseHeightDescription: _heightText, ...kept } = characteristics;
  return kept;
}

function sourceSaved(category: ReleaseCategoryInputs, ms: RcLinkedData["ms"]): ReleaseCategoryInputs {
  if (ms === undefined) return category;
  const source = category.sourceTerm;
  if (source === undefined) {
    const picked = category.linkedSourceTerm;
    if (picked === undefined || picked.revision !== undefined) return category;
    if (!sameChoice({ sourceTermId: picked.sourceTermId, inventoryIds: picked.inventoryIds }, defaultChoice(ms.analysis, category.releaseCategory))) return category;
    const { linkedSourceTerm: _default, ...rest } = category;
    return rest;
  }
  if (source.msSource === undefined) return category;
  const { sourceTerm: _source, sourceTermDefinitionRef: _reference, linkedSourceTerm: wanted, ...rest } = category;
  const shown: RcSourceChoice = { sourceTermId: source.msSource.sourceTermId, inventoryIds: source.msSource.inventoryIds };
  const choice: RcSourceChoice = wanted === undefined ? shown : { sourceTermId: wanted.sourceTermId, inventoryIds: wanted.inventoryIds };
  const fingerprint = rcSourceFingerprint(source.values);
  const keepsBaseline = sameChoice(choice, shown) && source.revision !== fingerprint;
  const chosen = !sameChoice(choice, defaultChoice(ms.analysis, category.releaseCategory));
  const held: RcLinkedSourceTerm | undefined = chosen || keepsBaseline
    ? { ...choice, ...(keepsBaseline ? { revision: source.revision, fingerprint } : {}) }
    : undefined;
  return { ...rest, ...(held === undefined ? {} : { linkedSourceTerm: held }), releaseCharacteristics: withoutSummary(category.releaseCharacteristics) };
}

function esCategoryIds(es: RcLinkedEsAnalysis): string[] {
  return [...new Set([
    ...(es.releaseCategoryMappings ?? []).map((mapping) => mapping.releaseCategoryId),
    ...es.eventSequenceFamilies.flatMap((family) => family.releaseCategoryIds ?? []),
  ])];
}

export function rcListedCategoryIds(es: RcLinkedEsAnalysis): string[] {
  return esCategoryIds(es);
}

export function rcFamilyReferenceMatches(reference: EventSequenceFamilyWorkbookReference, workbookId: string, familyId: string): boolean {
  return reference.entityId === familyId && (reference.workbookId === workbookId || reference.workbookId.startsWith("example-"));
}

function withLiveFamilyReferences(rc: RadiologicalConsequenceAnalysis, es: RcLinkedData["es"]): RadiologicalConsequenceAnalysis {
  if (es === undefined) return rc;
  const known = new Set(es.analysis.eventSequenceFamilies.map((family) => family.uuid));
  const entries = rc.consequenceQuantification.eventSequenceConsequences;
  const moved = entries.map((entry) => {
    const reference = entry.eventSequenceFamilyReference;
    if (reference === undefined || reference.workbookId === es.workbookId || !known.has(reference.entityId)) return entry;
    if (!rcFamilyReferenceMatches(reference, es.workbookId, reference.entityId)) return entry;
    return { ...entry, eventSequenceFamilyReference: { ...reference, workbookId: es.workbookId } };
  });
  if (moved.every((entry, index) => entry === entries[index])) return rc;
  return { ...rc, consequenceQuantification: { ...rc.consequenceQuantification, eventSequenceConsequences: moved } };
}

function linkedCategoryOf(family: EventSequenceFamily, categoryIds: ReadonlySet<string>): string | undefined {
  return (family.releaseCategoryIds ?? []).find((id) => categoryIds.has(id));
}

function characteristicsEmpty(characteristics: ReleaseCharacteristics): boolean {
  return Object.values(characteristics).every((value) => value === undefined || value === "" || (Array.isArray(value) && value.length === 0));
}

function categoryIsBlank(category: ReleaseCategoryInputs): boolean {
  return category.sourceTerm === undefined
    && category.linkedSourceTerm === undefined
    && (category.sourceTermDefinitionRef ?? "").trim().length === 0
    && (category.eventSequenceFamilyReferences ?? []).length === 0
    && characteristicsEmpty(category.releaseCharacteristics);
}

function categoriesView(saved: RadiologicalConsequenceAnalysis, linked: RcLinkedData): ReleaseCategoryInputs[] {
  const held = saved.releaseCategoryToConsequence.releaseCategoryInputs;
  const es = linked.es;
  const listed = es === undefined ? [] : esCategoryIds(es.analysis).filter((id) => !held.some((category) => category.releaseCategory === id));
  const all: ReleaseCategoryInputs[] = [...held, ...listed.map((releaseCategory): ReleaseCategoryInputs => ({ releaseCategory, releaseCharacteristics: {} }))];
  const linkedToMs = (saved.linkedWorkbooks?.MS ?? "").length > 0;
  if (es === undefined) return all.map((category) => sourceView(category, linked.ms, linkedToMs));
  const categoryIds = new Set(all.map((category) => category.releaseCategory));
  const assigned = new Map<string, string | undefined>();
  for (const family of es.analysis.eventSequenceFamilies) assigned.set(family.uuid, linkedCategoryOf(family, categoryIds));
  return all.map((category) => {
    const references = es.analysis.eventSequenceFamilies
      .filter((family) => assigned.get(family.uuid) === category.releaseCategory)
      .map((family): EventSequenceFamilyWorkbookReference => ({ referenceType: "EVENT_SEQUENCE_FAMILY", workbookId: es.workbookId, entityId: family.uuid }));
    const { eventSequenceFamilyReferences: _copied, ...rest } = category;
    return sourceView(references.length === 0 ? rest : { ...rest, eventSequenceFamilyReferences: references }, linked.ms, linkedToMs);
  });
}

function categoriesSaved(view: RadiologicalConsequenceAnalysis, linked: RcLinkedData): ReleaseCategoryInputs[] {
  const es = linked.es;
  const own = view.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => sourceSaved(category, linked.ms));
  if (es === undefined) return own;
  const listed = new Set(esCategoryIds(es.analysis));
  return own
    .map((category) => {
      const { eventSequenceFamilyReferences: _derived, ...rest } = category;
      return rest;
    })
    .filter((category) => !(listed.has(category.releaseCategory) && categoryIsBlank(category)));
}

function withUnlinkedSourcesTyped(rc: RadiologicalConsequenceAnalysis): RadiologicalConsequenceAnalysis {
  if ((rc.linkedWorkbooks?.MS ?? "").length > 0) return rc;
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
  if (categories.every((category) => category.sourceTerm?.msSource === undefined)) return rc;
  return {
    ...rc,
    releaseCategoryToConsequence: { ...rc.releaseCategoryToConsequence, releaseCategoryInputs: categories.map((category) => sourceView(category, undefined, false)) },
  };
}

export function rcWithLinkedData(saved: RadiologicalConsequenceAnalysis, linked: RcLinkedData = NO_LINKED_DATA): RadiologicalConsequenceAnalysis {
  if (linked.es === undefined && linked.ms === undefined) return withUnlinkedSourcesTyped(saved);
  const categories = categoriesView(saved, linked);
  const view = withLiveFamilyReferences({
    ...saved,
    releaseCategoryToConsequence: { ...saved.releaseCategoryToConsequence, releaseCategoryInputs: categories },
  }, linked.es);
  return rcDerivesFamilyConsequences(view, linked) ? withRcFamilyConsequences(view) : view;
}

export function rcWithoutLinkedData(view: RadiologicalConsequenceAnalysis, linked: RcLinkedData = NO_LINKED_DATA): RadiologicalConsequenceAnalysis {
  if (linked.es === undefined && linked.ms === undefined) return view;
  const categories = categoriesSaved(view, linked);
  return { ...view, releaseCategoryToConsequence: { ...view.releaseCategoryToConsequence, releaseCategoryInputs: categories } };
}

export function rcLinkedDataFor(rc: RadiologicalConsequenceAnalysis, linked: RcLinkedData): RcLinkedData {
  const ids = rc.linkedWorkbooks;
  const es = linked.es !== undefined && linked.es.workbookId === ids?.ES ? linked.es : undefined;
  const ms = linked.ms !== undefined && linked.ms.workbookId === ids?.MS ? linked.ms : undefined;
  if (es === linked.es && ms === linked.ms) return linked;
  return { ...(es === undefined ? {} : { es }), ...(ms === undefined ? {} : { ms }) };
}

export function rcShowsSavedCopies(rc: RadiologicalConsequenceAnalysis): boolean {
  const state = rc.workflowState ?? "DRAFT";
  if (state === "DRAFT" || state === "REVISION_REQUIRED") return false;
  return rc.releaseCategoryToConsequence.releaseCategoryInputs.some((category) => category.sourceTerm?.msSource !== undefined || (category.eventSequenceFamilyReferences ?? []).length > 0);
}

export function rcSavedForm(view: RadiologicalConsequenceAnalysis, linked: RcLinkedData = NO_LINKED_DATA): RadiologicalConsequenceAnalysis {
  const derived = rcDerivesFamilyConsequences(view, linked) ? withRcFamilyConsequences(view) : view;
  const stored = rcWithoutLinkedData(derived, linked);
  return rcDerivesFamilyConsequences(stored, NO_LINKED_DATA) ? withRcFamilyConsequences(stored) : stored;
}

export function rcWithCategory(rc: RadiologicalConsequenceAnalysis, categoryId: string): RadiologicalConsequenceAnalysis {
  const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
  if (categoryId.trim().length === 0 || categories.some((category) => category.releaseCategory === categoryId)) return rc;
  return { ...rc, releaseCategoryToConsequence: { ...rc.releaseCategoryToConsequence, releaseCategoryInputs: [...categories, { releaseCategory: categoryId, releaseCharacteristics: {} }] } };
}

export function rcDerivesFamilyConsequences(rc: RadiologicalConsequenceAnalysis, linked: RcLinkedData): boolean {
  const linkedId = rc.linkedWorkbooks?.ES;
  return linkedId === undefined || linkedId.length === 0 || linked.es !== undefined;
}

export function rcSourceIsLinked(category: ReleaseCategoryInputs): boolean {
  return category.sourceTerm?.msSource !== undefined;
}

export function rcSourceStandsIn(category: ReleaseCategoryInputs, linked: RcLinkedData): boolean {
  const ms = linked.ms;
  if (ms === undefined || category.sourceTerm === undefined || category.sourceTerm.msSource !== undefined) return false;
  return rcSourceLink({ ...category, sourceTerm: undefined }, ms.analysis) !== undefined;
}

export function rcCategoryIsListed(categoryId: string, linked: RcLinkedData): boolean {
  return linked.es !== undefined && esCategoryIds(linked.es.analysis).includes(categoryId);
}

export function rcTypedSourceCategories(rc: RadiologicalConsequenceAnalysis, ms: RcLinkedMsAnalysis): string[] {
  return rc.releaseCategoryToConsequence.releaseCategoryInputs
    .filter((category) => category.sourceTerm !== undefined && category.sourceTerm.msSource === undefined && rcSourceLink({ ...category, sourceTerm: undefined, linkedSourceTerm: undefined }, ms) !== undefined)
    .map((category) => category.releaseCategory);
}

function withCategories(rc: RadiologicalConsequenceAnalysis, releaseCategoryInputs: ReleaseCategoryInputs[]): RadiologicalConsequenceAnalysis {
  return { ...rc, releaseCategoryToConsequence: { ...rc.releaseCategoryToConsequence, releaseCategoryInputs } };
}

function withoutOwnSource(category: ReleaseCategoryInputs): ReleaseCategoryInputs {
  const { sourceTerm: _typed, sourceTermDefinitionRef: _reference, ...rest } = category;
  return { ...rest, releaseCharacteristics: withoutSummary(category.releaseCharacteristics) };
}

export function rcWithTypedSourcesReplaced(rc: RadiologicalConsequenceAnalysis, ms: RcLinkedMsAnalysis): RadiologicalConsequenceAnalysis {
  const replaced = new Set(rcTypedSourceCategories(rc, ms));
  if (replaced.size === 0) return rc;
  return withCategories(rc, rc.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => (replaced.has(category.releaseCategory) ? withoutOwnSource(category) : category)));
}

export function rcWithSourceLinked(rc: RadiologicalConsequenceAnalysis, categoryId: string): RadiologicalConsequenceAnalysis {
  return withCategories(rc, rc.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => (category.releaseCategory === categoryId ? withoutOwnSource(category) : category)));
}

export function rcWithSourceChoice(rc: RadiologicalConsequenceAnalysis, categoryId: string, choice: RcSourceChoice): RadiologicalConsequenceAnalysis {
  return withCategories(rc, rc.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => (
    category.releaseCategory === categoryId ? { ...category, linkedSourceTerm: { sourceTermId: choice.sourceTermId, inventoryIds: choice.inventoryIds } } : category
  )));
}

export function rcSavedSourceRevision(saved: RadiologicalConsequenceAnalysis, categoryId: string): number {
  return saved.releaseCategoryToConsequence.releaseCategoryInputs.find((category) => category.releaseCategory === categoryId)?.sourceTerm?.revision ?? 0;
}

export function rcCategoriesNotListed(rc: RadiologicalConsequenceAnalysis, es: RcLinkedEsAnalysis): string[] {
  const listed = new Set(esCategoryIds(es));
  return rc.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => category.releaseCategory).filter((id) => !listed.has(id));
}

export function rcWithCategoriesReplaced(rc: RadiologicalConsequenceAnalysis, es: RcLinkedEsAnalysis): RadiologicalConsequenceAnalysis {
  const dropped = new Set(rcCategoriesNotListed(rc, es));
  if (dropped.size === 0) return rc;
  return withCategories(rc, rc.releaseCategoryToConsequence.releaseCategoryInputs.filter((category) => !dropped.has(category.releaseCategory)));
}
