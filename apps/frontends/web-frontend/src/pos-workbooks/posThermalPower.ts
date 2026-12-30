import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";

const THERMAL_POWER_UNIT = "MWth";

function thermalPowerAmount(thermalPower: string): string {
  const text = thermalPower.trim();
  if (!text.toLowerCase().endsWith(THERMAL_POWER_UNIT.toLowerCase())) return text;
  return text.slice(0, text.length - THERMAL_POWER_UNIT.length).trim();
}

function thermalPowerMw(pos: PlantOperatingStatesAnalysis): number | undefined {
  const power = Number(thermalPowerAmount(pos.metadata.plantIdentity?.thermalPower ?? "").split(",").join(""));
  return Number.isFinite(power) && power > 0 ? power : undefined;
}

export { THERMAL_POWER_UNIT, thermalPowerAmount, thermalPowerMw };
