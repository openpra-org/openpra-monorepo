import { useState, type JSX, type KeyboardEvent } from "react";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";

interface PosNumberBoxProps {
  value: number | undefined;
  label: string;
  disabled: boolean;
  allowZero?: boolean;
  onCommit: (value: number | undefined) => void;
}

function PosNumberBox({ value, label, disabled, allowZero = false, onCommit }: PosNumberBoxProps): JSX.Element {
  const [resets, setResets] = useState(0);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter") event.currentTarget.blur();
  }
  function commit(text: string): void {
    const digits = text.split(",").join("").trim();
    const typed = digits.length === 0 ? undefined : Number(digits);
    const accepted = typed === undefined || (Number.isFinite(typed) && (typed > 0 || (allowZero && typed === 0)));
    if (!accepted || typed === value) setResets((count) => count + 1);
    else onCommit(typed);
  }

  return (
    <WorkbookInput
      key={resets}
      className="posfield__input"
      inputMode="decimal"
      aria-label={label}
      value={value === undefined ? "" : String(value)}
      disabled={disabled}
      onKeyDown={onKeyDown}
      onChange={(event) => commit(event.target.value)}
    />
  );
}

export { PosNumberBox };
