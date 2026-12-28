import { EndState } from "interfaces-mef-types/core/events";
import {
  type RiInputConsequence,
  type RiInputFamily,
  type RiInputs,
  type RiInputSequence,
} from "interfaces-mef-types/ri/risk-integration";

interface RiChainMember {
  sequence: RiInputSequence;
  share: number;
}

interface RiChainFamily {
  family: RiInputFamily;
  members: RiChainMember[];
  shareTotal: number;
}

interface RiChainPath {
  family: RiInputFamily;
  sequence?: RiInputSequence;
  share: number;
}

interface RiChainPart {
  family: RiInputFamily;
  frequency?: number;
  conditional?: number;
  category?: string;
  contribution?: number;
  missing: boolean;
}

interface RiChain {
  families: RiChainFamily[];
  byFamily: Map<string, RiChainFamily>;
}

const EMPTY_CHAIN: RiChain = { families: [], byFamily: new Map() };

const CHAINS = new WeakMap<RiInputs, RiChain>();

function sequenceWeight(sequence: RiInputSequence): number {
  const mean = sequence.frequency?.mean ?? 0;
  return mean > 0 ? mean : 0;
}

function chainFamily(family: RiInputFamily, sequencesById: Map<string, RiInputSequence>): RiChainFamily {
  const sequences = family.memberSequenceIds.flatMap((id) => {
    const sequence = sequencesById.get(id);
    return sequence === undefined ? [] : [sequence];
  });
  const weightTotal = sequences.reduce((sum, sequence) => sum + (sequence.familyShare === undefined ? sequenceWeight(sequence) : 0), 0);
  const members = sequences.map((sequence): RiChainMember => ({
    sequence,
    share: sequence.familyShare ?? (weightTotal > 0 ? sequenceWeight(sequence) / weightTotal : 0),
  }));
  return { family, members, shareTotal: members.reduce((sum, member) => sum + member.share, 0) };
}

function riChain(inputs: RiInputs | undefined): RiChain {
  if (inputs === undefined) return EMPTY_CHAIN;
  const cached = CHAINS.get(inputs);
  if (cached !== undefined) return cached;
  const sequencesById = new Map(inputs.sequences.map((sequence): [string, RiInputSequence] => [sequence.id, sequence]));
  const families = inputs.families.map((family) => chainFamily(family, sequencesById));
  const byFamily = new Map<string, RiChainFamily>();
  for (const entry of families) {
    if (!byFamily.has(entry.family.id)) byFamily.set(entry.family.id, entry);
  }
  const chain: RiChain = { families, byFamily };
  CHAINS.set(inputs, chain);
  return chain;
}

function chainPaths(inputs: RiInputs | undefined, family: RiInputFamily): RiChainPath[] {
  const members = riChain(inputs).byFamily.get(family.id)?.members ?? [];
  const paths = members.filter((member) => member.share > 0).map((member): RiChainPath => ({ family, sequence: member.sequence, share: member.share }));
  return paths.length > 0 ? paths : [{ family, share: 1 }];
}

function chainCategories(inputs: RiInputs | undefined): string[] {
  const categories = new Set<string>();
  for (const family of inputs?.families ?? []) {
    if (family.endState !== EndState.RADIONUCLIDE_RELEASE) continue;
    for (const category of family.releaseCategoryIds) categories.add(category);
  }
  return [...categories].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function chainResult(inputs: RiInputs | undefined, category: string, measureName: string | undefined): RiInputConsequence | undefined {
  return inputs?.consequences.find((consequence) => consequence.releaseCategoryId === category && consequence.measure === measureName);
}

function chainParts(
  inputs: RiInputs | undefined,
  measureName: string | undefined,
  frequencyOf: (family: RiInputFamily) => number | undefined,
  valueOf: (consequence: RiInputConsequence) => number | undefined,
): RiChainPart[] {
  return (inputs?.families ?? []).map((family): RiChainPart => {
    const frequency = frequencyOf(family);
    const part: RiChainPart = { family, missing: false };
    if (frequency !== undefined) part.frequency = frequency;
    if (family.endState !== EndState.RADIONUCLIDE_RELEASE) {
      part.conditional = 0;
      part.contribution = 0;
      return part;
    }
    let best: { value: number; category: string } | undefined;
    let missing = measureName === undefined || family.releaseCategoryIds.length === 0 || frequency === undefined;
    for (const category of family.releaseCategoryIds) {
      const result = chainResult(inputs, category, measureName);
      const value = result === undefined ? undefined : valueOf(result);
      if (value === undefined) {
        missing = true;
        continue;
      }
      if (best === undefined || value > best.value) best = { value, category };
    }
    part.missing = missing;
    if (!missing && best !== undefined && frequency !== undefined) {
      part.conditional = best.value;
      part.category = best.category;
      part.contribution = frequency * best.value;
    }
    return part;
  });
}

export {
  chainCategories,
  chainParts,
  chainPaths,
  chainResult,
  riChain,
  type RiChainFamily,
  type RiChainMember,
  type RiChainPart,
  type RiChainPath,
};
