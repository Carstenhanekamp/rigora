import { packageManager, scriptsOf } from "@rigora/adapters";
import { readConfig, updateConfig, writeText } from "@rigora/core";
import type { WorkflowEditData, WorkflowStep } from "@rigora/protocol";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSkill, renderSkill } from "./skillText.ts";

export { folderOf, parseSkill, renderSkill } from "./skillText.ts";

// Werkwijze bewerken (plan 0013): SKILL.md as fields and back. Text the editor does not know is kept.

const SCRIPT_LABELS: Record<string, string> = { lint: "Lint", typecheck: "Typecheck", "type-check": "Typecheck", "check-types": "Typecheck", tsc: "Typecheck", test: "Unit-tests", "test:unit": "Unit-tests", e2e: "E2e-tests", "test:e2e": "E2e-tests" };
const FIXED = [
  { id: "semgrep", label: "Code-scan", command: "semgrep scan" },
  { id: "gitleaks", label: "Geheimen-scan", command: "gitleaks detect" },
  { id: "osv", label: "Dependencies", command: "osv-scanner" },
  { id: "security-review", label: "Security review", command: "/security-review" },
  { id: "review", label: "Review door jou", command: "handmatig" },
];

export async function checkCatalog(root: string): Promise<WorkflowEditData["catalog"]> {
  const pm = packageManager(root);
  const scripts = (await scriptsOf(root)).filter((s) => SCRIPT_LABELS[s]);
  return [...scripts.map((s) => ({ id: `script:${s}`, label: SCRIPT_LABELS[s], command: `${pm} run ${s}` })), ...FIXED];
}

// Skill folders in step order, English or Dutch names; workflow.order in the config wins.
const stepOfSkill: Record<string, number> = { design: 0, ontwerpen: 0, build: 1, bouwen: 1, check: 2, checken: 2, test: 3, testen: 3, ship: 4, uitrollen: 4 };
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
  if (bad !== undefined) throw new Error(`Ongeldige mapnaam: ${bad}`);
  if (new Set(folders).size !== folders.length) throw new Error("Twee stappen hebben dezelfde naam");
  const writes = steps.filter((s) => changed.includes(s.folder));
  for (const s of writes) {
    const file = join(skillsDir(root), s.folder, "SKILL.md");
    const now = await readFile(file, "utf8").catch(() => undefined);
    if (s.source === undefined && (now !== undefined || existsSync(join(skillsDir(root), s.folder)))) throw new Error(`De map .claude/skills/${s.folder} bestaat al; kies een andere naam`);
    if (s.source !== undefined && now !== s.source) throw new Error(`${s.name} is intussen buiten de app gewijzigd; herlaad en probeer opnieuw`);
  }
  for (const s of writes) await writeText(join(skillsDir(root), s.folder, "SKILL.md"), renderSkill(s, catalog));
  await updateConfig(root, "workflow", (w) => ({ ...(w && typeof w === "object" ? w : {}), order: folders }));
}

// The standard workflow (board WerkwijzeBewerken) for a project without skills.
export async function templateSteps(root: string): Promise<WorkflowStep[]> {
  const catalog = await checkCatalog(root);
  const has = (...ids: string[]) => ids.filter((id) => catalog.some((c) => c.id === id));
  const script = (...names: string[]) => names.map((n) => `script:${n}`).filter((id) => catalog.some((c) => c.id === id)).slice(0, 1);
  const keep = () => ({ meta: [], checks: [], extra: "" });
  const types = script("typecheck", "type-check", "check-types", "tsc");
  return [
    { folder: "ontwerpen", name: "Ontwerpen", when: "Bij elke nieuwe feature, voordat er code geschreven wordt", on: true, rules: ["Schrijf een plan in .rigora/plans/ met doel, schermen, bestanden en datamodel", "Hergebruik bestaande componenten; zoek ze op met rigora_list_components", "Leg echte keuzes vast met rigora_log_decision", "Laat het plan goedkeuren voordat je code schrijft"], checks: [], approve: true, keep: keep() },
    { folder: "bouwen", name: "Bouwen", when: "Na een goedgekeurd plan", on: true, rules: ["Maak een eigen branch vanaf main", "Commit in kleine stappen met duidelijke berichten", "Werk de stap in het plan bij"], checks: types, fail: "warn", approve: false, keep: keep() },
    { folder: "checken", name: "Checken", when: "Na het bouwen, voordat iemand de code bekijkt", on: true, rules: ["Open een concept-PR, zodat er een preview komt", "Draai de checks en de beveiligingsscans", "Lees de diff zelf door voordat je hem aanbiedt"], checks: [...types, ...script("lint"), ...has("semgrep", "gitleaks", "osv", "security-review")], fail: "fix", tries: 3, approve: false, keep: keep() },
    { folder: "testen", name: "Testen", when: "Na groene checks, op de preview en op staging", on: true, rules: ["Draai de unit-tests", "Draai de e2e-tests op staging", "Test handmatig de belangrijkste flow"], checks: [...script("test", "test:unit"), ...script("e2e", "test:e2e")], fail: "fix", tries: 2, approve: false, keep: keep() },
    { folder: "uitrollen", name: "Uitrollen", when: "Als alle checks en tests groen zijn", on: true, rules: ["Zet de concept-PR op klaar voor review", "Merge na goedkeuring en groene checks", "Controleer productie na de uitrol"], checks: has("review"), fail: "block", approve: true, keep: keep() },
  ];
}
