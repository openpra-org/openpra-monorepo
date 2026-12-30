import { JSX, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import type { DaOutage } from "interfaces-mef-types/da/data-analysis";
import type { PlantOperatingStatesAnalysis, PosOutageType } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { POS_ANALYSIS } from "../../../../../backends/web-backend/src/example-workbooks/seeds/pos-seed";
import { daOutages, withDaLink, type PosDaOutage } from "../posDaLinks";
import { withStateHours } from "../posOutageTypes";
import { DurationsScreen } from "../posScreens";
import { PosWorkbookProvider, type PosWorkbookData } from "../posWorkbookContext";
import type { Mutator } from "../useMefPatch";

const [STATE, OTHER_STATE] = POS_ANALYSIS.plantOperatingStates.filter((state) => state.operatingMode !== "POWER");
const LINKED: PosOutageType = {
  uuid: "OT-1",
  name: "Refueling outage",
  outagesPerYear: 0.5,
  outageSource: { workbookId: "da-1", outageId: "OUT-1" },
  stateHours: [{ posId: STATE.uuid, hours: 100, valueFrom: "DA" }],
  retained: true,
  justification: "",
};

function outage(fields: Partial<DaOutage> & Pick<DaOutage, "id">): DaOutage {
  return { evolution: "Refueling outage", outageType: "REFUELING", stateId: STATE.uuid, hours: 720, perYear: 0.5, basis: "PLANNED_SCHEDULE", ...fields };
}

function withType(type: PosOutageType): PlantOperatingStatesAnalysis {
  return { ...POS_ANALYSIS, outageTypes: [type] };
}

let latest: PlantOperatingStatesAnalysis = POS_ANALYSIS;

function Harness({ pos, outages }: { pos: PlantOperatingStatesAnalysis; outages: PosDaOutage[] }): JSX.Element {
  const [data, setData] = useState<PosWorkbookData>({ pos, daOutages: outages });
  const patch = (mutator: Mutator): void => setData((previous) => {
    latest = withStateHours(mutator(previous.pos), outages);
    return { ...previous, pos: latest };
  });
  return (
    <PosWorkbookProvider data={data}>
      <DurationsScreen ccId="cc-ii" setCcId={jest.fn()} stage="pre_operational" setStage={jest.fn()} onAction={jest.fn()} canEdit={true} mefPatch={patch} mefPatchDebounced={patch} />
    </PosWorkbookProvider>
  );
}

function hoursBox(): HTMLElement {
  return screen.getByRole("textbox", { name: `Hours of ${STATE.name} in Refueling outage` });
}

describe("POS links to DA outages", () => {
  it("groups the DA records of one outage and skips the records that DA takes from POS", () => {
    const outages = daOutages("da-1", [
      outage({ id: "OUT-1" }),
      outage({ id: "OUT-2", stateId: OTHER_STATE.uuid, hours: 120 }),
      outage({ id: "OUT-3", hours: 24 }),
      outage({ id: "OUT-4", hours: 48, perYear: 2 }),
      outage({ id: "OUT-5", hours: 48, valueFrom: "POS" }),
    ]);
    expect(outages.map(({ label, recordIds, outagesPerYear }) => [label, recordIds, outagesPerYear])).toEqual([
      ["Refueling outage, 0.5 per year", ["OUT-1", "OUT-2", "OUT-3"], 0.5],
      ["Refueling outage, 2 per year", ["OUT-4"], 2],
    ]);
    expect([...outages[0].hoursByState]).toEqual([[STATE.uuid, 744], [OTHER_STATE.uuid, 120]]);
  });

  it("takes an outage type from DA and goes back to typed values", () => {
    render(<Harness pos={withType({ ...LINKED, name: "New", outagesPerYear: undefined, outageSource: undefined, stateHours: [] })} outages={daOutages("da-1", [outage({ id: "OUT-1" })])} />);
    const source = screen.getByRole("combobox", { name: "Source of outage type 1" });

    fireEvent.change(source, { target: { value: "DA" } });
    expect(latest.outageTypes).toEqual([{ ...LINKED, stateHours: [{ posId: STATE.uuid, hours: 720, valueFrom: "DA" }] }]);
    expect(latest.plantOperatingStates.find((state) => state.uuid === STATE.uuid)).toMatchObject({ meanDurationHours: 360, meanEntryFrequency: 0.5, outageSource: { workbookId: "da-1" } });
    expect(screen.queryByRole("textbox", { name: "Outages per year of type 1" })).toBeNull();

    fireEvent.change(source, { target: { value: "TYPED" } });
    expect(latest.outageTypes?.[0].outageSource).toBeUndefined();
    expect(latest.plantOperatingStates.find((state) => state.uuid === STATE.uuid)?.outageSource).toBeUndefined();
    expect(hoursBox()).toHaveValue("720");
  });

  it("reads a changed DA outage", () => {
    render(<Harness pos={withType(LINKED)} outages={daOutages("da-1", [outage({ id: "OUT-1", hours: 200 })])} />);
    expect(screen.getAllByText("200")).toHaveLength(2);
    expect(screen.getAllByText("100").length).toBeGreaterThan(0);
  });

  it("keeps the values as typed values when the DA link goes", () => {
    const [type] = withDaLink(withType(LINKED), "").outageTypes ?? [];
    expect(type.outageSource).toBeUndefined();
    expect(type.stateHours).toEqual([{ posId: STATE.uuid, hours: 100 }]);
  });
});
