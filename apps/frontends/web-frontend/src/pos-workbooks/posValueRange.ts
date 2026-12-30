interface PosValueRange {
  min: number;
  max: number;
}

const RANGE_WORD = "to";

function valueRangeText(range: PosValueRange | undefined): string {
  if (range === undefined) return "";
  return range.min === range.max ? String(range.min) : `${range.min} ${RANGE_WORD} ${range.max}`;
}

function rangeParts(text: string): string[] {
  const plain = text.toLowerCase().split("−").join("-").split("–").join(RANGE_WORD).trim();
  if (plain.includes(RANGE_WORD)) return plain.split(RANGE_WORD);
  const hyphen = plain.indexOf("-", 1);
  return hyphen < 0 ? [plain] : [plain.slice(0, hyphen), plain.slice(hyphen + 1)];
}

function readValueRange(text: string): PosValueRange | undefined {
  const parts = rangeParts(text).map((part) => part.split(",").join("").trim());
  const values = parts.map(Number);
  if (parts.length > 2 || parts.some((part) => part.length === 0) || values.some((value) => !Number.isFinite(value))) return undefined;
  return { min: Math.min(...values), max: Math.max(...values) };
}

function typedValueRange(text: string, current: string): string {
  if (text.trim().length === 0) return "";
  const range = readValueRange(text);
  return range === undefined ? current : valueRangeText(range);
}

export { readValueRange, typedValueRange, valueRangeText, type PosValueRange };
