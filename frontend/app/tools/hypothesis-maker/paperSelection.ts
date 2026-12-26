import type { AnalysisWarning } from "./FailureNotice";

async function sameFile(a: File, b: File) {
  if (a.size !== b.size) return false;
  const chunk = 1024 * 1024;
  for (let i = 0; i < a.size; i += chunk) {
    const [left, right] = await Promise.all([a, b].map(async file =>
      new Uint8Array(await file.slice(i, i + chunk).arrayBuffer())
    ));
    for (let j = 0; j < left.length; j++) {
      if (left[j] !== right[j]) return false;
    }
  }
  return true;
}

export async function uniquePdfs(selected: File[], incoming: File[]) {
  const accepted: File[] = [];
  const skipped: string[] = [];
  for (const file of incoming) {
    let duplicate = false;
    for (const previous of [...selected, ...accepted]) {
      if (await sameFile(previous, file)) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) skipped.push(file.name);
    else accepted.push(file);
  }
  return { accepted, skipped };
}

export interface Project {
  name: string;
  description: string;
}

export function readProjectScan(raw: unknown, warnings: unknown) {
  const projects: Project[] = [];
  const scanWarnings: AnalysisWarning[] = Array.isArray(warnings)
    ? warnings.filter(item => typeof item?.stage === "string" && typeof item.reason === "string")
    : [];
  let invalid = !Array.isArray(raw);
  for (const entry of Array.isArray(raw) ? raw : []) {
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (!name || projects.some(project => project.name === name)) {
      invalid = true;
      continue;
    }
    if (entry.description != null && typeof entry.description !== "string") invalid = true;
    projects.push({ name, description: typeof entry.description === "string" ? entry.description : "" });
  }
  if (invalid && !scanWarnings.some(w => w.reason === "invalid_projects")) {
    scanWarnings.push({ stage: "stage0", reason: "invalid_projects" });
  }
  return { projects, scanWarnings };
}
