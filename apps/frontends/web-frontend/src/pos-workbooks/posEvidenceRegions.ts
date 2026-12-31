import { type PosEvidenceRegion, type PosDocumentEvidence } from "interfaces-mef-types/pos/plant-operating-state-analysis";

interface PosPagePoint {
  x: number;
  y: number;
}

interface PosEvidenceHandle {
  id: string;
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

const EVIDENCE_HANDLES: readonly PosEvidenceHandle[] = [
  { id: "top", x: 0, y: -1 },
  { id: "top-right", x: 1, y: -1 },
  { id: "left", x: -1, y: 0 },
  { id: "right", x: 1, y: 0 },
  { id: "bottom-left", x: -1, y: 1 },
  { id: "bottom", x: 0, y: 1 },
  { id: "bottom-right", x: 1, y: 1 },
];

const SMALLEST_SIDE = 0.005;

const STEPS_PER_SIDE = 10_000;

const CHIP_HEIGHT = 0.021;

const CHIP_OVERLAP = 0.0035;

const CHIP_DIGIT_WIDTH = 0.0067;

function onPage(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function rounded(value: number): number {
  return Math.round(value * STEPS_PER_SIDE) / STEPS_PER_SIDE;
}

function regionBetween(first: PosPagePoint, second: PosPagePoint): PosEvidenceRegion {
  const x = onPage(Math.min(first.x, second.x));
  const y = onPage(Math.min(first.y, second.y));
  return { x, y, width: onPage(Math.max(first.x, second.x)) - x, height: onPage(Math.max(first.y, second.y)) - y };
}

function movedRegion(region: PosEvidenceRegion, shift: PosPagePoint): PosEvidenceRegion {
  return {
    ...region,
    x: Math.min(Math.max(0, region.x + shift.x), 1 - region.width),
    y: Math.min(Math.max(0, region.y + shift.y), 1 - region.height),
  };
}

function resizedRegion(region: PosEvidenceRegion, handle: PosEvidenceHandle, shift: PosPagePoint): PosEvidenceRegion {
  return regionBetween(
    { x: region.x + (handle.x < 0 ? shift.x : 0), y: region.y + (handle.y < 0 ? shift.y : 0) },
    { x: region.x + region.width + (handle.x > 0 ? shift.x : 0), y: region.y + region.height + (handle.y > 0 ? shift.y : 0) },
  );
}

function isLargeEnough({ width, height }: PosEvidenceRegion): boolean {
  return width >= SMALLEST_SIDE && height >= SMALLEST_SIDE;
}

function savedRegion(region: PosEvidenceRegion): PosEvidenceRegion {
  const width = Math.max(SMALLEST_SIDE, rounded(region.width));
  const height = Math.max(SMALLEST_SIDE, rounded(region.height));
  return { x: rounded(Math.min(region.x, 1 - width)), y: rounded(Math.min(region.y, 1 - height)), width, height };
}

function isInside(region: PosEvidenceRegion, point: PosPagePoint, slack: PosPagePoint): boolean {
  return point.x >= region.x - slack.x
    && point.x <= region.x + region.width + slack.x
    && point.y >= region.y - slack.y
    && point.y <= region.y + region.height + slack.y;
}

function evidenceAt(evidences: readonly PosDocumentEvidence[], point: PosPagePoint, slack: PosPagePoint): PosDocumentEvidence | undefined {
  return evidences
    .filter(({ region }) => isInside(region, point, slack))
    .sort((left, right) => left.region.width * left.region.height - right.region.width * right.region.height)
    .at(0);
}

function numberChip({ number, region }: PosDocumentEvidence, pageShape: number, scale = 1): PosEvidenceRegion {
  const height = CHIP_HEIGHT * scale;
  const width = height + CHIP_DIGIT_WIDTH * scale * (String(number).length - 1);
  const overlap = CHIP_OVERLAP * scale;
  return {
    x: Math.max(0, region.x + overlap - width),
    y: Math.max(0, region.y * pageShape + overlap - height),
    width,
    height,
  };
}

export {
  EVIDENCE_HANDLES,
  CHIP_HEIGHT,
  evidenceAt,
  isInside,
  isLargeEnough,
  movedRegion,
  numberChip,
  regionBetween,
  resizedRegion,
  savedRegion,
  type PosEvidenceHandle,
  type PosPagePoint,
};
