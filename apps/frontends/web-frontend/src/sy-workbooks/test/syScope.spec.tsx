import { fireEvent, render, screen, within } from "@testing-library/react";
import type { SystemsAnalysis } from "interfaces-mef-types/sy/systems-analysis";
import type { Workbook } from "interfaces-shared-types";
import { ScopeScreen } from "../SyScope";
import type { SyLinkedInputs, SyUpstream } from "../syWorkbookContext";

const PUMP_SYSTEM = "SYS-CCW";
const NEW_SYSTEM = "SYS-NEW";

function workbook(id: string, name: string, elementCode: string): Workbook {
  return {
    id,
    projectId: "project-1",
    elementCode,
    name,
    status: "in-progress",
    version: 3,
    ownerUsername: "ada",
    ownerFullName: "Ada Analyst",
    ownerInitials: "AA",
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-20T10:00:00.000Z",
  };
}

function makeAnalysis(overrides: Partial<SystemsAnalysis> = {}): SystemsAnalysis {
  return {
    plantStage: "PRE_OPERATIONAL",
    systemDefinitions: [
      {
        uuid: PUMP_SYSTEM,
        name: "Component cooling water",
        abbreviation: "CCW",
        description: "Cooling water fails",
        boundaries: [],
        successCriteriaIds: [],
        missionTime: { node: "VALUE" as const, value: { unit: "HOURS" as const, law: { family: "POINT" as const, value: 24 } } },
        modeledComponentsAndFailures: {},
        informationBasis: "as-designed-as-intended",
        implementsSrs: [],
      },
      {
        uuid: NEW_SYSTEM,
        name: "Fire water",
        boundaries: [],
        successCriteriaIds: [],
        missionTime: { node: "VALUE" as const, value: { unit: "HOURS" as const, law: { family: "POINT" as const, value: 24 } } },
        modeledComponentsAndFailures: {},
        informationBasis: "as-designed-as-intended",
        implementsSrs: [],
      },
    ],
    systemLogicModels: [],
    systemBasicEvents: [],
    systemDependencies: [],
    commonCauseFailureGroups: [],
    humanFailureEventIntegrations: [],
    ...overrides,
  } as unknown as SystemsAnalysis;
}

const LINKS: SyLinkedInputs = {
  scName: "",
  posName: "",
  esName: "ES workbook",
  scSystems: [],
  scMissionTimeOptions: [],
  scMissionTimeTable: new Map(),
  posStates: [],
  esSafetyFunctions: [
    { id: "SF-DHR", name: "Core heat removal", supportingSystems: ["Component cooling water (CCW)"] },
    { id: "SF-HPB", name: "Pressure boundary", supportingSystems: ["Shutdown cooling system"] },
  ],
  esInitiatingEvents: [],
};

const UPSTREAM: SyUpstream = {
  options: {
    ES: [workbook("es-1", "ES workbook", "ES")],
    SC: [],
    POS: [workbook("pos-1", "POS workbook", "POS")],
    DA: [workbook("da-1", "DA workbook", "DA")],
    HRA: [],
  },
};

const mockMutateSy = jest.fn();
let mockContext: { sy: SystemsAnalysis; links: SyLinkedInputs | null; editable: boolean; mutateSy: typeof mockMutateSy; upstream: SyUpstream };

jest.mock("../syWorkbookContext", () => ({
  useSyWorkbook: () => mockContext,
}));

function renderScope({ sy = makeAnalysis(), links = null, editable = true, openDrawer = jest.fn(), systemsFocus, onSystemsFocused }: {
  sy?: SystemsAnalysis;
  links?: SyLinkedInputs | null;
  editable?: boolean;
  openDrawer?: jest.Mock;
  systemsFocus?: boolean;
  onSystemsFocused?: jest.Mock;
} = {}): void {
  mockContext = { sy, links, editable, mutateSy: mockMutateSy, upstream: UPSTREAM };
  render(<ScopeScreen openDrawer={openDrawer} systemsFocus={systemsFocus} onSystemsFocused={onSystemsFocused} />);
}

function applyLastMutation(base: SystemsAnalysis): SystemsAnalysis {
  const calls = mockMutateSy.mock.calls;
  const mutator = calls[calls.length - 1]![0] as (draft: SystemsAnalysis) => SystemsAnalysis;
  return mutator(base);
}

describe("SY Scope step", () => {
  beforeEach(() => jest.clearAllMocks());

  it("lists each source element with its workbook, the sections SY reads and an Open link", () => {
    renderScope({ sy: makeAnalysis({ linkedWorkbooks: { ES: "es-1" } }), links: LINKS });

    expect(screen.getAllByRole("table").map((table) => table.getAttribute("aria-label"))).toEqual(["Sources", "Systems in scope"]);
    const sources = screen.getByRole("table", { name: "Sources" });
    const rows = within(sources).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0]?.textContent)).toEqual(["ES", "SC", "POS", "DA", "HR"]);
    expect(within(sources).getByRole("combobox", { name: "ES workbook" })).toHaveValue("es-1");
    expect(within(sources).getByText("Safety functions")).toBeInTheDocument();
    expect(within(sources).getByRole("combobox", { name: "SC workbook" })).toBeDisabled();
    expect(within(sources).getByRole("combobox", { name: "SC workbook" })).toHaveDisplayValue("No SC workbooks in this project");
    expect(within(sources).getAllByRole("link")).toHaveLength(1);
    expect(within(sources).getByRole("link", { name: "Open" })).toHaveAttribute("href", "/es-workbooks/es-1");
  });

  it("names a linked workbook that is not in this project and gives it no Open link", () => {
    renderScope({ sy: makeAnalysis({ linkedWorkbooks: { DA: "da-gone" } }) });

    const sources = screen.getByRole("table", { name: "Sources" });
    expect(within(sources).getByRole("combobox", { name: "DA workbook" })).toHaveDisplayValue("DA workbook not in this project");
    expect(within(sources).queryByRole("link", { name: "Open" })).not.toBeInTheDocument();
  });

  it("links a source workbook for an upstream element", () => {
    const sy = makeAnalysis();
    renderScope({ sy });

    const source = screen.getByRole("combobox", { name: "ES workbook" });
    expect(source).toHaveValue("");
    fireEvent.change(source, { target: { value: "es-1" } });
    expect(applyLastMutation(sy).linkedWorkbooks).toEqual({ ES: "es-1" });
  });

  it("clears a link when Not linked is chosen", () => {
    const sy = makeAnalysis({ linkedWorkbooks: { ES: "es-1", POS: "pos-1" } });
    renderScope({ sy });

    fireEvent.change(screen.getByRole("combobox", { name: "ES workbook" }), { target: { value: "" } });
    expect(applyLastMutation(sy).linkedWorkbooks).toEqual({ POS: "pos-1" });
  });

  it("shows each system's safety functions from the linked ES workbook by plain name", () => {
    renderScope({ links: LINKS });

    const table = screen.getByRole("table", { name: "Systems in scope" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[1]?.textContent)).toEqual(["Core heat removal", "Not recorded"]);
    expect(within(table).queryByText("SF-DHR · Core heat removal")).not.toBeInTheDocument();
  });

  it("opens a system's editor from its Edit button", () => {
    const openDrawer = jest.fn();
    renderScope({ openDrawer });

    fireEvent.click(within(screen.getByRole("table", { name: "Systems in scope" })).getByRole("button", { name: "Edit Fire water" }));
    expect(openDrawer).toHaveBeenCalledWith({ kind: "system", id: NEW_SYSTEM });
  });

  it("adds a system without a mission time and opens its editor", () => {
    const sy = makeAnalysis();
    const openDrawer = jest.fn();
    jest.spyOn(globalThis.crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000010");
    renderScope({ sy, openDrawer });

    fireEvent.click(screen.getByRole("button", { name: "Add system" }));
    expect(applyLastMutation(sy).systemDefinitions).toContainEqual(
      expect.objectContaining({ uuid: "00000000-0000-4000-8000-000000000010", name: "New system", informationBasis: "as-designed-as-intended" }),
    );
    expect(applyLastMutation(sy).systemDefinitions.find((system) => system.name === "New system")).not.toHaveProperty("missionTime");
    expect(openDrawer).toHaveBeenCalledWith({ kind: "system", id: "00000000-0000-4000-8000-000000000010" });
  });

  it("flags a system-level model without a justification", () => {
    renderScope({
      sy: makeAnalysis({
        systemLogicModels: [{
          uuid: "LM-NEW", code: "FT-NEW", name: "Fire water model", systemReference: NEW_SYSTEM, description: "", modelRepresentation: "System-level",
          nonDetailedModelJustification: "", topGate: null, gates: [], leafNodes: [], gateInputs: [], nodePositions: [],
          layout: { viewport: { x: 0, y: 0, zoom: 1 }, mode: "AUTOMATIC", direction: "TOP_TO_BOTTOM" }, implementsSrs: [],
        }],
      }),
    });

    const table = screen.getByRole("table", { name: "Systems in scope" });
    expect(within(table).getByText("System-level model")).toBeInTheDocument();
    expect(within(table).getByText("Justification required")).toBeInTheDocument();
  });

  it("scrolls to and focuses Systems in scope when asked", () => {
    const scrollIntoView = jest.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const onSystemsFocused = jest.fn();
    renderScope({ systemsFocus: true, onSystemsFocused });

    const section = document.getElementById("sy-systems-in-scope");
    expect(section).toHaveTextContent("Systems in scope");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(document.activeElement).toBe(section);
    expect(onSystemsFocused).toHaveBeenCalledTimes(1);
  });

  it("hides editing controls from a reviewer", () => {
    renderScope({ editable: false });

    expect(screen.queryByRole("button", { name: "Add system" })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "ES workbook" })).toBeDisabled();
  });
});
