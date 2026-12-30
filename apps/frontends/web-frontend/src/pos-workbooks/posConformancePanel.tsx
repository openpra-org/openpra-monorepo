import { type JSX } from "react";
import { requirementsMetText, type PosConformance, type PosConformanceRow } from "./posConformance";
import { POSIcon } from "./posIcons";
import { POS_CARDS, POS_FIELDS, type PosPlace } from "./posPlaces";
import { PosSectionHeading } from "./posSectionHeading";
import { POS_SR_DESCRIPTIONS, POS_STEPS, type CapabilityCategory } from "./posViewData";
import "./css/posConformance.css";

type PosRowSign = "open" | "met" | "none";

interface PosConformanceGroupProps {
  title: string;
  sign: PosRowSign;
  rows: PosConformanceRow[];
  onOpenPlace: (place: PosPlace) => void;
}

interface PosConformancePanelProps {
  conformance: PosConformance;
  capabilityCategory: CapabilityCategory;
  isDrawerOpen: boolean;
  onOpenPlace: (place: PosPlace) => void;
  onClose: () => void;
}

const SIGN_ICONS = { met: POSIcon.Check, none: POSIcon.Minus };

const CATEGORY_PLACE: PosPlace = { stepId: "draft", card: POS_CARDS.conformanceCheck, fields: [POS_FIELDS.capabilityCategory] };

function requirementTexts(requirements: readonly string[]): string {
  return requirements.map((code) => `${code}: ${POS_SR_DESCRIPTIONS[code]}`).join("\n");
}

function PosConformanceGroup({ title, sign, rows, onOpenPlace }: PosConformanceGroupProps): JSX.Element | null {
  if (rows.length === 0) return null;
  const Icon = sign === "open" ? undefined : SIGN_ICONS[sign];
  return (
    <>
      <h3 className="pos-eyebrow pos-conformance__group">{title}</h3>
      {rows.map(({ id, text, place, requirements }) => (
        <button key={id} type="button" className={`pos-conformance__row pos-conformance__row--${sign}`} title={requirementTexts(requirements)} onClick={() => onOpenPlace(place)}>
          <span className="pos-conformance__sign">{Icon !== undefined && <Icon />}</span>
          <span className="pos-conformance__text">{text}</span>
          <POSIcon.Chevron />
          <span className="pos-conformance__where">{`Step ${POS_STEPS.find((step) => step.id === place.stepId)?.num} · ${requirements.join(", ")}`}</span>
        </button>
      ))}
    </>
  );
}

function PosConformancePanel({ conformance, capabilityCategory, isDrawerOpen, onOpenPlace, onClose }: PosConformancePanelProps): JSX.Element {
  const { checks, requirements, notApplicable } = conformance;
  const metShare = requirements.filter(({ isMet }) => isMet).length / requirements.length;
  return (
    <aside className={`posw__dock pos-conformance${isDrawerOpen ? " posw__dock--mobile-open" : ""}`} aria-label="Conformance">
      <div className="pos-conformance__head">
        <div className="pos-conformance__title">
          <PosSectionHeading title="Conformance" level={2} className="poscard__title" />
          <button type="button" className="posdock__close" onClick={onClose} aria-label="Hide conformance" title="Hide conformance"><POSIcon.Close /></button>
        </div>
        <button type="button" className="pos-conformance__fact" onClick={() => onOpenPlace(CATEGORY_PLACE)}>
          <span className="pos-fact__name">{POS_FIELDS.capabilityCategory}</span>
          <span>{`${capabilityCategory.name} · ${capabilityCategory.tag}`}</span>
          <POSIcon.Chevron />
        </button>
        <div className="pos-conformance__fact">
          <span className="pos-fact__name">Requirements met</span>
          <span>{requirementsMetText(conformance)}</span>
        </div>
        <div className="posrail__bar"><div className="posrail__bar-fill" style={{ width: `${metShare * 100}%` }} /></div>
      </div>
      <div className="pos-conformance__body">
        <PosConformanceGroup title="To do" sign="open" rows={checks.filter(({ isMet }) => !isMet)} onOpenPlace={onOpenPlace} />
        <PosConformanceGroup title="Met" sign="met" rows={checks.filter(({ isMet }) => isMet)} onOpenPlace={onOpenPlace} />
        <PosConformanceGroup title="Not applicable" sign="none" rows={[notApplicable]} onOpenPlace={onOpenPlace} />
      </div>
    </aside>
  );
}

export { PosConformancePanel };
