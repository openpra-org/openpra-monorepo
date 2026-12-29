import { useMemo, useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { RcTransportInputs, RcTransportSettings } from "interfaces-mef-types/rc/transport";
import { rcWithLinkedData, type RcLinkedData } from "interfaces-shared-types/rc-workbooks/linked-data";
import { createPublishedRcSeed } from "../../../../../backends/web-backend/src/example-workbooks/seeds/rc-published-inputs-seed";
import { RC_ANALYSIS_HTGR, RC_LINKED_HTGR } from "../../../../../backends/web-backend/src/example-workbooks/seeds/rc-seed-htgr";
import { RcTransportPanel } from "../rcTransport";
import { RcWorkbookProvider, type RcTransportActions, type RcWorkbookData } from "../rcWorkbookContext";

const NEW_FILE = { documentId: "7d1f4c2a-9b3e-4a60-8c5d-2e3f4a5b6c7d", sha256: "b".repeat(64), size: 10, uploadedAt: "2026-12-22T00:00:00.000Z" };
const SEEDED = RC_ANALYSIS_HTGR.atmosphericTransportAndDispersion.transportInputs!.categories;
const NO_LINKS: RcLinkedData = {};

interface Options { rc?: RadiologicalConsequenceAnalysis; linked?: RcLinkedData; editable?: boolean; refuse?: boolean }

function setup(options: Options = {}) {
  const rc = options.rc ?? rcWithLinkedData(RC_ANALYSIS_HTGR, RC_LINKED_HTGR);
  const state: { inputs: RcTransportInputs | undefined } = { inputs: rc.atmosphericTransportAndDispersion.transportInputs };
  const others = (categoryId: string) => (state.inputs?.categories ?? []).filter((category) => category.categoryId !== categoryId);
  const previous = (categoryId: string) => (state.inputs?.categories ?? []).find((category) => category.categoryId === categoryId);
  const save = jest.fn(async (categoryId: string, settings: RcTransportSettings): Promise<RcTransportInputs> => {
    if (options.refuse) throw new Error("The chemical groups of Step 01 changed. Reload the workbook");
    return { revision: (state.inputs?.revision ?? 0) + 1, categories: [...others(categoryId), { ...previous(categoryId), categoryId, settings }] };
  });
  const importFile = jest.fn(async (categoryId: string, file: File): Promise<RcTransportInputs> => {
    const held = previous(categoryId)?.settings;
    const settings: RcTransportSettings = { decayMode: held?.decayMode ?? "parent", groupVelocities: (held?.groupVelocities ?? []).map((entry) => ({ ...entry, velocity: 0.004 })) };
    return { revision: (state.inputs?.revision ?? 0) + 1, categories: [...others(categoryId), { categoryId, settings, deposition: { file: { ...NEW_FILE, filename: file.name } } }] };
  });
  const viewFile = jest.fn(async (_documentId: string): Promise<void> => undefined);
  function Harness() {
    const [data, setData] = useState(() => ({ rc, cc: {}, nms: [] }) as unknown as RcWorkbookData);
    const transport = useMemo<RcTransportActions>(() => {
      const adopt = (next: RcTransportInputs): RcTransportInputs => {
        state.inputs = next;
        setData((current) => ({ ...current, rc: { ...current.rc, atmosphericTransportAndDispersion: { ...current.rc.atmosphericTransportAndDispersion, transportInputs: next } } }));
        return next;
      };
      return { importFile: async (categoryId, file) => adopt(await importFile(categoryId, file)), save: async (categoryId, settings) => adopt(await save(categoryId, settings)), viewFile };
    }, []);
    return <RcWorkbookProvider data={data} editable={options.editable ?? true} mutateRc={jest.fn()} linked={options.linked ?? RC_LINKED_HTGR} transport={transport}><RcTransportPanel /></RcWorkbookProvider>;
  }
  render(<Harness />);
  return { state, save, importFile, viewFile };
}

const choice = (name: string): HTMLElement => screen.getByRole("combobox", { name });
const field = (group: string): HTMLElement => screen.getByRole("spinbutton", { name: `Deposition velocity of ${group}` });
const optionTexts = (name: string): (string | null)[] => within(choice(name)).getAllByRole("option").map((option) => option.textContent);
const rows = (): (string | null)[][] => Array.from(screen.getByRole("table", { name: "Deposition velocities" }).querySelectorAll("tr"))
  .map((row) => Array.from(row.children).map((cell) => cell.querySelector("input")?.value ?? cell.textContent));
const groupNames = (): (string | null)[] => rows().slice(1).map((row) => row[0]);
const fileRow = (): (string | null)[] => Array.from(document.querySelectorAll(".rc-transport__file-info > *")).map((part) => part.textContent);
const fileInput = (): HTMLElement => screen.getByLabelText("Import deposition file");
const question = (): HTMLElement => screen.getByRole("group", { name: "Load the file" });
const velocityOf = (inputs: RcTransportInputs | undefined, categoryId: string, group: string): number | undefined =>
  inputs?.categories.find((category) => category.categoryId === categoryId)?.settings?.groupVelocities.find((entry) => entry.name === group)?.velocity;
function type(group: string, value: string): void {
  fireEvent.change(field(group), { target: { value } });
  fireEvent.blur(field(group));
}
function choose(file: File): void {
  fireEvent.change(fileInput(), { target: { files: [file] } });
}
function withoutVelocities(): RadiologicalConsequenceAnalysis {
  const view = rcWithLinkedData(RC_ANALYSIS_HTGR, RC_LINKED_HTGR);
  return { ...view, atmosphericTransportAndDispersion: { ...view.atmosphericTransportAndDispersion, transportInputs: undefined } };
}

describe("Step 04 atmospheric dispersion", () => {
  it("shows the release category names, the decay option and one velocity for each chemical group on one card", () => {
    setup();
    expect(optionTexts("Release category")).toEqual(["RC-1 · Unfiltered release, isolation failed", "RC-2 · Delayed filtered release", "RC-3 · Intact building, design leakage"]);
    expect(choice("Release category")).toHaveValue("RC-1");
    expect(optionTexts("Radioactive decay")).toEqual(["Parent nuclides only", "Parent and daughter nuclides"]);
    expect(choice("Radioactive decay")).toHaveValue("parent");
    expect(rows()).toEqual([["Chemical group", "Deposition velocity (m/s)"], ["Xe-133", "0"], ["Kr-85", "0"], ["H-3", "0"], ["I-131", "0.003"], ["Cs-137", "0.003"], ["Cs-134", "0.003"],
      ["Ag-110m", "0.003"], ["Te-132", "0.003"], ["Sb-127", "0.003"], ["Sr-90", "0.003"]]);
    expect(screen.queryByRole("spinbutton", { name: "Deposition velocity of Xe-133" })).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: "Deposition velocity of Kr-85" })).not.toBeInTheDocument();
    expect(field("H-3")).toHaveValue(0);
    expect(screen.getByText("1–10 of 17 groups")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous groups" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next groups" }));
    expect(groupNames()).toEqual(["Ba-140", "Ru-103", "Ru-106", "Ce-144", "La-140", "Pu-239", "Pu-241"]);
    expect(screen.getByText("11–17 of 17 groups")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next groups" })).toBeDisabled();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.queryAllByRole("heading")).toEqual([]);
    expect(fileRow()).toEqual([]);
    expect(screen.getByRole("button", { name: "Import file" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "View file" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save transport inputs" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("saves a typed velocity when the cursor leaves the field and puts back a value that the limits do not allow", async () => {
    const { save, state } = setup();
    type("I-131", "0.01");
    await waitFor(() => expect(velocityOf(state.inputs, "RC-1", "I-131")).toBe(0.01));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith("RC-1", { decayMode: "parent", groupVelocities: SEEDED[0].settings!.groupVelocities.map((entry) => entry.name === "I-131" ? { ...entry, velocity: 0.01 } : entry) });
    type("I-131", "11");
    expect(field("I-131")).toHaveValue(0.01);
    type("I-131", "-1");
    expect(field("I-131")).toHaveValue(0.01);
    type("Cs-137", "0.0030");
    expect(field("Cs-137")).toHaveValue(0.003);
    expect(save).toHaveBeenCalledTimes(1);
    type("I-131", "");
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith("RC-1", { decayMode: "parent", groupVelocities: SEEDED[0].settings!.groupVelocities.filter((entry) => entry.name !== "I-131") });
    expect(field("I-131")).toHaveValue(null);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("saves the decay option of the release category that the user selects", async () => {
    const { save } = setup();
    fireEvent.change(choice("Release category"), { target: { value: "RC-2" } });
    expect(groupNames()).toEqual(["Xe-133", "Kr-85", "H-3", "I-131", "Cs-137", "Cs-134", "Ag-110m"]);
    expect(screen.queryByRole("button", { name: "Next groups" })).not.toBeInTheDocument();
    fireEvent.change(choice("Radioactive decay"), { target: { value: "ingrowth" } });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenLastCalledWith("RC-2", { decayMode: "ingrowth", groupVelocities: SEEDED[1].settings!.groupVelocities });
    expect(choice("Radioactive decay")).toHaveValue("ingrowth");
    fireEvent.change(choice("Release category"), { target: { value: "RC-1" } });
    expect(choice("Radioactive decay")).toHaveValue("parent");
    fireEvent.change(choice("Release category"), { target: { value: "RC-2" } });
    expect(choice("Radioactive decay")).toHaveValue("ingrowth");
  });

  it("asks before a file replaces the velocities and loads the file only on the tick", async () => {
    const rc = createPublishedRcSeed();
    const held = rc.atmosphericTransportAndDispersion.transportInputs!.categories[0];
    const { importFile, viewFile } = setup({ rc, linked: NO_LINKS });
    expect(optionTexts("Release category")).toEqual([held.categoryId]);
    expect(fileRow()).toEqual(["Deposition file", "MelMACCS-published-source-term.inp"]);
    expect(rows().slice(0, 3)).toEqual([["Chemical group", "Deposition velocity (m/s)"], ["Xe", "0"], ["Cs", "0.01560337"]]);
    expect(screen.queryByRole("button", { name: "Next groups" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View file" }));
    expect(viewFile).toHaveBeenCalledWith(held.deposition!.file.documentId);
    const file = new File(["deposition"], "new-deposition.inp", { type: "text/plain" });
    choose(file);
    expect(question()).toHaveTextContent("Load the file and replace the 9 velocities?");
    expect(screen.queryByRole("button", { name: "Replace file" })).not.toBeInTheDocument();
    fireEvent.click(within(question()).getByRole("button", { name: "Do not load the file" }));
    expect(screen.queryByRole("group", { name: "Load the file" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Replace file" })).toHaveFocus();
    expect(importFile).not.toHaveBeenCalled();
    choose(file);
    fireEvent.click(within(question()).getByRole("button", { name: "Load the file" }));
    await waitFor(() => expect(fileRow()).toEqual(["Deposition file", "new-deposition.inp"]));
    expect(importFile).toHaveBeenCalledTimes(1);
    expect(importFile).toHaveBeenCalledWith(held.categoryId, file);
    expect(rows().slice(1, 3)).toEqual([["Xe", "0"], ["Cs", "0.004"]]);
    expect(choice("Radioactive decay")).toHaveValue("parent");
    expect(screen.getByRole("button", { name: "Replace file" })).toBeEnabled();
  });

  it("loads a file at once when no velocity is typed and shows the reason when the file is refused", async () => {
    const { importFile } = setup({ rc: withoutVelocities() });
    expect(field("H-3")).toHaveValue(null);
    expect(rows().slice(1, 4)).toEqual([["Xe-133", "0"], ["Kr-85", "0"], ["H-3", ""]]);
    importFile.mockRejectedValueOnce(new Error("The chemical groups of the file differ from the chemical groups of Step 01"));
    const file = new File(["deposition"], "other-groups.inp", { type: "text/plain" });
    choose(file);
    expect(screen.queryByRole("group", { name: "Load the file" })).not.toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("The chemical groups of the file differ from the chemical groups of Step 01");
    expect(importFile).toHaveBeenCalledWith("RC-1", file);
    expect(fileRow()).toEqual([]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Import file" })).toBeEnabled());
  });

  it("puts the saved velocity back when the save is refused", async () => {
    const { save } = setup({ refuse: true });
    type("I-131", "0.01");
    expect(await screen.findByRole("alert")).toHaveTextContent("The chemical groups of Step 01 changed. Reload the workbook");
    await waitFor(() => expect(field("I-131")).toHaveValue(0.003));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("shows the values to a viewer with no edit control", () => {
    setup({ rc: createPublishedRcSeed(), linked: NO_LINKS, editable: false });
    expect(choice("Release category")).toBeEnabled();
    expect(choice("Radioactive decay")).toBeDisabled();
    expect(field("Cs")).toBeDisabled();
    expect(field("Cs")).toHaveValue(0.01560337);
    expect(fileRow()).toEqual(["Deposition file", "MelMACCS-published-source-term.inp"]);
    expect(screen.queryByRole("button", { name: "Replace file" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Import deposition file")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View file" })).toBeEnabled();
  });

  it("shows empty choices and no row when the workbook has no release category", () => {
    const seed = createPublishedRcSeed();
    const rc: RadiologicalConsequenceAnalysis = { ...seed, releaseCategoryToConsequence: { ...seed.releaseCategoryToConsequence, releaseCategoryInputs: [] },
      atmosphericTransportAndDispersion: { ...seed.atmosphericTransportAndDispersion, transportInputs: undefined } };
    setup({ rc, linked: NO_LINKS });
    expect(choice("Release category")).toBeDisabled();
    expect(choice("Radioactive decay")).toBeDisabled();
    expect(within(choice("Radioactive decay")).queryAllByRole("option")).toEqual([]);
    expect(rows()).toEqual([["Chemical group", "Deposition velocity (m/s)"]]);
    expect(fileRow()).toEqual([]);
    expect(screen.getByRole("button", { name: "Import file" })).toBeDisabled();
  });
});
