import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { createBlankRc } from "../../../../../backends/web-backend/src/rc-workbooks/blank-rc";
import { stepsFromMef } from "../rcSelectors";
import { RcWorkbookProvider, type RcWorkbookData } from "../rcWorkbookContext";
import { RcWorkbench } from "../rcWorkbench";
import { rcMetricPresets } from "interfaces-shared-types/rc-workbooks/metrics";

const noChecks = { RCRE: [], RCPA: [], RCME: [], RCAD: [], RCQ: [] };

jest.mock("../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { username: "analyst", roles: [] } }),
}));

it("has eight steps and no step for doses, health effects, costs or the handoff", () => {
  const rc = createBlankRc("RC metric scope test", "analyst");
  rc.scope.metrics = [{ id: "RCM-01", ...rcMetricPresets[0].metric }];
  const steps = stepsFromMef(rc, "preparer", noChecks);
  expect(steps.map((step) => `${step.num} ${step.id}`)).toEqual([
    "01 scope", "02 protective", "03 weather", "04 dispersion", "05 quantify", "06 draft", "07 review", "08 approval",
  ]);
});

it("goes from the dispersion step to the quantification step", () => {
  const rc = createBlankRc("RC scope test", "analyst");
  rc.scope.metrics = [{ id: "RCM-01", ...rcMetricPresets[0].metric }];
  const data = { rc, cc: {}, nms: [] } as unknown as RcWorkbookData;
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: true }) });
  Object.defineProperty(window, "scrollTo", { configurable: true, value: jest.fn() });
  const { container } = render(<MemoryRouter><RcWorkbookProvider data={data} editable mutateRc={jest.fn()}>
    <RcWorkbench data={data} persona="preparer" setPersona={jest.fn()} showPersonaPicker={false} headerMeta={{ projectName: "Test", workbookName: rc.name, workbookVersion: rc.version }} />
  </RcWorkbookProvider></MemoryRouter>);

  const rail = screen.getByRole("complementary", { name: "RC analysis steps" });
  expect(within(rail).queryByRole("button", { name: (name) => name.includes("Health Effects") })).not.toBeInTheDocument();
  expect(within(rail).queryByRole("button", { name: (name) => name.includes("Economic Factors") })).not.toBeInTheDocument();
  expect(within(rail).queryByRole("button", { name: (name) => name.includes("Technical Element Handoff") })).not.toBeInTheDocument();
  expect(container.querySelector("[data-screen-label='RC — Scope']")).toBeInTheDocument();
  fireEvent.click(within(rail).getByRole("button", { name: (name) => name.includes("Atmospheric Dispersion") }));
  expect(screen.getByRole("button", { name: (name) => name.includes("Next: Quantification") })).toBeInTheDocument();
});

it("collapses and restores the RC steps and conformance panels independently", () => {
  const rc = createBlankRc("RC layout test", "analyst");
  const data = { rc, cc: {}, nms: [] } as unknown as RcWorkbookData;
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false }) });
  const { container } = render(<MemoryRouter><RcWorkbookProvider data={data} editable mutateRc={jest.fn()}>
    <RcWorkbench data={data} persona="preparer" setPersona={jest.fn()} showPersonaPicker={false} headerMeta={{ projectName: "Test", workbookName: rc.name, workbookVersion: rc.version }} />
  </RcWorkbookProvider></MemoryRouter>);

  const shell = container.querySelector(".posw__shell");
  expect(shell).toHaveClass("posw__shell--dock-closed");
  fireEvent.click(screen.getByRole("button", { name: "Show conformance" }));
  expect(shell).not.toHaveClass("posw__shell--dock-closed");
  expect(screen.getByRole("complementary", { name: "RC analysis steps" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Hide steps" }));
  expect(shell).toHaveClass("posw__shell--rail-closed");
  expect(screen.queryByRole("complementary", { name: "RC analysis steps" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Hide checklist" }));
  expect(shell).toHaveClass("posw__shell--rail-closed", "posw__shell--dock-closed");
  expect(screen.getByRole("main", { name: "Step content" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Show steps" }));
  expect(shell).not.toHaveClass("posw__shell--rail-closed");
  expect(screen.getByRole("complementary", { name: "RC analysis steps" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show conformance" }));
  expect(shell).not.toHaveClass("posw__shell--dock-closed");
  expect(container.querySelector(".posw__mobile-scrim")).not.toBeInTheDocument();
});
