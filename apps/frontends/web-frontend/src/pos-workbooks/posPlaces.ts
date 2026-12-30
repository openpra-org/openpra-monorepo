type PosTableView =
  | "scope.sources.page"
  | "states.page"
  | "states.assumptions.page"
  | "durations.outages.page"
  | "durations.states.page"
  | "durations.types.page"
  | "uncertainty.inputs.page";

interface PosTablePage {
  view: PosTableView;
  page: number;
}

interface PosPlace {
  stepId: string;
  card: string;
  fields?: readonly string[];
  pages?: readonly PosTablePage[];
  commentOn?: string;
}

const ROWS_PER_PAGE = 10;
const OUTAGE_TYPES_PER_PAGE = 5;

const POS_CARDS = {
  plant: "Plant",
  sources: "Sources of radioactive material",
  states: "Operating states",
  decayHeatCurve: "Decay heat curve",
  assumptions: "Assumptions",
  outageTypes: "Outage types",
  stateHours: "Hours of each state",
  uncertainInputs: "Uncertain inputs",
  conformanceCheck: "Conformance check",
  documents: "Uploaded documents",
  comments: "All review comments",
};

const POS_FIELDS = {
  thermalPower: "Thermal power",
  addSource: "Add source",
  sourceName: (place: number): string => `Name of source ${place}`,
  addState: "Add state",
  keepState: (place: number): string => `Keep state ${place}`,
  stateName: (place: number): string => `Name of state ${place}`,
  stateTemperature: (place: number): string => `Temperature of state ${place}`,
  stateShutdownHours: (place: number): string => `Hours after shutdown of state ${place}`,
  stateDecayHeat: (place: number): string => `Decay heat of state ${place}`,
  stateReason: (place: number): string => `Reason for exclusion of state ${place}`,
  daysAtPower: "Days at power",
  calculateDecayHeat: "Calculate",
  addCurvePoint: "Add point",
  addAssumption: "Add assumption",
  assumption: (place: number): string => `Assumption ${place}`,
  addOutageType: "Add outage type",
  keepOutageType: (place: number): string => `Keep outage type ${place}`,
  outageTypeName: (place: number): string => `Name of outage type ${place}`,
  outagesPerYear: (place: number): string => `Outages per year of type ${place}`,
  outageTypeReason: (place: number): string => `Reason for exclusion of outage type ${place}`,
  stateHours: (state: string, outageType: string): string => `Hours of ${state} in ${outageType}`,
  addInput: "Add input",
  input: (place: number): string => `Input ${place}`,
  inputTarget: (place: number): string => `State or outage type of input ${place}`,
  inputDistribution: (place: number): string => `Distribution of input ${place}`,
  inputParameter: (parameter: string, place: number): string => `${parameter} of input ${place}`,
  capabilityCategory: "Capability category",
  plantStage: "Plant stage",
  otherHazards: "Hazards beyond internal events",
  editDocument: "Edit",
  uploadDocument: "Upload",
  comment: (requirement: string | undefined, isResolved: boolean): string => `${isResolved ? "Resolved" : "Open"} comment${requirement === undefined ? "" : ` on ${requirement}`}`,
  newComment: "Comment",
};

function pageOf(place: number, size = ROWS_PER_PAGE): number {
  return Math.floor((place - 1) / size);
}

function nameOr(name: string, fallback: string): string {
  return name.length > 0 ? name : fallback;
}

export { OUTAGE_TYPES_PER_PAGE, POS_CARDS, POS_FIELDS, ROWS_PER_PAGE, nameOr, pageOf, type PosPlace, type PosTableView };
