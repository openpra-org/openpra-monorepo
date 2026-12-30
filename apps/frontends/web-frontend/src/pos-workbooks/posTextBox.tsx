import { useState, type JSX, type KeyboardEvent } from "react";
import { WorkbookTextarea } from "../workbooks/commitOnDeactivateFields";

interface PosTextBoxProps {
  value: string;
  disabled: boolean;
  onCommit: (text: string) => void;
  read?: (text: string) => string;
  id?: string;
  label?: string;
  problem?: string;
}

function singleLine(text: string): string {
  return text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0).join(" ");
}

function PosTextBox({ value, disabled, onCommit, read = singleLine, id, label, problem }: PosTextBoxProps): JSX.Element {
  const [resets, setResets] = useState(0);

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== "Enter") return;
    event.preventDefault();
    event.currentTarget.blur();
  }
  function commit(text: string): void {
    const next = read(text);
    if (next === value) setResets((count) => count + 1);
    else onCommit(next);
  }

  return (
    <WorkbookTextarea
      key={resets}
      id={id}
      className="posfield__textarea pos-textbox"
      rows={1}
      fitContent
      aria-label={label}
      aria-invalid={problem === undefined ? undefined : true}
      title={problem}
      value={value}
      disabled={disabled}
      onKeyDown={onKeyDown}
      onChange={(event) => commit(event.target.value)}
    />
  );
}

export { PosTextBox, singleLine };
