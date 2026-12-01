import { type Project, ProjectSchema } from "interfaces-shared-types";
import { fetchBytes, postMultipart } from "../api/client";

interface ProjectBundleOptions {
  documents: boolean;
  analysisRuns: boolean;
}

const PROJECT_BASE = "/api/projects";

async function exportProjectBundle(project: Project, options: ProjectBundleOptions): Promise<void> {
  const query = new URLSearchParams({ documents: String(options.documents), runs: String(options.analysisRuns) });
  const bytes = await fetchBytes(`${PROJECT_BASE}/${encodeURIComponent(project.id)}/bundle?${query.toString()}`);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
  link.download = `${project.name}.openpra.zip`;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function importProjectBundle(file: File): Promise<Project> {
  const form = new FormData();
  form.append("file", file);
  return ProjectSchema.parse(await postMultipart(`${PROJECT_BASE}/bundle`, form));
}

export { exportProjectBundle, importProjectBundle };
export type { ProjectBundleOptions };
