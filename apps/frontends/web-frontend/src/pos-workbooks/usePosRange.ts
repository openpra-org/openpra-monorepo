import { useMemo } from "react";
import { type UncertainValue } from "interfaces-mef-types/core/uncertainty";
import { useExpressionSummaries, useLawSummaries, type ExpressionQuery, type LawQuery } from "../newly-developed-methods/shared/useUncertainty";
import { RANGE_PROBABILITIES, RANGE_SAMPLING, TIME_PROBABILITIES, rangeOf, type PosRange, type PosRangeRequest } from "./posRange";

function lawQueries(value: UncertainValue | undefined, probabilities: readonly number[]): LawQuery[] {
  return value === undefined ? [] : [{ value, probabilities, curveProbabilities: [] }];
}

function sumQueries(request: PosRangeRequest | undefined): ExpressionQuery[] {
  if (request?.kind !== "SUM") return [];
  const { expression, unit, parameters } = request;
  return [{ expression, unit, probabilities: RANGE_PROBABILITIES, sampling: RANGE_SAMPLING, parameters }];
}

function usePosRange(request: PosRangeRequest | undefined): PosRange | undefined {
  const timeQueries = useMemo(() => lawQueries(request?.kind === "DECAY_HEAT" ? request.time : undefined, TIME_PROBABILITIES), [request]);
  const time = useLawSummaries(timeQueries).at(0);
  const value = useMemo((): UncertainValue | undefined => {
    if (request?.kind === "LAW") return request.value;
    return request?.kind === "DECAY_HEAT" && time?.status === "ready" ? request.heatAfter(time.value.quantiles) : undefined;
  }, [request, time]);
  const law = useLawSummaries(useMemo(() => lawQueries(value, RANGE_PROBABILITIES), [value])).at(0);
  const sum = useExpressionSummaries(useMemo(() => sumQueries(request), [request])).at(0);
  if (request === undefined) return undefined;
  const answer = time?.status === "failed" ? time : law ?? sum;
  return answer === undefined ? { status: "pending" } : rangeOf(answer);
}

export { usePosRange };
