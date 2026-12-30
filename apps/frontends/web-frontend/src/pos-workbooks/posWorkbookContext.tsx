import React, { createContext, useContext } from "react";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { type PosDaOutage } from "./posDaLinks";

interface PosWorkbookData {
  pos: PlantOperatingStatesAnalysis;
  daOutages?: PosDaOutage[];
  projectId?: string;
}

const PosWorkbookContext = createContext<PosWorkbookData | null>(null);

function PosWorkbookProvider({ data, children }: { data: PosWorkbookData; children: React.ReactNode }): JSX.Element {
  return <PosWorkbookContext.Provider value={data}>{children}</PosWorkbookContext.Provider>;
}

function usePosWorkbook(): PosWorkbookData {
  const ctx = useContext(PosWorkbookContext);
  if (ctx === null) throw new Error("usePosWorkbook must be used inside PosWorkbookProvider");
  return ctx;
}

export { PosWorkbookProvider, usePosWorkbook, type PosWorkbookData };
