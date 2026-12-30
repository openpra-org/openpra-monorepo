import { type JSX, type ReactNode } from "react";
import { POSIcon } from "./posIcons";
import "./css/posStatusCard.css";

type PosStatusTone = "draft" | "in_review" | "ready" | "submitted" | "approved";

interface PosStatusCardProps {
  tone: PosStatusTone;
  eyebrow: string;
  title?: string;
  children?: ReactNode;
}

function PosStatusCard({ tone, eyebrow, title = "\u00a0", children }: PosStatusCardProps): JSX.Element {
  return (
    <div className={`posrevbanner posrevbanner--${tone}`}>
      <div className="posrevbanner__icon"><POSIcon.Lock /></div>
      <div>
        <div className="pos-eyebrow">{eyebrow}</div>
        <div className="poscard__title">{title}</div>
      </div>
      {children}
    </div>
  );
}

export { PosStatusCard, type PosStatusTone };
