import { type JSX } from "react";
import { RIIcon } from "./riIcons";

const SIGN_ICONS = { plus: RIIcon.Plus, minus: RIIcon.Minus };

interface RiSignButtonProps {
  sign: keyof typeof SIGN_ICONS;
  label: string;
  onClick: () => void;
}

export function RiSignButton({ sign, label, onClick }: RiSignButtonProps): JSX.Element {
  const Icon = SIGN_ICONS[sign];
  return (
    <button type="button" className={`posnav__btn posnav__btn--sm ribtn-sign ribtn-sign--${sign}`} aria-label={label} title={label} onClick={onClick}>
      <Icon />
    </button>
  );
}
