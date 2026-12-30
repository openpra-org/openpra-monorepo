import { type PreOperationalAssumption } from "interfaces-mef-types/core/documentation";
import { ImportanceLevel } from "interfaces-mef-types/core/shared-patterns";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";

type AssumptionEdit = Partial<Pick<PreOperationalAssumption, "description" | "plannedClosureActions" | "riskImpact" | "affectedElementIds">>;

const ASSUMPTION_CODE = "PA-";

const IMPACTS: ImportanceLevel[] = [ImportanceLevel.LOW, ImportanceLevel.MEDIUM, ImportanceLevel.HIGH];

const IMPACT_NAMES: Record<ImportanceLevel, string> = {
  [ImportanceLevel.LOW]: "Low",
  [ImportanceLevel.MEDIUM]: "Medium",
  [ImportanceLevel.HIGH]: "High",
};

function posAssumptions(pos: PlantOperatingStatesAnalysis): PreOperationalAssumption[] {
  const about = (assumptions: PreOperationalAssumption[] | undefined, stateId: string | undefined): PreOperationalAssumption[] =>
    (assumptions ?? []).map((assumption) => ({ ...assumption, affectedElementIds: stateId === undefined ? [] : [stateId] }));
  return [
    ...(pos.preOperationalAssumptions ?? []),
    ...pos.plantOperatingStates.flatMap((state) => about(state.preOperationalAssumptions, state.uuid)),
    ...(pos.plantEvolutions ?? []).flatMap((evolution) => about(evolution.preOperationalAssumptions, undefined)),
    ...(pos.plantOperatingStateGroups ?? []).flatMap((group) => about(group.preOperationalAssumptions, group.memberPosIds[0])),
  ];
}

function assumptionStateId(assumption: PreOperationalAssumption): string {
  return assumption.affectedElementIds[0] ?? "";
}

function assumptionClosure(assumption: PreOperationalAssumption): string {
  return assumption.plannedClosureActions.join("; ");
}

function withPosAssumptions(pos: PlantOperatingStatesAnalysis, change: (assumptions: PreOperationalAssumption[]) => PreOperationalAssumption[]): PlantOperatingStatesAnalysis {
  return {
    ...pos,
    preOperationalAssumptions: change(posAssumptions(pos)),
    plantOperatingStates: pos.plantOperatingStates.map((state) => ({ ...state, preOperationalAssumptions: undefined })),
    plantEvolutions: pos.plantEvolutions?.map((evolution) => ({ ...evolution, preOperationalAssumptions: undefined })),
    plantOperatingStateGroups: undefined,
  };
}

function nextAssumptionCode(assumptions: PreOperationalAssumption[]): string {
  const numbers = assumptions.map(({ assumptionId }) => (assumptionId.startsWith(ASSUMPTION_CODE) ? Number(assumptionId.slice(ASSUMPTION_CODE.length)) : 0));
  return `${ASSUMPTION_CODE}${Math.max(0, ...numbers.filter(Number.isFinite)) + 1}`;
}

function withAssumptionAdded(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return withPosAssumptions(pos, (assumptions) => [
    ...assumptions,
    {
      uuid,
      assumptionId: nextAssumptionCode(assumptions),
      description: "",
      influenceOnDefinition: "",
      status: "OPEN",
      limitations: [],
      riskImpact: ImportanceLevel.MEDIUM,
      closureBasis: "",
      plannedClosureActions: [],
      affectedElementIds: [],
    },
  ]);
}

function withAssumptionEdited(pos: PlantOperatingStatesAnalysis, uuid: string, edit: AssumptionEdit): PlantOperatingStatesAnalysis {
  return withPosAssumptions(pos, (assumptions) => assumptions.map((assumption) => (assumption.uuid === uuid ? { ...assumption, ...edit } : assumption)));
}

function withAssumptionRemoved(pos: PlantOperatingStatesAnalysis, uuid: string): PlantOperatingStatesAnalysis {
  return withPosAssumptions(pos, (assumptions) => assumptions.filter((assumption) => assumption.uuid !== uuid));
}

export {
  IMPACTS,
  IMPACT_NAMES,
  assumptionClosure,
  assumptionStateId,
  posAssumptions,
  withAssumptionAdded,
  withAssumptionEdited,
  withAssumptionRemoved,
  withPosAssumptions,
};
