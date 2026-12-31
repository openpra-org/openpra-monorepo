import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { type PosEvidenceInput } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { EVIDENCE_INPUT_GROUPS, EVIDENCE_INPUT_NAMES, evidenceInputsText } from "./posDocumentEvidences";
import { usePosDismiss } from "./usePosDismiss";

interface PosEvidenceInputsFieldProps {
  label: string;
  inputs: readonly PosEvidenceInput[];
  onToggle: (input: PosEvidenceInput, supported: boolean) => void;
}

const GAP = 4;

const WINDOW_MARGIN = 8;

const COLUMNS = [EVIDENCE_INPUT_GROUPS.slice(0, 2), EVIDENCE_INPUT_GROUPS.slice(2)];

function listPlace(button: HTMLElement, list: HTMLElement): CSSProperties {
  const { top, right, bottom } = button.getBoundingClientRect();
  const { innerWidth, innerHeight } = window;
  const above = top - GAP - WINDOW_MARGIN;
  const below = innerHeight - bottom - GAP - WINDOW_MARGIN;
  const height = list.scrollHeight + list.offsetHeight - list.clientHeight;
  const isAbove = height > below && above > below;
  return {
    right: Math.max(WINDOW_MARGIN, Math.min(innerWidth - right, innerWidth - list.offsetWidth - WINDOW_MARGIN)),
    maxHeight: isAbove ? above : below,
    ...(isAbove ? { bottom: innerHeight - top + GAP } : { top: bottom + GAP }),
  };
}

function PosEvidenceInputsField({ label, inputs, onToggle }: PosEvidenceInputsFieldProps): JSX.Element {
  const [host, setHost] = useState<Element>();
  const [place, setPlace] = useState<CSSProperties>({});
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const text = evidenceInputsText(inputs);
  const isOpen = host !== undefined;

  function onButtonClick(event: MouseEvent<HTMLButtonElement>): void {
    setHost(isOpen ? undefined : event.currentTarget.closest("[role='dialog']") ?? document.body);
  }
  function close(): void {
    setHost(undefined);
    button.current?.focus();
  }

  usePosDismiss({
    isOpen,
    isInside: (node) => button.current?.contains(node) === true || list.current?.contains(node) === true,
    onDismiss: (byKey) => {
      if (byKey) close();
      else setHost(undefined);
    },
  });

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    function putBesideButton(): void {
      if (button.current !== null && list.current !== null) setPlace(listPlace(button.current, list.current));
    }
    function onScroll(event: Event): void {
      if (event.target !== list.current) putBesideButton();
    }
    putBesideButton();
    window.addEventListener("resize", putBesideButton);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", putBesideButton);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [isOpen, text]);

  useEffect(() => {
    if (isOpen) list.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [isOpen]);

  function onListKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    event.stopPropagation();
    if (event.key !== "Tab") return;
    const boxes = [...event.currentTarget.querySelectorAll("input")];
    if (document.activeElement !== boxes.at(event.shiftKey ? 0 : -1)) return;
    event.preventDefault();
    close();
  }

  return (
    <div className="pos-openbarriers">
      <button
        ref={button}
        type="button"
        className="posfield__select pos-openbarriers__button"
        aria-label={`${label}: ${text.length === 0 ? "None" : text}`}
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={onButtonClick}
      >
        {text.length === 0 ? <span className="pos-openbarriers__none">None</span> : text}
      </button>
      {host !== undefined && createPortal(
        <div id={listId} ref={list} className="pos-evidenceinputs" style={place} role="group" aria-label={label} onClick={(event) => event.stopPropagation()} onKeyDown={onListKeyDown}>
          {COLUMNS.map((groups) => (
            <div key={groups[0].step}>
              {groups.map((group) => (
                <fieldset key={group.step}>
                  <legend>{group.step}</legend>
                  {group.inputs.map((input) => (
                    <label key={input}>
                      <input type="checkbox" checked={inputs.includes(input)} onChange={(event) => onToggle(input, event.target.checked)} />
                      {EVIDENCE_INPUT_NAMES[input]}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          ))}
        </div>,
        host,
      )}
    </div>
  );
}

export { PosEvidenceInputsField };
