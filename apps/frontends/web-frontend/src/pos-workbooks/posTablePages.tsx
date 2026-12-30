import { type JSX } from "react";
import { COUNT_VIEW, useWorkbookView } from "../workbooks/workbookViewMemory";
import { ROWS_PER_PAGE } from "./posPlaces";
import { PosSignButton } from "./posSignButton";

interface PosTablePages {
  total: number;
  size: number;
  page: number;
  lastPage: number;
  first: number;
  end: number;
  show: (page: number) => void;
}

interface PosPagesOf {
  pages: PosTablePages;
  noun: string;
}

interface PosTableFootProps extends PosPagesOf {
  columns?: PosPagesOf;
  add?: { label: string; onAdd: () => void };
}

function usePosTablePages(key: string, total: number, size = ROWS_PER_PAGE): PosTablePages {
  const [savedPage, setSavedPage] = useWorkbookView(key, 0, COUNT_VIEW);
  const lastPage = Math.max(0, Math.ceil(total / size) - 1);
  const page = Math.min(savedPage, lastPage);
  const first = page * size;
  return { total, size, page, lastPage, first, end: Math.min(first + size, total), show: setSavedPage };
}

function PosPageButtons({ pages, noun, side }: PosPagesOf & { side: "columns" | "rows" }): JSX.Element | null {
  const { total, page, lastPage, first, end, show } = pages;
  if (lastPage === 0) return null;
  return (
    <div className={`pos-tablefoot__pages pos-tablefoot__pages--${side}`} role="group" aria-label={`Pages of ${noun}`}>
      <span className="pos-tablefoot__count">{`${first + 1} to ${end} of ${total} ${noun}`}</span>
      <button type="button" className="posnav__btn posnav__btn--sm" disabled={page === 0} onClick={() => show(page - 1)}>Previous</button>
      <button type="button" className="posnav__btn posnav__btn--sm" disabled={page === lastPage} onClick={() => show(page + 1)}>Next</button>
    </div>
  );
}

function PosTableFoot({ pages, noun, columns, add }: PosTableFootProps): JSX.Element | null {
  if (add === undefined && pages.lastPage === 0 && (columns === undefined || columns.pages.lastPage === 0)) return null;

  function onAdd(): void {
    add?.onAdd();
    pages.show(Math.floor(pages.total / pages.size));
  }

  return (
    <div className="pos-tablefoot">
      {add !== undefined && <PosSignButton sign="plus" label={add.label} onClick={onAdd} />}
      {columns !== undefined && <PosPageButtons pages={columns.pages} noun={columns.noun} side="columns" />}
      <PosPageButtons pages={pages} noun={noun} side="rows" />
    </div>
  );
}

export { PosTableFoot, usePosTablePages, type PosTablePages };
