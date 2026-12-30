import { useEffect, useId, useRef, useState, type FocusEvent, type JSX, type KeyboardEvent, type MouseEvent } from "react";

interface PosListOption {
  id: string;
  text: string;
  onSelect: () => void;
}

interface PosListFieldProps {
  label: string;
  options: readonly PosListOption[];
  selectedId: string | undefined;
  disabled: boolean;
}

function indexAfterKey(key: string, options: readonly PosListOption[], from: number): number | undefined {
  const last = options.length - 1;
  switch (key) {
    case "ArrowDown":
      return Math.min(from + 1, last);
    case "ArrowUp":
      return Math.max(from - 1, 0);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return options.map((_, step) => (from + 1 + step) % options.length).find((index) => options[index].text.toLowerCase().startsWith(key.toLowerCase()));
  }
}

function PosListField({ label, options, selectedId, disabled }: PosListFieldProps): JSX.Element {
  const [active, setActive] = useState<number>();
  const field = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.findIndex(({ id }) => id === selectedId);
  const isOpen = active !== undefined;

  useEffect(() => {
    if (!isOpen) return undefined;
    list.current?.scrollIntoView({ block: "nearest" });
    function onPointerDown(event: PointerEvent): void {
      if (event.target instanceof Node && field.current?.contains(event.target) !== true) setActive(undefined);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen]);

  useEffect(() => {
    if (active !== undefined) list.current?.children.item(active)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function choose(index: number): void {
    setActive(undefined);
    if (index !== selected) options.at(index)?.onSelect();
  }
  function onClick(event: MouseEvent<HTMLButtonElement>): void {
    const isKeyPress = event.detail === 0;
    if (active === undefined) setActive(Math.max(selected, 0));
    else if (isKeyPress) choose(active);
    else setActive(undefined);
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === "Escape") setActive(undefined);
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const isArrow = event.key === "ArrowDown" || event.key === "ArrowUp";
    const next = active === undefined ? (isArrow ? Math.max(selected, 0) : undefined) : indexAfterKey(event.key, options, active);
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  }
  function onBlur(event: FocusEvent<HTMLDivElement>): void {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setActive(undefined);
  }

  return (
    <div className="pos-list" ref={field} onBlur={onBlur}>
      <button
        type="button"
        role="combobox"
        className="posfield__select pos-list__button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={isOpen ? `${listId}-${active}` : undefined}
        disabled={disabled || options.length === 0}
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        {selected < 0 ? <span className="pos-list__none">Select</span> : options[selected].text}
      </button>
      {isOpen && (
        <div id={listId} ref={list} className="pos-list__options" role="listbox" aria-label={label} onMouseDown={(event) => event.preventDefault()}>
          {options.map(({ id, text }, index) => (
            <div
              key={id}
              id={`${listId}-${index}`}
              className={`pos-list__option${index === active ? " pos-list__option--active" : ""}`}
              role="option"
              aria-selected={index === selected}
              onPointerMove={() => setActive(index)}
              onClick={() => choose(index)}
            >
              {text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export { PosListField };
