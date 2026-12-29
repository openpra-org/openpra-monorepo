import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { createBlankRc } from "../../../../../backends/web-backend/src/rc-workbooks/blank-rc";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { RadiologicalConsequenceAnalysisSchema } from "interfaces-mef-types/zod/rc/radiological-consequence-analysis";
import { rcMetricPresets } from "interfaces-shared-types/rc-workbooks/metrics";
import { rcWithOpenRcMetrics } from "interfaces-shared-types/rc-workbooks/openrc-metrics";
import { RcMetricsCard } from "../rcMetrics";
import { RcWorkbookProvider, type RcWorkbookData } from "../rcWorkbookContext";

it("adds the published metrics that the engine can run, edits them in their rows and keeps the stored metrics that it does not show", () => {
  const blank = createBlankRc("RC metrics test", "analyst");
  const fatality = rcMetricPresets.filter((preset) => preset.key === "qho-early").map((preset) => ({ id: "RCM-01", ...preset.metric }));
  const initial: RadiologicalConsequenceAnalysis = { ...blank, scope: { ...blank.scope, metrics: fatality } };
  let current: RadiologicalConsequenceAnalysis = initial;

  function Harness() {
    const [stored, setRc] = useState(initial);
    const rc = rcWithOpenRcMetrics(stored);
    return <RcWorkbookProvider data={{ rc, cc: {}, nms: [] } as unknown as RcWorkbookData} editable mutateRc={(change) => setRc((previous) => {
      current = change(previous);
      return current;
    })}>
      <RcMetricsCard />
    </RcWorkbookProvider>;
  }

  render(<Harness />);
  expect(screen.queryByRole("table", { name: "Consequence metrics" })).not.toBeInTheDocument();
  expect(within(screen.getByLabelText("Metric to add")).getAllByRole("option").map((option) => option.textContent)).toEqual([
    "30-day dose at the EAB (NEI 18-04 F-C Target)", "96-hour dose by distance (RG 1.242 EPZ size)", "Custom metric",
  ]);

  fireEvent.click(screen.getByRole("button", { name: "Add metric" }));
  const table = screen.getByRole("table", { name: "Consequence metrics" });
  expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Metric", "Receptors", "Exposure window", "Percentiles", "Thresholds (Sv)", ""]);
  expect(within(table).getByDisplayValue("30-day dose at the EAB")).toHaveAttribute("aria-label", "Metric name");
  expect(screen.getByLabelText("Receptors of 30-day dose at the EAB")).toHaveValue("EAB_MAXIMUM");
  expect(screen.getByLabelText("Exposure window of 30-day dose at the EAB")).toHaveValue(30);
  expect(screen.getByLabelText("Exposure window unit of 30-day dose at the EAB")).toHaveValue("days");
  expect(screen.getByLabelText("Percentiles of 30-day dose at the EAB")).toHaveValue("5, 50, 95");
  expect(screen.getByLabelText("Thresholds of 30-day dose at the EAB (Sv)")).toHaveValue("0.001");
  expect(screen.getByRole("option", { name: "30-day dose at the EAB (NEI 18-04 F-C Target)" })).toBeDisabled();

  fireEvent.change(screen.getByLabelText("Metric to add"), { target: { value: "epz" } });
  fireEvent.click(screen.getByRole("button", { name: "Add metric" }));
  expect(screen.getByLabelText("Receptors of 96-hour dose by distance")).toHaveValue("DISTANCE_PROFILE");
  expect(current.scope.metrics?.map((metric) => metric.id)).toEqual(["RCM-01", "RCM-02", "RCM-03"]);

  const percentiles = screen.getByLabelText("Percentiles of 96-hour dose by distance");
  expect(percentiles).toHaveValue("50, 95");
  fireEvent.change(percentiles, { target: { value: "95, 5, 150" } });
  fireEvent.blur(percentiles);
  expect(current.scope.metrics?.[2].statistics.percentiles).toEqual([5, 95]);

  const windowValue = screen.getByLabelText("Exposure window of 96-hour dose by distance");
  expect(windowValue).toHaveValue(96);
  fireEvent.change(windowValue, { target: { value: "48" } });
  fireEvent.blur(windowValue);
  expect(current.scope.metrics?.[2].window).toEqual({ seconds: 172800, start: "RELEASE_ONSET" });
  fireEvent.change(screen.getByLabelText("Exposure window unit of 96-hour dose by distance"), { target: { value: "days" } });
  expect(current.scope.metrics?.[2].window?.seconds).toBe(172800);
  expect(screen.getByLabelText("Exposure window of 96-hour dose by distance")).toHaveValue(2);

  fireEvent.click(screen.getByRole("button", { name: "Remove 96-hour dose by distance" }));
  expect(current.scope.metrics?.map((metric) => metric.name)).toEqual(["Early fatality risk within 1 mile of the EAB", "30-day dose at the EAB"]);
  expect(within(table).queryByDisplayValue("96-hour dose by distance")).not.toBeInTheDocument();
  expect(RadiologicalConsequenceAnalysisSchema.safeParse(current).success).toBe(true);
});
