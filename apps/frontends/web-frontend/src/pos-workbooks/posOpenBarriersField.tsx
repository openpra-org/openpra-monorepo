import { useEffect, useId, useRef, useState, type FocusEvent, type JSX } from "react";
import { barrierText } from "./posBarriers";

interface PosOpenBarriersFieldProps {
  label: string;
  barriers: string[];
  open: string[];
  disabled: boolean;
  onToggle: (barrier: string, open: boolean) => void;
}

function PosOpenBarriersField({ label, barriers, open, disabled, onToggle }: PosOpenBarriersFieldProps): JSX.Element {
  const [shown, setShown] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const options = [...barriers, ...open.filter((name) => !barriers.includes(name))];

  useEffect(() => {
    if (!shown) return undefined;
    function onPointerDown(event: PointerEvent): void {
      if (event.target instanceof Node && field.current?.contains(event.target) !== true) setShown(false);
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      setShown(false);
      button.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [shown]);

  function onBlur(event: FocusEvent<HTMLDivElement>): void {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setShown(false);
  }

  return (
    <div className="pos-openbarriers" ref={field} onBlur={onBlur}>
      <button
        ref={button}
        type="button"
        className="posfield__select pos-openbarriers__button"
        aria-label={`${label}: ${open.length === 0 ? "None" : barrierText(open)}`}
        aria-expanded={shown}
        aria-controls={listId}
        disabled={disabled || options.length === 0}
        onClick={() => setShown(!shown)}
      >
        {open.length === 0 ? <span className="pos-openbarriers__none">None</span> : barrierText(open)}
      </button>
      {shown && (
        <div id={listId} className="pos-openbarriers__list" role="group" aria-label={label}>
          {options.map((name) => (
            <label key={name}>
              <input type="checkbox" checked={open.includes(name)} onChange={(event) => onToggle(name, event.target.checked)} />
              {name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export { PosOpenBarriersField };
