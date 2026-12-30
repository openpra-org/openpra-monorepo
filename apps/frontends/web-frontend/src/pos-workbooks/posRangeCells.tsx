import { type JSX } from "react";
import { percentileText, type PosRangeRequest } from "./posRange";
import { usePosRange } from "./usePosRange";

function PercentileCell({ value }: { value: number }): JSX.Element {
  return <td className={`pos-states__value${value < 0 ? " pos-ranges__over" : ""}`}><span>{percentileText(value)}</span></td>;
}

function PosRangeCells({ request, none }: { request: PosRangeRequest | undefined; none: string }): JSX.Element {
  const range = usePosRange(request);
  if (range?.status === "ready") return <><PercentileCell value={range.low} /><PercentileCell value={range.high} /></>;
  if (range?.status === "failed") return <td className="pos-states__value pos-ranges__failed" colSpan={2} title={range.error}><span>PRAXIS failed</span></td>;
  const text = range === undefined ? none : "";
  return <><td className="pos-states__value"><span>{text}</span></td><td className="pos-states__value"><span>{text}</span></td></>;
}

export { PosRangeCells };
