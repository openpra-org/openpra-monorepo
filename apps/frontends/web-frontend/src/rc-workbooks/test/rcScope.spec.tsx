import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { createBlankRc } from "../../../../../backends/web-backend/src/rc-workbooks/blank-rc";
import { stepsFromMef } from "../rcSelectors";
import { RcWorkbookProvider, type RcWorkbookData } from "../rcWorkbookContext";
import { RcWorkbench } from "../rcWorkbench";
import { rcMetricPresets } from "interfaces-shared-types/rc-workbooks/metrics";

const noChecks = { RCRE: [], RCPA: [], RCME: [], RCAD: [], RCDO: [], RCHE: [], RCEC: [], RCQ: [] };

jest.mock("../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { username: "analyst", roles: [] } }),
}));

it("excludes the steps that no selected metric needs", () => {
  const rc = createBlankRc("RC metric scope test", "analyst");
  rc.scope.metrics = [{ id: "RCM-01", ...rcMetricPresets[0].metric }];
  const steps = stepsFromMef(rc, "preparer", noChecks);
  expect(steps.find((step) => step.id === "health")?.excluded).toBe(true);
  expect(steps.find((step) => step.id === "economics")?.excluded).toBe(true);
  expect(steps.find((step) => step.id === "dispersion")?.excluded).toBeUndefined();
});

it("disables excluded steps and skips them in workbook navigation", () => {
  const rc = createBlankRc("RC scope test", "analyst");
  rc.scope.metrics = [{ id: "RCM-01", ...rcMetricPresets[0].metric }];
  const data = { rc, cc: {}, nms: [] } as unknown as RcWorkbookData;
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: true }) });
  Object.defineProperty(window, "scrollTo", { configurable: true, value: jest.fn() });
  const { container } = render(<MemoryRouter><RcWorkbookProvider data={data} editable mutateRc={jest.fn()}>
    <RcWorkbench data={data} persona="preparer" setPersona={jest.fn()} showPersonaPicker={false} headerMeta={{ projectName: "Test", workbookName: rc.name, workbookVersion: rc.version }} />
  </RcWorkbookProvider></MemoryRouter>);

  const rail = screen.getByRole("complementary", { name: "RC analysis steps" });
  expect(within(rail).getByRole("button", { name: (name) => name.includes("Health Effects") })).toBeDisabled();
  expect(within(rail).getByRole("button", { name: (name) => name.includes("Economic Factors") })).toBeDisabled();
  expect(container.querySelector("[data-screen-label='RC — Scope']")).toBeInTheDocument();
  fireEvent.click(within(rail).getByRole("button", { name: (name) => name.includes("Dosimetry") }));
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
