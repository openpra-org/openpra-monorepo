import { type QuantilePoint, type UncertainExpression, type UncertainParameter, type UncertainUnit, type UncertainValue } from "interfaces-mef-types/core/uncertainty";
import { type UncertaintyExpressionSummary, type UncertaintyLawSummary, type UncertaintySampling } from "interfaces-shared-types/newly-developed-methods/shared";
import { type UncertaintyState } from "../newly-developed-methods/shared/useUncertainty";

type PosRangeRequest =
  | { kind: "LAW"; value: UncertainValue }
  | { kind: "SUM"; expression: UncertainExpression; unit: UncertainUnit; parameters: UncertainParameter[] }
  | { kind: "DECAY_HEAT"; time: UncertainValue; heatAfter: (time: readonly QuantilePoint[]) => UncertainValue };

type PosRange = { status: "pending" } | { status: "failed"; error: string } | { status: "ready"; low: number; high: number };

const LOW_PROBABILITY = 0.05;

const HIGH_PROBABILITY = 0.95;

const RANGE_PROBABILITIES: readonly number[] = [LOW_PROBABILITY, HIGH_PROBABILITY];

const RANGE_SAMPLING: UncertaintySampling = { method: "LATIN_HYPERCUBE", trials: 10000, seed: 1 };

const TIME_STEPS = 200;

const TAIL_PROBABILITIES: readonly number[] = [1e-6, 1e-4, 1e-3];

const TIME_PROBABILITIES: readonly number[] = [
  ...TAIL_PROBABILITIES,
  ...Array.from({ length: TIME_STEPS - 1 }, (_, index) => (index + 1) / TIME_STEPS),
  ...TAIL_PROBABILITIES.map((probability) => 1 - probability).reverse(),
];

const SMALLEST_DECIMAL = 0.001;

const SMALLEST_WHOLE = 1000;

function rangeOf(answer: UncertaintyState<UncertaintyLawSummary | UncertaintyExpressionSummary>): PosRange {
  if (answer.status !== "ready") return answer;
  const quantiles = "quantiles" in answer.value ? answer.value.quantiles : answer.value.sampled?.quantiles;
  const low = quantiles?.find(({ probability }) => probability === LOW_PROBABILITY);
  const high = quantiles?.find(({ probability }) => probability === HIGH_PROBABILITY);
  return low === undefined || high === undefined ? { status: "failed", error: "PRAXIS gave no percentiles." } : { status: "ready", low: low.value, high: high.value };
}

function percentileText(value: number): string {
  const size = Math.abs(value);
  if (size > 0 && size < SMALLEST_DECIMAL) return value.toExponential(2).toUpperCase();
  const rounded = size < SMALLEST_WHOLE ? Number(value.toPrecision(size < 1 ? 3 : 4)) : Math.round(value);
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 8 });
}

export { RANGE_PROBABILITIES, RANGE_SAMPLING, TIME_PROBABILITIES, percentileText, rangeOf, type PosRange, type PosRangeRequest };
