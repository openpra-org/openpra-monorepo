import { type JSX } from "react";
import { PosSoonCard } from "./posSoonCard";

const RISK_EFFECTS = ["Uncertainty of the family frequencies", "Sensitivity to each input range", "Sensitivity to excluded outage types", "Sensitivity to excluded states"];

function PosRiskEffectCard(): JSX.Element {
  return <PosSoonCard title="Effect on the risk" items={RISK_EFFECTS} />;
}

export { PosRiskEffectCard };
