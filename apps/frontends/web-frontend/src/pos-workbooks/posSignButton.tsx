import { useEffect, useRef, type JSX, type MouseEvent } from "react";
import { POSIcon } from "./posIcons";

const SIGN_ICONS = { plus: POSIcon.Plus, minus: POSIcon.Minus, tick: POSIcon.Check, cross: POSIcon.Close };

interface PosSignButtonProps {
  sign: keyof typeof SIGN_ICONS;
  label: string;
  disabled?: boolean;
  focused?: boolean;
  onClick: () => void;
}

const ANSWERS: readonly PosSignButtonProps["sign"][] = ["tick", "cross"];

function PosSignButton({ sign, label, disabled = false, focused = false, onClick }: PosSignButtonProps): JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const Icon = SIGN_ICONS[sign];

  useEffect(() => {
    if (focused) button.current?.focus();
  }, [focused]);

  function press({ detail: clicks }: MouseEvent<HTMLButtonElement>): void {
    const isDoubleClick = clicks > 1;
    if (!isDoubleClick || !ANSWERS.includes(sign)) onClick();
  }

  return (
    <button ref={button} type="button" className={`posnav__btn posnav__btn--sm posbtn-sign posbtn-sign--${sign}`} aria-label={label} title={label} disabled={disabled} onClick={press}>
      <Icon />
    </button>
  );
}

export { PosSignButton };
