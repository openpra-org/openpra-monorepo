import { useEffect, useRef, useState, type RefObject } from "react";
import { COUNT_VIEW, TEXT_VIEW, useWorkbookViewSlot, type ViewSlot } from "../workbooks/workbookViewMemory";
import { type PosPlace, type PosTableView } from "./posPlaces";
import { ALL_COMMENTS, COMMENT_FILTER_VIEW } from "./posReviewComments";

const SHOWN_MARK = "data-pos-shown";
const MARK_ENDS = ["pointerdown", "keydown"];

function useTablePages(): Record<PosTableView, ViewSlot<number>> {
  return {
    "scope.sources.page": useWorkbookViewSlot("scope.sources.page", COUNT_VIEW),
    "states.page": useWorkbookViewSlot("states.page", COUNT_VIEW),
    "states.assumptions.page": useWorkbookViewSlot("states.assumptions.page", COUNT_VIEW),
    "durations.outages.page": useWorkbookViewSlot("durations.outages.page", COUNT_VIEW),
    "durations.states.page": useWorkbookViewSlot("durations.states.page", COUNT_VIEW),
    "durations.types.page": useWorkbookViewSlot("durations.types.page", COUNT_VIEW),
    "uncertainty.inputs.page": useWorkbookViewSlot("uncertainty.inputs.page", COUNT_VIEW),
  };
}

function fieldNamed(workspace: HTMLElement, name: string): HTMLElement | undefined {
  const labelled = Array.from(workspace.querySelectorAll<HTMLElement>("[aria-label]")).find((element) => element.getAttribute("aria-label") === name);
  const label = Array.from(workspace.querySelectorAll("label")).find((element) => element.textContent === name);
  const button = Array.from(workspace.querySelectorAll("button")).find((element) => !element.disabled && element.textContent?.trim() === name);
  return labelled ?? label?.control ?? button;
}

function cardNamed(workspace: HTMLElement, title: string): HTMLElement | undefined {
  const heading = Array.from(workspace.querySelectorAll("h3")).find((element) => element.textContent === title);
  return heading?.closest<HTMLElement>(".poscard") ?? undefined;
}

function usePosPlace(openStep: (stepId: string) => void): [RefObject<HTMLDivElement>, (place: PosPlace) => void] {
  const workspace = useRef<HTMLDivElement>(null);
  const tablePages = useTablePages();
  const commentFilter = useWorkbookViewSlot(COMMENT_FILTER_VIEW, TEXT_VIEW);
  const [shown, setShown] = useState<PosPlace>();

  useEffect(() => {
    const root = workspace.current;
    if (shown === undefined || root === null) return undefined;
    const field = shown.fields?.map((name) => fieldNamed(root, name)).find((element) => element !== undefined);
    const target = field ?? cardNamed(root, shown.card);
    if (target === undefined) return undefined;
    const block = field === undefined ? "nearest" : "center";
    let shownAt = window.scrollY;
    const follow = new ResizeObserver(() => {
      target.scrollIntoView({ block });
      shownAt = window.scrollY;
    });
    const listeners = new AbortController();
    const stopFollowing = (): void => follow.disconnect();
    const hideMark = (): void => {
      stopFollowing();
      target.removeAttribute(SHOWN_MARK);
    };
    MARK_ENDS.forEach((type) => window.addEventListener(type, hideMark, { signal: listeners.signal }));
    window.addEventListener("scroll", () => { if (window.scrollY !== shownAt) stopFollowing(); }, { signal: listeners.signal });
    target.setAttribute(SHOWN_MARK, "");
    target.focus({ preventScroll: true });
    follow.observe(root);
    return () => {
      listeners.abort();
      hideMark();
    };
  }, [shown]);

  function showPlace(place: PosPlace): void {
    place.pages?.forEach(({ view, page }) => tablePages[view].write(page));
    if (place.stepId === "review") commentFilter.write(ALL_COMMENTS);
    openStep(place.stepId);
    setShown({ ...place });
  }

  return [workspace, showPlace];
}

export { usePosPlace };
