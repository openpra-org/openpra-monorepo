import { useEffect, useId, useRef, useState, type FocusEvent, type JSX, type KeyboardEvent } from "react";
import { foundParts, searchPages, searchWords, type PosPageSource, type PosSearchHit, type PosSearchProgress } from "./posDocumentPages";
import { usePosDismiss } from "./usePosDismiss";

interface PosDocumentSearchProps {
  source: PosPageSource;
  onShow: (hit: PosSearchHit) => void;
}

interface PosSearchRun extends PosSearchProgress {
  text: string;
}

function searchNote({ text, page, hits, hasText }: PosSearchRun, pageCount: number): string | undefined {
  if (page < pageCount) return `Searching page ${page + 1} of ${pageCount}`;
  if (!hasText) return "This PDF has no searchable text.";
  return hits.length === 0 ? `No page has “${text}”.` : undefined;
}

function PosDocumentSearch({ source, onShow }: PosDocumentSearchProps): JSX.Element {
  const [text, setText] = useState("");
  const [run, setRun] = useState<PosSearchRun>();
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState<number>();
  const field = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const lastRun = useRef(0);
  const listId = useId();
  const hits = run?.hits ?? [];
  const note = run === undefined ? undefined : searchNote(run, source.pageCount);

  usePosDismiss({
    isOpen,
    isInside: (node) => field.current?.contains(node) === true,
    onDismiss: () => setIsOpen(false),
  });

  useEffect(() => () => { lastRun.current += 1; }, [source]);

  useEffect(() => {
    if (isOpen && active !== undefined) list.current?.children.item(active)?.scrollIntoView({ block: "nearest" });
  }, [isOpen, active]);

  function search(): void {
    const typed = text.trim();
    if (searchWords(typed).length === 0) return;
    setIsOpen(true);
    if (run?.text === typed) return;
    lastRun.current += 1;
    const own = lastRun.current;
    setActive(undefined);
    setRun({ text: typed, page: 0, hits: [], hasText: false });
    void searchPages(source, typed, (progress) => setRun({ text: typed, ...progress }), () => lastRun.current !== own);
  }

  function choose(place: number): void {
    const hit = hits.at(place);
    if (hit === undefined) return;
    setActive(place);
    setIsOpen(false);
    onShow(hit);
  }

  function moveActive(step: number): void {
    if (hits.length === 0) return;
    setIsOpen(true);
    if (active === undefined) setActive(step > 0 ? 0 : hits.length - 1);
    else setActive(Math.min(hits.length - 1, Math.max(0, active + step)));
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter") {
      if (isOpen && active !== undefined && run?.text === text.trim()) choose(active);
      else search();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(event.key === "ArrowDown" ? 1 : -1);
    }
  }

  function onBlur(event: FocusEvent<HTMLDivElement>): void {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
  }

  return (
    <div ref={field} className="pos-docbar__group pos-docbar__search" role="search" onBlur={onBlur}>
      <input
        className="posfield__input"
        role="combobox"
        aria-label="Text to find"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={isOpen && active !== undefined ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onClick={() => setIsOpen(run !== undefined)}
        onKeyDown={onKeyDown}
      />
      <button type="button" className="posnav__btn" onClick={search}>Search</button>
      {isOpen && run !== undefined && (
        <div className="pos-dochits" onMouseDown={(event) => event.preventDefault()}>
          <div id={listId} ref={list} role="listbox" aria-label="Pages with the text">
            {hits.map((hit, place) => (
              <div
                key={hit.page}
                id={`${listId}-${place}`}
                className={`pos-dochits__hit${place === active ? " pos-dochits__hit--active" : ""}`}
                role="option"
                aria-selected={place === active}
                onClick={() => choose(place)}
              >
                <span>{hit.page}</span>
                <span>{foundParts(hit.text, run.text).map((part, index) => (part.isFound ? <mark key={index}>{part.text}</mark> : part.text))}</span>
              </div>
            ))}
          </div>
          {note !== undefined && <p className="posmuted" role="status">{note}</p>}
        </div>
      )}
    </div>
  );
}

export { PosDocumentSearch };
