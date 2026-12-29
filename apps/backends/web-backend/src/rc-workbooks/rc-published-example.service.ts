import { Injectable } from "@nestjs/common";
import type { RadiologicalConsequenceAnalysis } from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { RadiologicalConsequenceAnalysisSchema } from "interfaces-mef-types/zod/rc/radiological-consequence-analysis";
import { RC_PUBLISHED_FILES, publishedRcFileMetadata, readRcPublishedFile } from "../example-workbooks/seeds/rc-published-inputs-seed";
import { RcDocumentsService } from "./rc-documents.service";

type Actor = { username: string };

/** Materialize originals inside the receiving workbook; example templates never point at another workbook's storage. */
@Injectable()
export class RcPublishedExampleService {
  constructor(private readonly documents: RcDocumentsService) {}
  async prepare(workbookId: string, template: RadiologicalConsequenceAnalysis, revision: number, actor: Actor) {
    const created: string[] = [], replacements = new Map<string, { documentId: string; uploadedAt: string }>();
    try {
      const templateJson = JSON.stringify(template);
      const depositionIds = (template.atmosphericTransportAndDispersion.transportInputs?.categories ?? []).flatMap(category => category.deposition ? [category.deposition.file.documentId] : []);
      for (const asset of RC_PUBLISHED_FILES) {
        const metadata = publishedRcFileMetadata(asset.filename);
        if (!templateJson.includes(metadata.documentId)) continue;
        const bytes = readRcPublishedFile(asset.filename);
        const entry = await this.documents.upload(workbookId, { buffer: bytes, originalName: asset.filename, mimeType: "text/plain", size: bytes.length }, actor,
          asset.kind === "source", asset.kind === "site", asset.kind === "weather", depositionIds.includes(metadata.documentId));
        created.push(entry.documentId); replacements.set(metadata.documentId, { documentId: entry.documentId, uploadedAt: entry.uploadedAt });
      }
      const replace = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(replace);
        if (!value || typeof value !== "object") return value;
        const record = value as Record<string, unknown>, mapped = replacements.get(String(record.documentId));
        return Object.fromEntries(Object.entries({ ...record, ...mapped }).map(([key, child]) => [key, replace(child)]));
      };
      const mef = replace(template) as RadiologicalConsequenceAnalysis;
      mef.releaseCategoryToConsequence.releaseCategoryInputs.forEach(c => { if (c.sourceTerm) c.sourceTerm.revision = revision; });
      const site = mef.protectiveActionParameters.siteAndReceptors, weather = mef.meteorologicalData.weatherInputs, transport = mef.atmosphericTransportAndDispersion.transportInputs;
      if (site) site.revision = revision; if (weather) weather.revision = revision; if (transport) transport.revision = revision;
      return { mef: RadiologicalConsequenceAnalysisSchema.parse(mef), created };
    } catch (error) { await this.rollback(workbookId, created); throw error; }
  }
  async rollback(workbookId: string, documentIds: string[]) {
    // Removal checks both current and previous MEF references before deleting an artifact.
    await Promise.allSettled(documentIds.map(id => this.documents.discardUnlinkedInputOriginal(workbookId, id)));
  }
}
