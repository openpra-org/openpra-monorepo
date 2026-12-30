import { type JSX } from "react";
import { PosSectionHeading } from "./posSectionHeading";
import "./css/posSoonCard.css";

function PosSoonCard({ title, items }: { title: string; items: readonly string[] }): JSX.Element {
  return (
    <div className="poscard pos-soon">
      <div className="poscard__head pos-soon__head">
        <PosSectionHeading title={title} />
        <span className="pos-soon__tag">Not supported yet</span>
      </div>
      <div className="pos-soon__list">{items.map((item) => <span key={item} className="pos-tag">{item}</span>)}</div>
    </div>
  );
}

export { PosSoonCard };
