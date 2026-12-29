import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
} from "docx";
import type { WorkbookLinkedRevision } from "interfaces-shared-types/workbooks";
import { type RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import type { ConformanceItem } from "./rcViewData";
import { DistributionType } from "interfaces-mef-types/core/events";
import { receptorDistances } from "interfaces-shared-types/rc-workbooks/site-receptors";
import { weatherFileData, weatherMixingHeightRule, weatherModel, weatherTrialCount } from "interfaces-shared-types/rc-workbooks/weather";
import { weatherSeasonalRuleNames, weatherTreatmentNames } from "interfaces-shared-types/rc-workbooks/weather-trials";
import { decayModeNames, groupVelocity, transportCategory, transportSettings, velocityText } from "interfaces-shared-types/rc-workbooks/transport";
import { rcAspectMetrics, rcMetricQuantityLabels, rcMetricReceptorText, rcMetricStatisticsText, rcMetricUnit, rcMetricWindowText } from "interfaces-shared-types/rc-workbooks/metrics";
import { RC_SCOPE_ASPECTS, rcScopeTreatment } from "./rcScope";

function heading(text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel]): Paragraph {
  return new Paragraph({ text, heading: level, spacing: { before: 240, after: 120 }, pageBreakBefore: level === HeadingLevel.HEADING_1 });
}

function para(text: string): Paragraph {
  return new Paragraph({ children: [new TextRun(text)], spacing: { after: 120 } });
}

function bullet(text: string): Paragraph {
  return new Paragraph({ children: [new TextRun(text)], bullet: { level: 0 } });
}

function weatherInputRows(a: RadiologicalConsequenceAnalysis): string[][] {
  const weather = a.meteorologicalData.weatherInputs, model = weatherModel(weather), rule = weatherMixingHeightRule(weather);
  const shown = (value: number | string | undefined): string => (value === undefined ? "Not set" : String(value));
  const rows: string[][] = [["Trial selection", weatherTreatmentNames[model.mode]]];
  if (model.mode === "constant") {
    rows.push(["Wind speed (m/s)", shown(model.constant?.windSpeedMetresPerSecond)], ["Stability class", shown(model.constant?.stabilityClass)], ["Mixing height (m)", shown(model.constant?.mixingHeightMetres)]);
  } else {
    rows.push(["Weather file", shown(weatherFileData(weather) ? weather?.weatherFile?.filename : undefined)]);
    if (model.mode === "fixed_start") rows.push(["Day", shown(model.fixedStart?.day)], ["Period", shown(model.fixedStart?.period)]);
    else rows.push(["Records in each day", shown(model.sampling?.samplesPerDay)], ["Random seed", shown(model.sampling?.randomSeed)]);
    if (rule !== undefined && rule !== "file") rows.push(["Mixing height", weatherSeasonalRuleNames[rule]]);
    if (rule === "seasonal_day_night") rows.push(["Latitude (°)", shown(weather?.settings.latitude)]);
  }
  rows.push(["Weather trials", String(weatherTrialCount(weather))]);
  return rows;
}

function cell(text: string, header: boolean): TableCell {
  return new TableCell({
    children: [new Paragraph({ children: [new TextRun({ text, bold: header, size: 18 })] })],
    shading: header ? { fill: "F0E8FF" } : undefined,
  });
}

function dataTable(headers: string[], rows: string[][]): Table {
  const headerRow = new TableRow({ tableHeader: true, children: headers.map((h) => cell(h, true)) });
  const bodyRows = rows.map((r) => new TableRow({ children: r.map((c) => cell(c, false)) }));
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
    borders: {
      top: { style: BorderStyle.SINGLE, size: 1, color: "D9CEE2" },
      bottom: { style: BorderStyle.SINGLE, size: 1, color: "D9CEE2" },
      left: { style: BorderStyle.SINGLE, size: 1, color: "D9CEE2" },
      right: { style: BorderStyle.SINGLE, size: 1, color: "D9CEE2" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: "EDE6F2" },
      insideVertical: { style: BorderStyle.SINGLE, size: 1, color: "EDE6F2" },
    },
  });
}

function val(v: number | undefined): string {
  return v === undefined ? "n/a" : v.toExponential(1).replace("e", "E");
}

function buildChildren(a: RadiologicalConsequenceAnalysis, final: boolean, conformance: ConformanceItem[]): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  const ccLabel = a.capabilityCategory ?? "N/A";
  const doc = a.documentation;
  const q = a.consequenceQuantification;

  out.push(
    new Paragraph({ children: [new TextRun({ text: a.name, bold: true, size: 48 })], spacing: { after: 60 } }),
    new Paragraph({ children: [new TextRun({ text: "Preliminary Radiological Consequence Analysis", size: 28, color: "4C4452" })], spacing: { after: 120 } }),
    para(`Capability category target: ${ccLabel}.`),
    para(final ? "Status: final — all required items satisfied." : "Status: draft — open items flagged inline."),
  );

  out.push(heading("Executive Summary", HeadingLevel.HEADING_1));
  out.push(para(`This document presents the preliminary Radiological Consequence Analysis (RC) for ${a.name}. It records ${a.releaseCategoryToConsequence.releaseCategoryInputs.length} release categories and ${q.eventSequenceConsequences.length} event sequence families against the ${ccLabel} capability target.`));
  out.push(para(doc.resultsSummary));

  out.push(heading("Introduction", HeadingLevel.HEADING_1));
  out.push(heading("Purpose, Scope & Relationship", HeadingLevel.HEADING_2));
  out.push(para(doc.processDescription));
  out.push(para(doc.inputsDescription));
  out.push(para(doc.praTaskInterfaces));
  out.push(heading("Consequence Metrics", HeadingLevel.HEADING_2));
  const metrics = a.scope.metrics ?? [];
  if (metrics.length) {
    out.push(dataTable(
      ["Metric", "Quantity", "Receptors", "Exposure window", "Protective actions", "Statistics"],
      metrics.map((m) => [m.name.trim() || m.id, `${rcMetricQuantityLabels[m.quantity]}${rcMetricUnit(m) ? ` (${rcMetricUnit(m)})` : ""}`, rcMetricReceptorText(m.receptor),
        rcMetricWindowText(m.window), m.protectiveActionsCredited ? "Credited" : "Not credited", rcMetricStatisticsText(m)]),
    ));
    out.push(dataTable(["Metric", "Criterion or use", "Basis"], metrics.map((m) => [m.name.trim() || m.id, m.criterion, m.basis])));
  } else out.push(para("No consequence metrics are defined."));
  out.push(heading("Evaluation by Aspect", HeadingLevel.HEADING_2));
  out.push(dataTable(
    ["Aspect", "Included?", "Treatment used"],
    RC_SCOPE_ASPECTS.map((aspect) => {
      const neededBy = rcAspectMetrics(a.scope, aspect.subElement);
      return [
        `${aspect.label} (Step ${aspect.step})`,
        neededBy.length ? `Required by ${neededBy.map((m) => m.id).join(", ")}` : "Not set",
        rcScopeTreatment(a, aspect.subElement) || "Not recorded",
      ];
    }),
  ));
  out.push(heading("Quality Assurance & Freeze Date", HeadingLevel.HEADING_2));
  out.push(para(doc.rcqProcess));
  out.push(para(`Model version ${a.version}. Analysis date: ${a.metadata.analysisDate}.`));

  out.push(heading("Assumptions and Limitations", HeadingLevel.HEADING_1));
  out.push(para(doc.rcqLimitations));
  for (const l of a.metadata.limitations) out.push(bullet(l));

  out.push(heading("Release Category to Radiological Consequence", HeadingLevel.HEADING_1));
  out.push(para(doc.rcreProcess));
  out.push(heading("Release Characterization", HeadingLevel.HEADING_2));
  out.push(dataTable(
    ["Category", "Source term", "Important radionuclides", "Warning time"],
    a.releaseCategoryToConsequence.releaseCategoryInputs.map((c) => [
      c.releaseCategory,
      c.sourceTermDefinitionRef ?? "n/a",
      (c.releaseCharacteristics.importantRadionuclides ?? []).join(", "),
      c.releaseCharacteristics.warningTimeDescription ?? "n/a",
    ]),
  ));

  out.push(heading("Receptors", HeadingLevel.HEADING_1));
  out.push(para(doc.rcpaProcess));
  const site = a.protectiveActionParameters.siteAndReceptors;
  out.push(dataTable(["Input", "Value"], [
    ["EAB distance (m)", site?.settings.boundaryDistanceMetres === undefined ? "Not set" : String(site.settings.boundaryDistanceMetres)],
    ["Receptor height above ground (m)", site?.settings.receptorHeightMetres === undefined ? "Not set" : String(site.settings.receptorHeightMetres)],
  ]));
  const distances = receptorDistances(site);
  if (distances.length) out.push(dataTable(["Receptor", "Distance from the release (m)"], distances.map((distance, index) => [String(index + 1), String(distance)])));
  else out.push(para("No receptor distances are defined."));

  out.push(heading("Meteorological Data", HeadingLevel.HEADING_1));
  out.push(para(doc.rcmeProcess));
  out.push(dataTable(["Input", "Value"], weatherInputRows(a)));

  out.push(heading("Atmospheric Transport and Dispersion", HeadingLevel.HEADING_1));
  out.push(para(doc.rcadProcess));
  const dispersionCategories = a.releaseCategoryToConsequence.releaseCategoryInputs.map((category) => ({
    id: category.releaseCategory, source: category.sourceTerm?.values,
    settings: transportSettings(transportCategory(a.atmosphericTransportAndDispersion.transportInputs, category.releaseCategory)),
  }));
  if (dispersionCategories.length) out.push(dataTable(["Release category", "Radioactive decay"], dispersionCategories.map((category) => [category.id, decayModeNames[category.settings.decayMode]])));
  const velocityRows = dispersionCategories.flatMap((category) => {
    const source = category.source;
    return source === undefined ? [] : source.groups.map((group) => [category.id, group.name, velocityText(groupVelocity(source, category.settings, group)) || "Not set"]);
  });
  if (velocityRows.length) out.push(dataTable(["Release category", "Chemical group", "Deposition velocity (m/s)"], velocityRows));
  else out.push(para("No deposition velocities are defined."));

  out.push(heading("Consequence Quantification", HeadingLevel.HEADING_1));
  out.push(heading("Modeling and Simulation Codes", HeadingLevel.HEADING_2));
  out.push(dataTable(
    ["Code", "Benchmark basis"],
    q.consequenceCodesUsed.map((c) => [c.code, c.benchmarkBasis ?? "n/a"]),
  ));

  out.push(heading("Results", HeadingLevel.HEADING_1));
  out.push(para(doc.rcqProcess));
  for (const f of q.eventSequenceConsequences) {
    out.push(heading(`${f.eventSequenceFamily}${f.releaseCategoryReference !== undefined ? ` (bounds ${f.releaseCategoryReference})` : ""}`, HeadingLevel.HEADING_2));
    out.push(dataTable(
      ["Metric", "Mean", "Unit", "90% interval"],
      f.consequenceResults.map((m) => {
        const d = m.uncertaintyDistribution;
        const interval = d !== undefined && d.type === DistributionType.LOGNORMAL
          ? `${val(d.median / d.errorFactor)} to ${val(d.median * d.errorFactor)}`
          : "n/a";
        return [m.metric, val(m.meanValue), m.unit ?? "", interval];
      }),
    ));
  }

  out.push(heading("Conformance summary", HeadingLevel.HEADING_1));
  out.push(dataTable(
    ["SR", "HLR", "Status", "Basis"],
    conformance.map((item) => [item.id, item.hlr, CONFORMANCE_STATUS_LABELS[item.status], item.meta ?? ""]),
  ));

  out.push(heading("References", HeadingLevel.HEADING_1));
  out.push(bullet("Source-term table from the source-term analysis"));
  out.push(bullet("Site emergency plan and notification scheme"));
  out.push(bullet("Evacuation time estimate study"));
  out.push(bullet("Onsite meteorological data record"));
  out.push(bullet("Atmospheric dispersion and deposition records"));
  return out;
}

const CONFORMANCE_STATUS_LABELS: Record<ConformanceItem["status"], string> = { ok: "Step checks pass", warn: "To review", blocked: "Not met" };

function linkedSection(linked: readonly WorkbookLinkedRevision[]): (Paragraph | Table)[] {
  if (linked.length === 0) return [];
  const stamp = new Date().toLocaleString();
  return [
    heading("Linked workbooks", HeadingLevel.HEADING_1),
    new Paragraph({ children: [new TextRun("This draft uses these linked workbooks as they stood when it was made.")], spacing: { after: 120 } }),
    dataTable(["Element", "Workbook", "Revision"], linked.map((entry) => [entry.code, entry.name, entry.revision === undefined ? `Read ${stamp}` : String(entry.revision)])),
  ];
}

async function generateRcReport(rc: RadiologicalConsequenceAnalysis, final: boolean, conformance: ConformanceItem[], linked: readonly WorkbookLinkedRevision[] = []): Promise<void> {
  const doc = new Document({ sections: [{ children: [...buildChildren(rc, final, conformance), ...linkedSection(linked)] }] });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${rc.name} — RC Analysis${final ? "" : " (draft)"}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export { generateRcReport };
