import { useEffect, useLayoutEffect, useRef, useState, type JSX, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { type PosBorderRegion, type PosDocumentBorder } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import {
  BORDER_HANDLES,
  CHIP_HEIGHT,
  borderAt,
  isInside,
  isLargeEnough,
  movedRegion,
  numberChip,
  regionBetween,
  resizedRegion,
  savedRegion,
  type PosBorderHandle,
  type PosPagePoint,
} from "./posBorderRegions";
import { drawPage, pageSize, type PosPageSource } from "./posDocumentPages";

interface PosPageTarget {
  region?: PosBorderRegion;
  isFoundText?: boolean;
}

interface PosPageShape {
  page: number;
  ratio: number;
}

type PosBorderAction =
  | { kind: "draw" }
  | { kind: "move"; border: PosDocumentBorder; byNumber: boolean }
  | { kind: "resize"; border: PosDocumentBorder; handle: PosBorderHandle };

interface PosBorderDrag {
  pointerId: number;
  action: PosBorderAction;
  start: PosPagePoint;
  pressed: PosPagePoint;
  last: PosPagePoint;
  isMoved: boolean;
}

interface PosBorderPreview {
  action: PosBorderAction;
  region: PosBorderRegion;
}

interface PosDocumentPageProps {
  view: RefObject<HTMLDivElement>;
  source: PosPageSource;
  page: number;
  zoom: number;
  target: PosPageTarget;
  borders: readonly PosDocumentBorder[];
  selectedId: string | undefined;
  editable: boolean;
  onPress: () => void;
  onSelect: (uuid: string | undefined) => void;
  onDraw: (region: PosBorderRegion) => void;
  onChange: (uuid: string, region: PosBorderRegion) => void;
  onRemove: (uuid: string) => void;
}

interface BorderBoxProps {
  border: PosDocumentBorder;
  width: number;
  height: number;
  isSelected: boolean;
  editable: boolean;
  onNumberPress: (event: PointerEvent<HTMLElement>, border: PosDocumentBorder) => void;
  onHandlePress: (event: PointerEvent<HTMLElement>, border: PosDocumentBorder, handle: PosBorderHandle) => void;
}

const LETTER_PAGE_RATIO = 11 / 8.5;

const DRAG_LIMIT = 4;

const SMALLEST_CHIP = 16;

const NUMBER_SHARE = 0.57;

const VIEW_MARGIN = 24;

const HANDLE_ROOM = 30;

const FASTEST_SCROLL = 24;

function usePageShape(source: PosPageSource, page: number): PosPageShape | undefined {
  const [shape, setShape] = useState<PosPageShape>();
  useEffect(() => {
    let isCurrent = true;
    pageSize(source, page).then(
      ({ width, height }) => { if (isCurrent) setShape({ page, ratio: height / width }); },
      () => { if (isCurrent) setShape({ page, ratio: LETTER_PAGE_RATIO }); },
    );
    return () => { isCurrent = false; };
  }, [source, page]);
  return shape;
}

function useInnerWidth(element: RefObject<HTMLElement>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const measured = element.current;
    if (measured === null) return undefined;
    const observer = new ResizeObserver(() => setWidth(measured.clientWidth));
    setWidth(measured.clientWidth);
    observer.observe(measured);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

function changedRegion(action: PosBorderAction, start: PosPagePoint, end: PosPagePoint): PosBorderRegion {
  const shift = { x: end.x - start.x, y: end.y - start.y };
  switch (action.kind) {
    case "draw":
      return regionBetween(start, end);
    case "move":
      return movedRegion(action.border.region, shift);
    case "resize":
      return resizedRegion(action.border.region, action.handle, shift);
  }
}

function placeInView(from: number, length: number, scrolled: number, room: number): number {
  const isVisible = from >= scrolled + VIEW_MARGIN && from + length <= scrolled + room - VIEW_MARGIN;
  if (isVisible) return scrolled;
  return length > room - 2 * VIEW_MARGIN ? from - VIEW_MARGIN : from + length / 2 - room / 2;
}

function scrollStep(place: number, from: number, to: number): number {
  const beyond = place < from ? place - from : Math.max(0, place - to);
  return Math.max(-FASTEST_SCROLL, Math.min(FASTEST_SCROLL, beyond / 2));
}

function PageImage({ source, page, width }: { source: PosPageSource; page: number; width: number }): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<string | undefined>("Loading the page");

  useEffect(() => {
    let isCurrent = true;
    const drawing = drawPage(source, page, width);
    drawing.canvas.then(
      (canvas) => {
        if (!isCurrent) return;
        host.current?.replaceChildren(canvas);
        setNote(undefined);
      },
      () => { if (isCurrent) setNote("This page could not be drawn."); },
    );
    return () => {
      isCurrent = false;
      drawing.cancel();
    };
  }, [source, page, width]);

  return (
    <>
      <div ref={host} className="pos-docsheet__image" role="img" aria-label={`Page ${page}`} />
      {note !== undefined && <p className="posmuted pos-docsheet__note">{note}</p>}
    </>
  );
}

function BorderBox({ border, width, height, isSelected, editable, onNumberPress, onHandlePress }: BorderBoxProps): JSX.Element {
  const { number, region } = border;
  const chip = numberChip(border, height / width, Math.max(1, SMALLEST_CHIP / (CHIP_HEIGHT * width)));
  const box = { left: region.x * width, top: region.y * height, width: region.width * width, height: region.height * height };
  const handles = BORDER_HANDLES.filter((handle) => (handle.x !== 0 || box.width >= HANDLE_ROOM) && (handle.y !== 0 || box.height >= HANDLE_ROOM));
  return (
    <>
      <div className={`pos-docborder${isSelected ? " pos-docborder--on" : ""}`} style={box} />
      {isSelected && editable && handles.map((handle) => (
        <span
          key={handle.id}
          className={`pos-dochandle pos-dochandle--${handle.id}`}
          style={{ left: box.left + (box.width * (handle.x + 1)) / 2, top: box.top + (box.height * (handle.y + 1)) / 2 }}
          onPointerDown={(event) => onHandlePress(event, border, handle)}
        />
      ))}
      <span
        className="pos-docnumber pos-docnumber--page"
        style={{ left: chip.x * width, top: chip.y * width, width: chip.width * width, height: chip.height * width, fontSize: chip.height * width * NUMBER_SHARE }}
        onPointerDown={(event) => onNumberPress(event, border)}
      >
        {number}
      </span>
    </>
  );
}

function PosDocumentPage({ view, source, page, zoom, target, borders, selectedId, editable, onPress, onSelect, onDraw, onChange, onRemove }: PosDocumentPageProps): JSX.Element {
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<PosBorderDrag>();
  const center = useRef<PosPagePoint>({ x: 0.5, y: 0 });
  const shownPage = useRef<number>();
  const [preview, setPreview] = useState<PosBorderPreview>();
  const shape = usePageShape(source, page);
  const room = useInnerWidth(view);
  const width = Math.round((room * zoom) / 100);
  const height = Math.round(width * (shape?.ratio ?? LETTER_PAGE_RATIO));
  const isKnown = shape?.page === page && width > 0;
  const isDragging = preview !== undefined;
  const isMoving = isDragging && preview.action.kind !== "draw";
  const selected = borders.find(({ uuid }) => uuid === selectedId);

  useLayoutEffect(() => {
    const area = view.current;
    if (area === null) return;
    area.scrollLeft = center.current.x * width - area.clientWidth / 2;
    area.scrollTop = center.current.y * height - area.clientHeight / 2;
  }, [view, width, height]);

  useLayoutEffect(() => {
    const area = view.current;
    if (area === null || !isKnown) return;
    if (shownPage.current !== page) area.scrollTop = 0;
    shownPage.current = page;
    if (target.region === undefined) return;
    const { x, y, width: regionWidth, height: regionHeight } = target.region;
    area.scrollLeft = placeInView(x * width, regionWidth * width, area.scrollLeft, area.clientWidth);
    area.scrollTop = placeInView(y * height, regionHeight * height, area.scrollTop, area.clientHeight);
  }, [view, page, target, isKnown]);

  useEffect(() => {
    if (!isDragging) return undefined;
    let frame = window.requestAnimationFrame(scrollToPointer);
    function scrollToPointer(): void {
      const area = view.current;
      const last = drag.current?.last;
      if (area !== null && last !== undefined) {
        const { left, right, top, bottom } = area.getBoundingClientRect();
        area.scrollBy(scrollStep(last.x, left, right), scrollStep(last.y, top, bottom));
      }
      frame = window.requestAnimationFrame(scrollToPointer);
    }
    function onKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      endDrag();
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [view, isDragging]);

  function pagePoint({ x, y }: PosPagePoint): PosPagePoint {
    const box = sheet.current?.getBoundingClientRect() ?? new DOMRect(0, 0, width, height);
    return { x: (x - box.left) / box.width, y: (y - box.top) / box.height };
  }

  function endDrag(): void {
    drag.current = undefined;
    setPreview(undefined);
  }

  function showDrag(): void {
    if (drag.current === undefined || !drag.current.isMoved || !editable) return;
    const { action, start, last } = drag.current;
    setPreview({ action, region: changedRegion(action, start, pagePoint(last)) });
  }

  function press(event: PointerEvent<HTMLElement>, action: PosBorderAction): void {
    if (event.button !== 0 || !event.isPrimary || !isKnown) return;
    event.stopPropagation();
    sheet.current?.setPointerCapture(event.pointerId);
    const pressed = { x: event.clientX, y: event.clientY };
    drag.current = { pointerId: event.pointerId, action, start: pagePoint(pressed), pressed, last: pressed, isMoved: false };
    onPress();
  }

  function pressPage(event: PointerEvent<HTMLElement>): void {
    const isOnSelected = selected !== undefined && isInside(selected.region, pagePoint({ x: event.clientX, y: event.clientY }), slack());
    press(event, isOnSelected ? { kind: "move", border: selected, byNumber: false } : { kind: "draw" });
  }

  function slack(): PosPagePoint {
    return { x: DRAG_LIMIT / width, y: DRAG_LIMIT / height };
  }

  function onPointerMove(event: PointerEvent<HTMLElement>): void {
    if (drag.current?.pointerId !== event.pointerId) return;
    const last = { x: event.clientX, y: event.clientY };
    const { pressed, isMoved } = drag.current;
    drag.current = { ...drag.current, last, isMoved: isMoved || Math.hypot(last.x - pressed.x, last.y - pressed.y) >= DRAG_LIMIT };
    showDrag();
  }

  function onPointerUp(event: PointerEvent<HTMLElement>): void {
    if (drag.current?.pointerId !== event.pointerId) return;
    const { action, start, isMoved } = drag.current;
    endDrag();
    if (!isMoved) {
      if (action.kind === "draw" || (action.kind === "move" && !action.byNumber)) onSelect(borderAt(borders, start, slack())?.uuid);
      return;
    }
    if (!editable) return;
    const region = changedRegion(action, start, pagePoint({ x: event.clientX, y: event.clientY }));
    if (action.kind !== "draw") onChange(action.border.uuid, savedRegion(region));
    else if (isLargeEnough(region)) onDraw(savedRegion(region));
  }

  function onScroll(): void {
    const area = view.current;
    if (area !== null && width > 0) center.current = { x: (area.scrollLeft + area.clientWidth / 2) / Math.max(width, area.clientWidth), y: (area.scrollTop + area.clientHeight / 2) / Math.max(height, area.clientHeight) };
    showDrag();
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (editable && selected !== undefined && (event.key === "Delete" || event.key === "Backspace")) onRemove(selected.uuid);
  }

  const previewed = preview === undefined || preview.action.kind === "draw" ? undefined : { ...preview.action.border, region: preview.region };
  const shown = borders.map((border) => (border.uuid === previewed?.uuid ? previewed : border));

  return (
    <div ref={view} className="pos-docview" tabIndex={0} role="group" aria-label="Page view" onScroll={onScroll} onKeyDown={onKeyDown}>
      <div
        ref={sheet}
        className={`pos-docsheet${editable ? " pos-docsheet--editable" : ""}${isMoving ? " pos-docsheet--moving" : ""}`}
        style={{ width, height }}
        onPointerDown={pressPage}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={endDrag}
      >
        {width > 0 && <PageImage key={page} source={source} page={page} width={width} />}
        {isKnown && target.isFoundText === true && target.region !== undefined && (
          <div className="pos-docsheet__found" style={{ left: target.region.x * width, top: target.region.y * height, width: target.region.width * width, height: target.region.height * height }} />
        )}
        {isKnown && shown.map((border) => (
          <BorderBox
            key={border.uuid}
            border={border}
            width={width}
            height={height}
            isSelected={border.uuid === selectedId}
            editable={editable}
            onNumberPress={(event, pressed) => {
              onSelect(pressed.uuid);
              press(event, { kind: "move", border: pressed, byNumber: true });
            }}
            onHandlePress={(event, pressed, handle) => press(event, { kind: "resize", border: pressed, handle })}
          />
        ))}
        {preview?.action.kind === "draw" && (
          <div className="pos-docborder" style={{ left: preview.region.x * width, top: preview.region.y * height, width: preview.region.width * width, height: preview.region.height * height }} />
        )}
      </div>
    </div>
  );
}

export { PosDocumentPage, type PosPageTarget };
