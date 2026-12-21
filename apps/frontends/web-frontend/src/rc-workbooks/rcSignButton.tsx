import { useEffect, useRef, type JSX } from "react";
import { RCIcon } from "./rcIcons";

const SIGN_ICONS = { plus: RCIcon.Plus, minus: RCIcon.Minus, tick: RCIcon.Check, cross: RCIcon.Close };

interface RcSignButtonProps {
  sign: keyof typeof SIGN_ICONS;
  label: string;
  disabled?: boolean;
  focused?: boolean;
  onClick: () => void;
}

export function RcSignButton({ sign, label, disabled = false, focused = false, onClick }: RcSignButtonProps): JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const Icon = SIGN_ICONS[sign];
  useEffect(() => {
    if (focused) button.current?.focus();
  }, [focused]);
  return (
    <button ref={button} type="button" className={`posnav__btn posnav__btn--sm rcbtn-sign rcbtn-sign--${sign}`} aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <Icon />
    </button>
  );
}
