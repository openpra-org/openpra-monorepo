import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { type PosEvidenceRegion } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { fetchBytes } from "../api/client";
import { getToken } from "../auth/authStorage";
import { regionBetween } from "./posEvidenceRegions";

interface PosPageFile {
  id: string;
  name: string;
  kind: "pdf" | "image";
  url: string;
}

type PosPageSource =
  | { kind: "pdf"; pdf: PDFDocumentProxy; pageCount: number }
  | { kind: "image"; image: ImageBitmap; pageCount: number };

interface PosPageSize {
  width: number;
  height: number;
}

interface PosPageDrawing {
  canvas: Promise<HTMLCanvasElement>;
  cancel: () => void;
}

interface PosPageLine {
  text: string;
  region: PosEvidenceRegion;
}

interface PosSearchHit extends PosPageLine {
  page: number;
}

interface PosSearchProgress {
  page: number;
  hits: readonly PosSearchHit[];
  hasText: boolean;
}

interface PosTextPart {
  text: string;
  isFound: boolean;
}

const LONGEST_CANVAS_SIDE = 8192;

const LARGEST_CANVAS_AREA = 2 ** 25;

const WORD_GAP = 0.2;

const LETTER_TOP = 0.95;

const LETTER_BOTTOM = -0.25;

const PROGRESS_INTERVAL_MS = 100;

async function pdfLibrary(): Promise<typeof import("pdfjs-dist")> {
  const [pdfjs, { pdfWorkerUrl }] = await Promise.all([import("pdfjs-dist"), import("./posPdfAssets.mjs")]);
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  return pdfjs;
}

async function opened(opening: PDFDocumentLoadingTask): Promise<PDFDocumentProxy> {
  try {
    return await opening.promise;
  } catch (error) {
    await opening.destroy();
    const needsPassword = error instanceof Error && error.name === "PasswordException";
    throw new Error(needsPassword ? "This PDF needs a password. Upload a copy without a password." : "This PDF could not be opened.");
  }
}

async function openPdf(url: string): Promise<PDFDocumentProxy> {
  const [pdfjs, { pdfWasmUrls }] = await Promise.all([pdfLibrary(), import("./posPdfAssets.mjs")]);
  class BundledBinaryData {
    async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
      const response = await fetch(pdfWasmUrls[filename]);
      if (!response.ok) throw new Error(`${filename} could not be loaded.`);
      return new Uint8Array(await response.arrayBuffer());
    }
  }
  const token = getToken();
  return opened(pdfjs.getDocument({
    url: new URL(url, window.location.href).toString(),
    httpHeaders: token === null ? {} : { Authorization: `Bearer ${token}` },
    disableAutoFetch: true,
    disableStream: true,
    rangeChunkSize: 262144,
    useWorkerFetch: false,
    BinaryDataFactory: BundledBinaryData,
  }));
}

async function openPdfCopy(pdf: PDFDocumentProxy): Promise<PDFDocumentProxy> {
  const [pdfjs, data] = await Promise.all([pdfLibrary(), pdf.getData()]);
  return opened(pdfjs.getDocument({ data }));
}

async function openPages({ kind, url }: Pick<PosPageFile, "kind" | "url">): Promise<PosPageSource> {
  if (kind === "pdf") {
    const pdf = await openPdf(url);
    return { kind, pdf, pageCount: pdf.numPages };
  }
  const file = new Blob([await fetchBytes(url)]);
  const image = await createImageBitmap(file).catch(() => { throw new Error("This image could not be opened."); });
  return { kind, image, pageCount: 1 };
}

function closePages(source: PosPageSource): void {
  if (source.kind === "pdf") void source.pdf.loadingTask.destroy();
  else source.image.close();
}

async function pageSize(source: PosPageSource, page: number): Promise<PosPageSize> {
  if (source.kind === "image") return { width: source.image.width, height: source.image.height };
  const { width, height } = (await source.pdf.getPage(page)).getViewport({ scale: 1 });
  return { width, height };
}

function drawingScale({ width, height }: PosPageSize, shownWidth: number): number {
  return Math.min(
    (shownWidth * window.devicePixelRatio) / width,
    LONGEST_CANVAS_SIDE / width,
    LONGEST_CANVAS_SIDE / height,
    Math.sqrt(LARGEST_CANVAS_AREA / (width * height)),
  );
}

function drawPage(source: PosPageSource, page: number, shownWidth: number): PosPageDrawing {
  let task: RenderTask | undefined;
  let isCancelled = false;

  async function draw(): Promise<HTMLCanvasElement> {
    const size = await pageSize(source, page);
    const scale = drawingScale(size, shownWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(size.width * scale));
    canvas.height = Math.max(1, Math.round(size.height * scale));
    if (source.kind === "image") {
      canvas.getContext("2d")?.drawImage(source.image, 0, 0, canvas.width, canvas.height);
      return canvas;
    }
    const pdfPage = await source.pdf.getPage(page);
    if (isCancelled) throw new Error("The drawing was cancelled.");
    task = pdfPage.render({ canvas, viewport: pdfPage.getViewport({ scale }), background: "#ffffff", intent: "print" });
    await task.promise;
    pdfPage.cleanup();
    return canvas;
  }

  return {
    canvas: draw(),
    cancel: () => {
      isCancelled = true;
      task?.cancel();
    },
  };
}

function plainText(text: string): string {
  const spaced = [...text].map((character) => (character.trim().length === 0 ? " " : character)).join("");
  return spaced.toLowerCase().split(" ").filter((part) => part.length > 0).join(" ");
}

function searchWords(text: string): string[] {
  return [...new Set(plainText(text).split(" ").filter((word) => word.length > 0))];
}

async function pageLines(pdf: PDFDocumentProxy, pageNumber: number): Promise<PosPageLine[]> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const lines: PosPageLine[] = [];
  let text = "";
  let corners: number[][] = [];
  let end: number | undefined;

  function finishLine(): void {
    if (text.trim().length > 0) {
      const across = corners.map(([x]) => x / viewport.width);
      const down = corners.map(([, y]) => y / viewport.height);
      const region = regionBetween({ x: Math.min(...across), y: Math.min(...down) }, { x: Math.max(...across), y: Math.max(...down) });
      lines.push({ text: text.trim(), region });
    }
    text = "";
    corners = [];
    end = undefined;
  }

  for (const item of items) {
    if (!("str" in item)) continue;
    const [alongX, alongY, upX, upY, x, y] = item.transform.map(Number);
    if (item.str.trim().length > 0) {
      const length = item.width / Math.max(Math.hypot(alongX, alongY), Number.EPSILON);
      corners.push(...[LETTER_TOP, LETTER_BOTTOM].flatMap((level) => [0, length].map((along) => (
        viewport.convertToViewportPoint(x + along * alongX + level * upX, y + along * alongY + level * upY).map(Number)
      ))));
    }
    if (end !== undefined && item.str.length > 0 && x - end > Math.max(1, item.height * WORD_GAP) && !text.endsWith(" ")) text += " ";
    text += item.str;
    end = x + item.width;
    if (item.hasEOL) finishLine();
  }
  finishLine();
  return lines;
}

function pageHit(page: number, lines: readonly PosPageLine[], words: readonly string[]): PosSearchHit | undefined {
  const text = plainText(lines.map((line) => line.text).join(" "));
  if (!words.every((word) => text.includes(word))) return undefined;
  const counts = lines.map((line) => words.filter((word) => plainText(line.text).includes(word)).length);
  const best = lines[counts.indexOf(Math.max(...counts))];
  return { page, ...best };
}

async function searchPages(
  source: PosPageSource,
  text: string,
  onPage: (progress: PosSearchProgress) => void,
  isStopped: () => boolean,
): Promise<void> {
  const words = searchWords(text);
  if (source.kind !== "pdf" || words.length === 0) return;
  let hits: readonly PosSearchHit[] = [];
  let hasText = false;
  let reportedAt = 0;
  for (let page = 1; page <= source.pageCount; page += 1) {
    const lines = await pageLines(source.pdf, page).catch(() => []);
    if (isStopped()) return;
    const hit = pageHit(page, lines, words);
    if (hit !== undefined) hits = [...hits, hit];
    hasText = hasText || lines.length > 0;
    if (page < source.pageCount && performance.now() - reportedAt < PROGRESS_INTERVAL_MS) continue;
    reportedAt = performance.now();
    onPage({ page, hits, hasText });
  }
}

function foundParts(line: string, text: string): PosTextPart[] {
  const words = searchWords(text);
  const lowerLine = line.toLowerCase();
  if (lowerLine.length !== line.length) return [{ text: line, isFound: false }];
  const parts: PosTextPart[] = [];
  let place = 0;
  while (place < line.length) {
    const next = words
      .map((word) => ({ start: lowerLine.indexOf(word, place), length: word.length }))
      .filter(({ start }) => start >= 0)
      .sort((left, right) => left.start - right.start || right.length - left.length)
      .at(0);
    if (next === undefined) break;
    if (next.start > place) parts.push({ text: line.slice(place, next.start), isFound: false });
    place = next.start + next.length;
    parts.push({ text: line.slice(next.start, place), isFound: true });
  }
  if (place < line.length) parts.push({ text: line.slice(place), isFound: false });
  return parts;
}

export {
  closePages,
  drawPage,
  foundParts,
  openPages,
  openPdfCopy,
  pageHit,
  pageSize,
  searchPages,
  searchWords,
  type PosPageFile,
  type PosPageLine,
  type PosPageSource,
  type PosSearchHit,
  type PosSearchProgress,
};
