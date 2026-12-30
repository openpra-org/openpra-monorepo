import { useEffect, useRef, useState, type FocusEvent, type JSX, type KeyboardEvent } from "react";
import { WorkbookTextarea } from "../workbooks/commitOnDeactivateFields";
import { POSIcon } from "./posIcons";
import { PosSignButton } from "./posSignButton";
import { singleLine } from "./posTextBox";

interface PosResolutionProps {
  resolution: string;
  onSave?: (resolution: string) => Promise<boolean>;
}

function PosResolution({ resolution, onSave }: PosResolutionProps): JSX.Element | null {
  const row = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const returnsFocus = useRef(false);
  const [typed, setTyped] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);
  const isEditing = typed !== undefined && onSave !== undefined;

  useEffect(() => {
    if (isEditing) {
      const end = field.current?.value.length ?? 0;
      field.current?.focus();
      field.current?.setSelectionRange(end, end);
    } else if (returnsFocus.current) {
      returnsFocus.current = false;
      editButton.current?.focus();
    }
  }, [isEditing]);

  function close(byUser: boolean): void {
    returnsFocus.current = byUser;
    setTyped(undefined);
  }
  function save(byUser: boolean): void {
    if (typed === undefined || onSave === undefined || isSaving) return;
    const next = singleLine(typed);
    if (next === resolution) {
      close(byUser);
      return;
    }
    setIsSaving(true);
    void onSave(next).then((isSaved) => {
      setIsSaving(false);
      if (isSaved) close(byUser);
    });
  }
  function onLeave({ relatedTarget }: FocusEvent<HTMLElement>): void {
    if (document.hasFocus() && row.current?.contains(relatedTarget) !== true) save(false);
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === "Escape") close(true);
    if (event.key !== "Enter") return;
    event.preventDefault();
    save(true);
  }

  if (onSave === undefined && resolution.length === 0) return null;
  return (
    <div ref={row} className="pos-resolution" role="group" aria-label="Resolution">
      <span className="posfield__label">Resolution</span>
      {isEditing ? (
        <>
          <WorkbookTextarea
            ref={field}
            className="posfield__textarea pos-textbox"
            rows={1}
            fitContent
            aria-label="Text of the resolution"
            value={typed}
            readOnly={isSaving}
            onBlur={onLeave}
            onKeyDown={onKeyDown}
            onChange={(event) => setTyped(event.target.value)}
          />
          <div className="pos-resolution__actions" onBlur={onLeave} onMouseDown={(event) => event.preventDefault()}>
            <PosSignButton sign="tick" label="Save the resolution" onClick={() => save(true)} />
            <PosSignButton sign="cross" label="Discard the change" onClick={() => close(true)} />
          </div>
        </>
      ) : (
        <>
          <span className={resolution.length === 0 ? "pos-resolution__text posmuted" : "pos-resolution__text"}>{resolution.length === 0 ? "No resolution yet." : resolution}</span>
          {onSave !== undefined && (
            <div className="pos-resolution__actions">
              <button ref={editButton} type="button" className="posnav__btn posnav__btn--sm" aria-label="Edit the resolution" onClick={() => setTyped(resolution)}>
                <POSIcon.Pencil /> Edit
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export { PosResolution };
