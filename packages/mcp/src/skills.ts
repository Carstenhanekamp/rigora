import { packageManager, scriptsOf } from "@rigora/adapters";
import { readConfig, updateConfig, writeText } from "@rigora/core";
import type { WorkflowEditData, WorkflowStep } from "@rigora/protocol";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSkill, renderSkill, stepOfSkill } from "./skillText.ts";

export { applyTemplate, folderOf, kindOf, parseSkill, renderSkill, templateOf, templateSteps, TEMPLATES, type TemplateKind } from "./skillText.ts";

// Werkwijze bewerken (plan 0013): SKILL.md as fields and back. Text the editor does not know is kept.

const SCRIPT_LABELS: Record<string, string> = { lint: "Lint", typecheck: "Typecheck", "type-check": "Typecheck", "check-types": "Typecheck", tsc: "Typecheck", test: "Unit tests", "test:unit": "Unit tests", e2e: "E2E tests", "test:e2e": "E2E tests", build: "Build", "generate:types": "Payload types" };
const FIXED = [
  { id: "semgrep", label: "Code scan", command: "semgrep scan" },
  { id: "gitleaks", label: "Secrets scan", command: "gitleaks detect" },
  { id: "osv", label: "Dependencies", command: "osv-scanner" },
  { id: "security-review", label: "Security review", command: "/security-review" },
  { id: "review", label: "Review by you", command: "by hand" },
];

export async function checkCatalog(root: string): Promise<WorkflowEditData["catalog"]> {
  const pm = packageManager(root);
  const scripts = (await scriptsOf(root)).filter((s) => SCRIPT_LABELS[s]);
  return [...scripts.map((s) => ({ id: `script:${s}`, label: SCRIPT_LABELS[s], command: `${pm} run ${s}` })), ...FIXED];
}

// Skill folders in step order, English or Dutch names; workflow.order in the config wins.
export async function skillOrder(root: string, folders: string[]): Promise<string[]> {
  const saved = (await readConfig(root)).workflow as { order?: unknown } | undefined;
  const order = Array.isArray(saved?.order) ? saved.order.filter((x): x is string => typeof x === "string") : [];
  const rank = (f: string) => (order.includes(f) ? order.indexOf(f) : order.length + (stepOfSkill[f.toLowerCase()] ?? 99));
  return [...folders].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

const skillsDir = (root: string) => join(root, ".claude", "skills");
export async function readSteps(root: string): Promise<WorkflowEditData> {
  const catalog = await checkCatalog(root);
  const names = await readdir(skillsDir(root)).catch(() => [] as string[]);
  const found = (await Promise.all(names.map(async (f) => ({ f, text: await readFile(join(skillsDir(root), f, "SKILL.md"), "utf8").catch(() => undefined) })))).filter((x) => x.text !== undefined);
  const order = await skillOrder(root, found.map((x) => x.f));
  const steps = order.map((f) => {
    const text = found.find((x) => x.f === f)!.text!;
    return { ...parseSkill(f, text, catalog), source: text };
  });
  return { steps, catalog };
}

const FOLDER = /^[a-z0-9][a-z0-9-]{0,40}$/;
// Writes the changed steps and the order. A file that changed on disk since it was read is not overwritten.
export async function saveSteps(root: string, steps: WorkflowStep[], changed: string[]): Promise<void> {
  const catalog = await checkCatalog(root);
  const folders = steps.map((s) => s.folder);
  // New folders get a plain name; an existing folder keeps its own, as long as it stays inside .claude/skills.
  const bad = steps.filter((s) => changed.includes(s.folder)).find((s) => (s.source === undefined ? !FOLDER.test(s.folder) : /[\\/]|^\.\.?$/.test(s.folder)))?.folder;
  if (bad !== undefined) throw new Error(`Invalid folder name: ${bad}`);
  if (new Set(folders).size !== folders.length) throw new Error("Two steps have the same name");
  const writes = steps.filter((s) => changed.includes(s.folder));
  for (const s of writes) {
    const file = join(skillsDir(root), s.folder, "SKILL.md");
    const now = await readFile(file, "utf8").catch(() => undefined);
    if (s.source === undefined && (now !== undefined || existsSync(join(skillsDir(root), s.folder)))) throw new Error(`The folder .claude/skills/${s.folder} already exists; choose another name`);
    if (s.source !== undefined && now !== s.source) throw new Error(`${s.name} has changed outside the app in the meantime; reload and try again`);
  }
  for (const s of writes) await writeText(join(skillsDir(root), s.folder, "SKILL.md"), renderSkill(s, catalog));
  await updateConfig(root, "workflow", (w) => ({ ...(w && typeof w === "object" ? w : {}), order: folders }));
}
