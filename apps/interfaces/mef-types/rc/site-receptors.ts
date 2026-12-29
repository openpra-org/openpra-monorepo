import type { RcSourceTerm } from "./source-term";

export interface RcSiteSettings {
  receptorHeightMetres?: number;
  boundaryDistanceMetres?: number;
}
export interface RcSiteReceptors {
  revision: number;
  settings: RcSiteSettings;
  distancesMetres?: number[];
  siteFile?: NonNullable<RcSourceTerm["originalFile"]>;
}
