import { RC_RECEPTOR_LIMIT } from "interfaces-mef-types/zod/rc/site-receptors";
import { rcNumber } from "./source-term-parser";

const METRES_IN_KILOMETRE = 1000;

function wordsOf(line: string): string[] {
  const words: string[] = [];
  let word = "";
  for (const character of line) {
    if (character === " " || character === "\t") {
      if (word.length > 0) words.push(word);
      word = "";
    } else word += character;
  }
  if (word.length > 0) words.push(word);
  return words;
}

const linesOf = (raw: string): string[][] => raw.split("\r\n").join("\n").split("\r").join("\n").split("\n").map(wordsOf);
const named = (word: string | undefined, name: string): boolean => word !== undefined && word.toUpperCase() === name;
const startsNumber = (word: string): boolean => "0123456789.+-".includes(word.charAt(0));

function secPopDistances(lines: string[][]): number[] | undefined {
  const head = lines.findIndex((line) => named(line[0], "SPATIAL") && named(line[1], "DISTANCES"));
  if (head < 0) return undefined;
  if (!named(lines[head][2], "KILOMETERS")) throw new Error("The SecPop site file must give its spatial distances in kilometers");
  const intervals = lines.find((line) => line.length === 3 && named(line[1], "SPATIAL") && named(line[2], "INTERVALS"));
  const expected = intervals === undefined ? 0 : rcNumber(intervals[0], "the number of SecPop spatial intervals");
  if (!Number.isInteger(expected) || expected < 1) throw new Error("The SecPop site file must give its number of spatial intervals");
  const kilometres: number[] = [];
  for (const line of lines.slice(head + 1)) {
    if (kilometres.length >= expected || line.some((word) => !startsNumber(word))) break;
    for (const word of line) kilometres.push(rcNumber(word, "the SecPop spatial distances"));
  }
  if (kilometres.length !== expected) throw new Error(`The SecPop site file must give all of its ${expected} spatial distances`);
  return kilometres.map((distance) => Number((distance * METRES_IN_KILOMETRE).toPrecision(12)));
}

function polarGridDistances(lines: string[][]): number[] | undefined {
  const records = lines.map((line) => (named(line[0], "RE") ? line.slice(1) : line));
  const grids = records.filter((record) => record.length === 3 && named(record[0], "GRIDPOLR") && named(record[2], "STA")).map((record) => record[1]);
  if (grids.length === 0) return undefined;
  if (grids.length > 1) throw new Error("Import a site file with one AERMAP polar grid");
  const rows = records.map((record) => (named(record[0], "GRIDPOLR") ? record.slice(1) : record)).filter((record) => record[0] === grids[0] && named(record[1], "DIST"));
  if (rows.length !== 1) throw new Error("The polar grid needs one DIST record");
  return rows[0].slice(2).map((word) => rcNumber(word, "the polar grid distances"));
}

export function parseRcReceptorDistances(raw: string): number[] {
  const lines = linesOf(raw);
  const distances = secPopDistances(lines) ?? polarGridDistances(lines);
  if (distances === undefined) throw new Error("Import a SecPop site file or one AERMAP polar grid");
  if (distances.length === 0) throw new Error("The site file gives no receptor distance");
  if (distances.length > RC_RECEPTOR_LIMIT) throw new Error(`A site file gives at most ${RC_RECEPTOR_LIMIT} receptor distances`);
  if (distances.some((distance) => !(distance > 0))) throw new Error("The receptor distances in the site file must be greater than 0");
  return distances;
}
