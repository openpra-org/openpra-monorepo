import type { RcSourceTerm } from "./source-term";
import type { RcSiteReceptors } from "./site-receptors";
import type { RcWeatherInputs } from "./weather";
import type { RcTransportInputs } from "./transport";
import type { RcConsequenceMetric, RcMetricQuantity, RcMetricStatistics } from "./metrics";

/** A workbook record of saved inputs, not an executable solver input deck. */
export interface RcCaseData {
  schemaVersion: 1 | 2 | 3 | 4;
  categoryId: string;
  metrics?: RcConsequenceMetric[];
  source?: RcSourceTerm;
  site?: RcSiteReceptors;
  weather?: RcWeatherInputs;
  transport?: RcTransportInputs;
}
export type RcCaseStep = "source" | "site" | "weather" | "transport";
export interface RcCaseCheck { key: RcCaseStep; items: string[] }
export interface RcCaseSnapshot {
  id: string;
  label: string;
  categoryId: string;
  file: NonNullable<RcSourceTerm["originalFile"]>;
  inputHash: string;
  createdBy: string;
  metrics?: RcCaseSnapshotMetric[];
  versions?: string;
}
export interface RcCaseSnapshotMetric { id: string; name: string; quantity: RcMetricQuantity; windowSeconds?: number; unit?: string; statistics?: RcMetricStatistics; inputKey?: number }
export interface RcResultStatistics {
  mean?: number;
  percentiles: { percentile: number; value: number }[];
  exceedances: { threshold: number; probability: number }[];
}
export interface RcResultProfileRow { distanceMetres: number; statistics: RcResultStatistics }
export interface RcResultCalculation {
  engine: "OPENRC";
  engineVersion: string;
  runId: string;
  runLabel: string;
  distanceMetres: number;
  heightMetres: number;
  trialCount: number;
}
export interface RcCategoryResult {
  id: string;
  snapshotId: string;
  categoryId: string;
  metricId: string;
  statistics: RcResultStatistics;
  version: string;
  reference: string;
  confirmed: true;
  unit: string;
  file: NonNullable<RcSourceTerm["originalFile"]>;
  recordedBy: string;
  valueSource: "transcribed" | "calculated";
  calculation?: RcResultCalculation;
  profile?: RcResultProfileRow[];
}
export interface RcCaseRecords { revision: number; snapshots: RcCaseSnapshot[]; results: RcCategoryResult[] }
export interface RcCaseOutputFile { filename: string; text: string }
