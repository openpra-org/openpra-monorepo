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
import { POS_SR_CATALOG, type PlantOperatingStatesAnalysis, type PosOutageType } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { familyText } from "../newly-developed-methods/shared/uncertainText";
import { assumptionClosure, posAssumptions } from "./posAssumptions";
import { barrierText, openBarriers } from "./posBarriers";
import { posConformance } from "./posConformance";
import { decayHeatMethod, decayHeatMw, isAtPower } from "./posDecayHeat";
import { OPERATING_MODE_NAMES, reasonsNotKept, stateTemperature, temperatureUnit } from "./posOperatingStates";
import { hoursPerOutage, outageHoursPerYear, restOfYearState, stateYears, withOutageTypes, yearValueText } from "./posOutageTypes";
import { SOURCE_LOCATION_NAMES, radioactiveSources } from "./posRadioactiveSources";
import { stateLabel } from "./posSelectors";
import { INPUT_NAMES, PARAMETER_NAMES, inputTarget, parameterText, rangedInputs } from "./posUncertainInputs";
import { valueRangeText } from "./posValueRange";

function heading(text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel]): Paragraph {
  return new Paragraph({
    text,
    heading: level,
    spacing: { before: 240, after: 120 },
    pageBreakBefore: level === HeadingLevel.HEADING_1,
  });
}

function para(text: string): Paragraph {
  return new Paragraph({ children: [new TextRun(text)], spacing: { after: 120 } });
}

function bullet(text: string): Paragraph {
  return new Paragraph({ children: [new TextRun(text)], bullet: { level: 0 } });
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

const OUTAGE_TYPES_PER_TABLE = 5;

function outageTypeGroups(types: PosOutageType[]): PosOutageType[][] {
  const count = Math.max(1, Math.ceil(types.length / OUTAGE_TYPES_PER_TABLE));
  return Array.from({ length: count }, (_, index) => types.slice(index * OUTAGE_TYPES_PER_TABLE, (index + 1) * OUTAGE_TYPES_PER_TABLE));
}

function uncertainInputRows(pos: PlantOperatingStatesAnalysis): string[][] {
  return rangedInputs(pos).flatMap((input) => {
    const { kind, distribution } = input;
    const target = inputTarget(pos, input);
    if (kind === undefined || distribution === undefined || target?.mean === undefined) return [];
    return [[INPUT_NAMES[kind], target.name, yearValueText(target.mean), familyText(distribution.family), `${PARAMETER_NAMES[distribution.family]} ${parameterText(distribution)}`]];
  });
}

function buildChildren(pos: PlantOperatingStatesAnalysis, final: boolean): (Paragraph | Table)[] {
  const a = withOutageTypes(pos, []);
  const types = a.outageTypes ?? [];
  const rest = restOfYearState(a)?.uuid;
  const years = stateYears(a);
  const out: (Paragraph | Table)[] = [];
  const stageLabel = a.plantStage === "PRE_OPERATIONAL" ? "Pre-operational" : "Operational";
  const ccLabel = a.capabilityCategory ?? "N/A";
  const unit = temperatureUnit(a);
  const typedHeat = decayHeatMethod(a) === "TYPED";
  const reasons = reasonsNotKept(a);
  const notKept = a.plantOperatingStates.filter((state) => reasons.has(state.uuid));

  out.push(
    new Paragraph({
      children: [new TextRun({ text: `${a.name} — ${stageLabel} PRA Model`, bold: true, size: 48 })],
      spacing: { after: 60 },
    }),
    new Paragraph({
      children: [new TextRun({ text: "Preliminary Plant Operating State Analysis", size: 28, color: "4C4452" })],
      spacing: { after: 120 },
    }),
    para(`Capability category target: ${ccLabel}.`),
    para(final ? "Status: final — all required items satisfied." : "Status: draft — open items flagged inline."),
  );

  out.push(heading("Executive summary", HeadingLevel.HEADING_1));
  out.push(
    para(
      `This document presents the preliminary Plant Operating State (POS) analysis for ${a.name}, prepared during the ${stageLabel.toLowerCase()} stage to support the design certification submittal. ${a.plantOperatingStates.length} plant operating states and ${types.length} outage types have been defined, characterised, and reviewed for completeness against the ${ccLabel} capability target.`,
    ),
  );

  out.push(heading("Introduction", HeadingLevel.HEADING_1));
  out.push(heading("Purpose", HeadingLevel.HEADING_2));
  out.push(para(a.documentation.processDescription));
  out.push(heading("Scope", HeadingLevel.HEADING_2));
  out.push(
    dataTable(["Reactor type", "Thermal power"], [[a.metadata.plantIdentity?.reactorType ?? "", a.metadata.plantIdentity?.thermalPower ?? ""]]),
    para(""),
    dataTable(["Source of radioactive material", "Location", "Barriers"], radioactiveSources(a).map((source) => [source.name, SOURCE_LOCATION_NAMES[source.location], barrierText(source.barriers)])),
  );
  out.push(heading("Relationship to other documents", HeadingLevel.HEADING_2));
  out.push(para(a.documentation.praTaskInterfaces));
  out.push(heading("Document layout", HeadingLevel.HEADING_2));
  out.push(para("This report follows the OpenPRA POS template: operating states, screening, outage types, hours of each state, decay heat, and references."));
  out.push(heading("Quality assurance", HeadingLevel.HEADING_2));
  out.push(para(a.plantRepresentationAccuracy.basis));

  out.push(heading("Assumptions and limitations", HeadingLevel.HEADING_1));
  out.push(para("Pre-operational assumptions logged with planned closure actions:"));
  for (const pa of posAssumptions(a)) {
    out.push(bullet(`${pa.description} (risk impact: ${pa.riskImpact}). Closure: ${assumptionClosure(pa)}`));
  }
  out.push(heading("Sources of model uncertainty", HeadingLevel.HEADING_2));
  out.push(
    dataTable(
      ["Input", "State or outage type", "Mean", "Distribution", "Parameter"],
      uncertainInputRows(a),
    ),
  );

  out.push(heading("Plant operating states", HeadingLevel.HEADING_1));
  out.push(
    dataTable(
      ["State", "Mode", `Temperature (${unit})`, "Open barriers"],
      a.plantOperatingStates.map((s) => [stateLabel(s.name), OPERATING_MODE_NAMES[s.operatingMode], valueRangeText(stateTemperature(s, unit)), barrierText(openBarriers(s)) || "None"]),
    ),
  );

  out.push(heading("Screening plant operating states", HeadingLevel.HEADING_1));
  out.push(
    dataTable(
      ["State not kept", "Reason for exclusion"],
      notKept.map((state) => [stateLabel(state.name), reasons.get(state.uuid) ?? ""]),
    ),
  );

  out.push(heading("Durations", HeadingLevel.HEADING_1));
  out.push(heading("Outage types", HeadingLevel.HEADING_2));
  out.push(
    dataTable(
      ["Kept", "Outage type", "Outages per year", "Hours per outage", "Hours per year", "Reason for exclusion"],
      types.map((type) => [
        type.retained ? "Yes" : "No",
        type.name,
        yearValueText(type.outagesPerYear ?? 0),
        yearValueText(hoursPerOutage(a, type)),
        yearValueText(outageHoursPerYear(a, type)),
        type.retained ? "" : type.justification,
      ]),
    ),
  );
  out.push(heading("Hours of each state", HeadingLevel.HEADING_2));
  outageTypeGroups(types).forEach((group, index, groups) => {
    const last = index === groups.length - 1;
    out.push(
      dataTable(
        ["State", ...group.map((type) => type.name), ...(last ? ["Hours per year", "Entries per year"] : [])],
        a.plantOperatingStates.map((state) => {
          const year = years.get(state.uuid) ?? { hours: 0, entries: 0 };
          const isRest = state.uuid === rest;
          const inOutage = group.map((type) => type.stateHours.find(({ posId }) => posId === state.uuid)?.hours);
          return [
            stateLabel(state.name),
            ...inOutage.map((value) => (isRest ? "—" : value === undefined ? "" : yearValueText(value))),
            ...(last ? [yearValueText(year.hours), isRest ? "—" : yearValueText(year.entries)] : []),
          ];
        }),
      ),
      para(""),
    );
  });
  out.push(heading("Decay heat levels", HeadingLevel.HEADING_2));
  out.push(
    dataTable(
      typedHeat ? ["State", "Decay heat (MW)"] : ["State", "Hours after shutdown", "Decay heat (MW)"],
      a.plantOperatingStates.filter((state) => !isAtPower(state)).map((state) => {
        const heat = String(decayHeatMw(a, state) ?? "");
        return typedHeat ? [stateLabel(state.name), heat] : [stateLabel(state.name), String(state.meanTimeAfterShutdownHours ?? ""), heat];
      }),
    ),
  );

  out.push(heading("Conformance summary", HeadingLevel.HEADING_1));
  out.push(
    dataTable(
      ["SR", "HLR", "Category", "Status", "Evidence"],
      posConformance(a).requirements.map(({ code, isMet, evidence }) => [code, POS_SR_CATALOG[code].hlr, a.capabilityCategory, isMet ? "Met" : "Not met", evidence]),
    ),
  );

  out.push(heading("References", HeadingLevel.HEADING_1));
  for (const d of a.exampleDocuments ?? []) {
    out.push(bullet(d.citation ?? `${d.name}, ${d.sizeLabel} ${d.uploadedLabel}`));
  }

  return out;
}

interface TocEntry {
  title: string;
  indent: 0 | 1;
  page: number;
}

const LINES_PER_PAGE = 38;

function paraLines(text: string | undefined): number {
  if (text === undefined || text.length === 0) return 1;
  return Math.max(1, Math.ceil(text.length / 90));
}

function tableLines(rowCount: number): number {
  return 1 + Math.max(1, rowCount);
}

function computePosReportToc(pos: PlantOperatingStatesAnalysis): TocEntry[] {
  const shown = withOutageTypes(pos, []);
  const types = shown.outageTypes ?? [];
  const sections: { title: string; indent: 0 | 1; lines: number }[] = [
    { title: "Executive summary", indent: 0, lines: 3 },

    { title: "Introduction", indent: 0, lines: 1 },
    { title: "Purpose", indent: 1, lines: paraLines(pos.documentation.processDescription) },
    { title: "Scope", indent: 1, lines: tableLines(1) + paraLines("") + tableLines(radioactiveSources(pos).length) },
    { title: "Relationship to other documents", indent: 1, lines: paraLines(pos.documentation.praTaskInterfaces) },
    { title: "Document layout", indent: 1, lines: 3 },
    { title: "Quality assurance", indent: 1, lines: paraLines(pos.plantRepresentationAccuracy.basis) },

    { title: "Assumptions and limitations", indent: 0, lines: 1 + Math.max(1, posAssumptions(pos).length) },
    { title: "Sources of model uncertainty", indent: 1, lines: tableLines(rangedInputs(shown).length) },

    { title: "Plant operating states", indent: 0, lines: tableLines(pos.plantOperatingStates.length) },

    { title: "Screening plant operating states", indent: 0, lines: tableLines(reasonsNotKept(pos).size) },

    { title: "Durations", indent: 0, lines: 1 },
    { title: "Outage types", indent: 1, lines: tableLines(types.length) },
    { title: "Hours of each state", indent: 1, lines: outageTypeGroups(types).length * tableLines(pos.plantOperatingStates.length) },
    { title: "Decay heat levels", indent: 1, lines: tableLines(pos.plantOperatingStates.filter((state) => !isAtPower(state)).length) },

    { title: "Conformance summary", indent: 0, lines: tableLines(posConformance(pos).requirements.length) },

    { title: "References", indent: 0, lines: 5 },
  ];

  const COVER_AND_TOC_PAGES = 1;
  const out: TocEntry[] = [];
  let page = COVER_AND_TOC_PAGES + 1;
  let cursorInPage = 0;
  let first = true;
  for (const s of sections) {
    if (s.indent === 0) {
      if (!first) {
        page += 1;
        cursorInPage = 0;
      }
      first = false;
    } else if (cursorInPage >= LINES_PER_PAGE) {
      page += 1;
      cursorInPage = 0;
    }
    out.push({ title: s.title, indent: s.indent, page });
    cursorInPage += s.lines;
  }
  return out;
}

async function generatePosReport(pos: PlantOperatingStatesAnalysis, final: boolean): Promise<void> {
  const doc = new Document({
    sections: [{ children: buildChildren(pos, final) }],
  });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${pos.name} — POS Analysis${final ? "" : " (draft)"}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export { generatePosReport, computePosReportToc, type TocEntry };
