import type { RcSourceTerm } from "./source-term";

export type RcTransportFile = NonNullable<RcSourceTerm["originalFile"]>;
export type RcDecayMode = "parent" | "ingrowth";
export interface RcDepositionData {
  velocities: number[];
  groups: { id: number; name: string; fractions: number[]; wet?: boolean; dry?: boolean }[];
}
export interface RcGroupVelocity {
  groupId: number;
  name: string;
  velocity: number;
}
export interface RcTransportSettings {
  groupVelocities: RcGroupVelocity[];
  decayMode: RcDecayMode;
}
export interface RcTransportCategory {
  categoryId: string;
  settings?: RcTransportSettings;
  deposition?: { file: RcTransportFile };
}
export interface RcTransportInputs {
  revision: number;
  categories: RcTransportCategory[];
}
