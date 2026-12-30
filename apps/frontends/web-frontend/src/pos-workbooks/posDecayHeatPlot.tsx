import { type JSX } from "react";
import { usableCurve, type DecayHeatMark, type DecayHeatPoint } from "./posDecayHeat";

const WIDTH = 560;
const HEIGHT = 300;
const LEFT = 52;
const RIGHT = 14;
const TOP = 12;
const BOTTOM = 40;
const HOURS_ROOM = 1.4;
const FRACTION_ROOM = 1.5;
const TICK_STEPS = [1, 2, 5];
const SIGNIFICANT_DIGITS = 6;

interface AxisRange {
  low: number;
  high: number;
}

function axisRange(values: number[], room: number): AxisRange {
  return { low: Math.min(...values), high: Math.max(...values) * room };
}

function axisShare({ low, high }: AxisRange, value: number): number {
  return Math.log(value / low) / Math.log(high / low);
}

function axisTicks({ low, high }: AxisRange): number[] {
  const first = Math.floor(Math.log10(low));
  const decades = Array.from({ length: Math.ceil(Math.log10(high)) - first + 1 }, (_, index) => first + index);
  const within = (steps: number[]): number[] =>
    decades.flatMap((decade) => steps.map((step) => Number((step * Math.pow(10, decade)).toPrecision(SIGNIFICANT_DIGITS)))).filter((tick) => tick >= low && tick <= high);
  const whole = within([1]);
  return whole.length > 1 ? whole : within(TICK_STEPS);
}

function percent(fraction: number): string {
  return `${Number((fraction * 100).toPrecision(SIGNIFICANT_DIGITS))}%`;
}

function PosDecayHeatPlot({ points, marks }: { points: DecayHeatPoint[]; marks: DecayHeatMark[] }): JSX.Element {
  const curve = usableCurve(points);
  const hours = axisRange([...curve, ...marks].map((point) => point.hours), HOURS_ROOM);
  const fractions = axisRange([...curve, ...marks].map((point) => point.fractionOfPower), FRACTION_ROOM);
  const right = WIDTH - RIGHT;
  const bottom = HEIGHT - BOTTOM;
  const middle = (TOP + bottom) / 2;
  const x = (value: number): number => LEFT + axisShare(hours, value) * (right - LEFT);
  const y = (value: number): number => bottom - axisShare(fractions, value) * (bottom - TOP);

  return (
    <svg className="pos-decayplot" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Decay heat curve">
      {axisTicks(hours).map((tick) => (
        <g key={tick}>
          <line className="pos-decayplot__grid" x1={x(tick)} y1={TOP} x2={x(tick)} y2={bottom} />
          <text x={x(tick)} y={bottom + 16} textAnchor="middle">{tick}</text>
        </g>
      ))}
      {axisTicks(fractions).map((tick) => (
        <g key={tick}>
          <line className="pos-decayplot__grid" x1={LEFT} y1={y(tick)} x2={right} y2={y(tick)} />
          <text x={LEFT - 6} y={y(tick) + 3} textAnchor="end">{percent(tick)}</text>
        </g>
      ))}
      <polyline className="pos-decayplot__axis" points={`${LEFT},${TOP} ${LEFT},${bottom} ${right},${bottom}`} />
      <text x={(LEFT + right) / 2} y={HEIGHT - 6} textAnchor="middle">HOURS AFTER SHUTDOWN</text>
      <text x={13} y={middle} textAnchor="middle" transform={`rotate(-90 13 ${middle})`}>FRACTION OF FULL POWER</text>
      <polyline className="pos-decayplot__curve" points={curve.map((point) => `${x(point.hours)},${y(point.fractionOfPower)}`).join(" ")} />
      {curve.map((point, index) => <circle key={index} className="pos-decayplot__point" cx={x(point.hours)} cy={y(point.fractionOfPower)} r="3.5" />)}
      {marks.map((mark, index) => (
        <circle key={index} className="pos-decayplot__state" cx={x(mark.hours)} cy={y(mark.fractionOfPower)} r="4.5">
          <title>{`${mark.name}: ${mark.hours} h, ${percent(mark.fractionOfPower)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

export { PosDecayHeatPlot };
