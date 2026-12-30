import type { PDFDocumentProxy, PageViewport } from "pdfjs-dist";
import { type PosDocumentBorder } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { numberChip } from "./posBorderRegions";
import { openPdfCopy, type PosPageFile, type PosPageSource } from "./posDocumentPages";

type PosPagePlace = [number, number];

const LINE_COLOR = [118, 57, 170];

const NUMBER_COLOR = [255, 255, 255];

const LINE_WIDTH = 0.0023;

const NUMBER_HEIGHT = 0.012;

const LEGIBLE_NUMBER = 16;

const FREE_TEXT = 3;

const INK = 15;

const FILE_ENDINGS = ["pdf", "png", "jpg", "jpeg"];

function colorText(color: readonly number[]): string {
  return `rgb(${color.join(", ")})`;
}

function pdfRectangle(viewport: PageViewport, first: PosPagePlace, second: PosPagePlace): number[] {
  const [firstX, firstY] = viewport.convertToPdfPoint(...first).map(Number);
  const [secondX, secondY] = viewport.convertToPdfPoint(...second).map(Number);
  return [Math.min(firstX, secondX), Math.min(firstY, secondY), Math.max(firstX, secondX), Math.max(firstY, secondY)];
}

function lineMark(viewport: PageViewport, places: readonly PosPagePlace[], thickness: number): object {
  const points = places.map((place) => viewport.convertToPdfPoint(...place).map(Number));
  const across = points.map(([x]) => x);
  const up = points.map(([, y]) => y);
  return {
    annotationType: INK,
    color: LINE_COLOR,
    opacity: 1,
    thickness,
    paths: { lines: [points.flatMap((point) => [NaN, NaN, NaN, NaN, ...point])], points: [points.flat()] },
    rect: [Math.min(...across) - thickness, Math.min(...up) - thickness, Math.max(...across) + thickness, Math.max(...up) + thickness],
  };
}

function borderMarks(viewport: PageViewport, border: PosDocumentBorder): object[] {
  const { width, height, userUnit } = viewport;
  const { x, y, width: regionWidth, height: regionHeight } = border.region;
  const [left, right, top, bottom] = [x * width, (x + regionWidth) * width, y * height, (y + regionHeight) * height];
  const chip = numberChip(border, height / width);
  const [chipLeft, chipRight, middle] = [(chip.x + chip.height / 2) * width, (chip.x + chip.width - chip.height / 2) * width, (chip.y + chip.height / 2) * width];
  const letter = NUMBER_HEIGHT * width;
  const digits = String(border.number);
  const textWidth = letter * 0.556 * digits.length;
  const center = (chip.x + chip.width / 2) * width;
  return [
    lineMark(viewport, [[left, top], [right, top], [right, bottom], [left, bottom], [left, top]], (LINE_WIDTH * width) / userUnit),
    lineMark(viewport, [[chipLeft, middle], [chipRight + 0.01, middle]], (chip.height * width) / userUnit),
    {
      annotationType: FREE_TEXT,
      color: NUMBER_COLOR,
      fontSize: letter / userUnit,
      value: digits,
      rect: pdfRectangle(viewport, [center - textWidth / 2, middle - 0.64 * letter], [center + textWidth / 2 + 1, middle + 0.71 * letter]),
    },
  ];
}

async function markedPdf(pdf: PDFDocumentProxy, borders: readonly PosDocumentBorder[]): Promise<Blob> {
  const copy = await openPdfCopy(pdf);
  try {
    const pages = [...new Set(borders.map(({ page }) => page))].filter((page) => page <= copy.numPages).sort((left, right) => left - right);
    for (const page of pages) {
      const viewport = (await copy.getPage(page)).getViewport({ scale: 1 });
      const marks = borders.filter((border) => border.page === page).flatMap((border) => borderMarks(viewport, border));
      marks.forEach((mark, place) => {
        copy.annotationStorage.setValue(`pdfjs_internal_editor_${page}_${place}`, { ...mark, pageIndex: page - 1, rotation: viewport.rotation, structTreeParentId: null });
      });
    }
    const file = await copy.extractPages([{ document: null, includePages: pages.map((page) => page - 1) }]);
    if (file === null) throw new Error("The marked pages could not be made.");
    return new Blob([new Uint8Array(file)], { type: "application/pdf" });
  } finally {
    await copy.loadingTask.destroy();
  }
}

function drawBorder(context: CanvasRenderingContext2D, border: PosDocumentBorder): void {
  const { width, height } = context.canvas;
  const { x, y, width: regionWidth, height: regionHeight } = border.region;
  const chip = numberChip(border, height / width);
  context.strokeStyle = colorText(LINE_COLOR);
  context.lineWidth = LINE_WIDTH * width;
  context.strokeRect(x * width, y * height, regionWidth * width, regionHeight * height);
  context.fillStyle = colorText(LINE_COLOR);
  context.beginPath();
  context.roundRect(chip.x * width, chip.y * width, chip.width * width, chip.height * width, (chip.height / 2) * width);
  context.fill();
  context.fillStyle = colorText(NUMBER_COLOR);
  context.font = `700 ${NUMBER_HEIGHT * width}px Helvetica, Arial, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(border.number), (chip.x + chip.width / 2) * width, (chip.y + chip.height / 2 + NUMBER_HEIGHT * 0.06) * width);
}

function markedImage(image: ImageBitmap, borders: readonly PosDocumentBorder[]): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const scale = Math.max(1, LEGIBLE_NUMBER / (NUMBER_HEIGHT * image.width));
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d");
  context?.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (context !== null) borders.forEach((border) => drawBorder(context, border));
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) reject(new Error("The marked pages could not be made."));
      else resolve(blob);
    }, "image/png");
  });
}

function nameWithoutEnding(name: string): string {
  const dot = name.lastIndexOf(".");
  return FILE_ENDINGS.includes(name.slice(dot + 1).toLowerCase()) ? name.slice(0, dot) : name;
}

async function downloadMarkedPages(file: PosPageFile, source: PosPageSource, borders: readonly PosDocumentBorder[]): Promise<void> {
  const blob = source.kind === "pdf" ? await markedPdf(source.pdf, borders) : await markedImage(source.image, borders);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${nameWithoutEnding(file.name)} - marked pages.${source.kind === "pdf" ? "pdf" : "png"}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export { downloadMarkedPages, nameWithoutEnding };
