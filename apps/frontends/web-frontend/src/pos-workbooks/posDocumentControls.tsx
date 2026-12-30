import { useState, type JSX, type KeyboardEvent } from "react";
import { POSIcon } from "./posIcons";

interface PosPageControlsProps {
  page: number;
  pageCount: number;
  onShow: (page: number) => void;
}

interface PosZoomControlsProps {
  zoom: number;
  onZoom: (zoom: number) => void;
}

const ZOOM_STEPS = [50, 75, 100, 125, 150, 200, 300, 400];

const PAGE_WIDTH_ZOOM = 100;

function PosPageControls({ page, pageCount, onShow }: PosPageControlsProps): JSX.Element {
  const [typed, setTyped] = useState<string>();

  function commit(): void {
    if (typed === undefined) return;
    const next = Number(typed.trim());
    setTyped(undefined);
    if (Number.isInteger(next) && next >= 1 && next <= pageCount && next !== page) onShow(next);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter") commit();
  }

  return (
    <div className="pos-docbar__group" role="group" aria-label="Pages">
      <button type="button" className="posnav__btn" disabled={page <= 1} onClick={() => onShow(page - 1)}>Previous</button>
      <span>Page</span>
      <input
        className="posfield__input pos-docbar__page"
        inputMode="numeric"
        aria-label={`Page, 1 to ${pageCount}`}
        value={typed ?? String(page)}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      <span>{`of ${pageCount}`}</span>
      <button type="button" className="posnav__btn" disabled={page >= pageCount} onClick={() => onShow(page + 1)}>Next</button>
    </div>
  );
}

function PosZoomControls({ zoom, onZoom }: PosZoomControlsProps): JSX.Element {
  const place = ZOOM_STEPS.indexOf(zoom);
  return (
    <div className="pos-docbar__group" role="group" aria-label="Zoom">
      <button type="button" className="posnav__btn pos-docbar__sign" aria-label="Zoom out" title="Zoom out" disabled={place === 0} onClick={() => onZoom(ZOOM_STEPS[place - 1])}>
        <POSIcon.Minus />
      </button>
      <span className="pos-docbar__zoom" role="status">{`${zoom} %`}</span>
      <button type="button" className="posnav__btn pos-docbar__sign" aria-label="Zoom in" title="Zoom in" disabled={place === ZOOM_STEPS.length - 1} onClick={() => onZoom(ZOOM_STEPS[place + 1])}>
        <POSIcon.Plus />
      </button>
    </div>
  );
}

export { PAGE_WIDTH_ZOOM, PosPageControls, PosZoomControls, ZOOM_STEPS };
