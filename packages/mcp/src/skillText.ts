import type { WorkflowEditData, WorkflowStep } from "@rigora/protocol";

// SKILL.md as fields and back (plan 0013). No Node imports: the edit screen uses it for its live preview.

const FAIL_TEXT = {
  fix: (tries: number) => `Probeer de fout zelf te repareren en draai de checks opnieuw, maximaal ${tries} keer. Meld daarna wat er misging en wat je hebt aangepast. Lukt het niet, stop en meld de fout.`,
  block: () => "Stop en meld de fout. Ga pas verder als alles groen is.",
  warn: () => "Meld de fout, maar ga door.",
};
const APPROVE_TEXT = "Wacht op goedkeuring van de gebruiker voordat je aan de volgende stap begint.";
const SECTIONS = { checks: "## Checks", fail: "## Als een check faalt", approve: "## Goedkeuring" };

const unquote = (v: string) => (/^".*"$/.test(v) ? v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\") : /^'.*'$/.test(v) ? v.slice(1, -1).replace(/''/g, "'") : v);
// Plain YAML unless the value would be read as something else.
const yaml = (v: string) => (/^[\s"'[{>|&*!%@`#-]|: | #|\s$|^(true|false|null|~|-?\d[\d.]*)$/i.test(v) || v === "" ? JSON.stringify(v) : v);

// A frontmatter entry is a key line plus its indented or blank continuation lines (block scalars, wrapped quotes).
function entries(fm: string): { key?: string; lines: string[] }[] {
  const out: { key?: string; lines: string[] }[] = [];
  for (const line of fm.split("\n")) {
    const key = /^([\w-]+):/.exec(line)?.[1];
    if (key || !out.length) out.push({ key, lines: [line] });
    else out[out.length - 1].lines.push(line);
  }
  return out;
}
const scalar = (lines: string[]) => {
  const first = lines[0].replace(/^[\w-]+:\s*/, "").trim();
  const rest = lines.slice(1).map((l) => l.trim()).filter(Boolean);
  if (/^[>|][+-]?$/.test(first)) return rest.join(" "); // folded onto one line: the editor has a one-line field
  return unquote([first, ...rest].join(" ").trim());
};

// The head is only edited as fields when it is a title and a numbered list; anything else (paragraphs, sub-bullets, code) is kept as it is, and a skill with a code block is not split into sections.
export function parseSkill(folder: string, text: string, catalog: WorkflowEditData["catalog"]): WorkflowStep {
  const lf = text.replace(/\r\n/g, "\n");
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(lf);
  const meta: string[] = [];
  let when = "";
  let on = true;
  for (const e of fm ? entries(fm[1]) : []) {
    if (e.key === "name") continue;
    else if (e.key === "description") when = scalar(e.lines);
    else if (e.key === "disable-model-invocation") on = scalar(e.lines) !== "true";
    else meta.push(e.lines.join("\n"));
  }
  const body = fm ? lf.slice(fm[0].length) : lf;
  const parts = /^```/m.test(body) ? [body] : body.split(/^(?=## )/m);
  const lines = parts[0].replace(/^\n+|\n+$/g, "").split("\n");
  const title = /^#\s+(.+)$/.exec(lines[0] ?? "");
  const name = title ? title[1].trim() : folder;
  const rest = title ? lines.slice(1) : lines;
  const simple = rest.every((l) => !l.trim() || /^\d+\.\s+\S/.test(l));
  const rules = simple ? rest.filter((l) => l.trim()).map((l) => /^\d+\.\s+(.*)$/.exec(l)![1]) : [];
  const extra = simple ? [] : [rest.join("\n").replace(/^\n+|\n+$/g, "")];
  const step: WorkflowStep = { folder, name, when, on, rules, checks: [], approve: false, keep: { meta, checks: [], extra: "" } };
  const otherSections: string[] = [];
  for (const part of parts.slice(1)) {
    const [title, ...rest] = part.replace(/\n+$/, "").split("\n");
    const content = rest.join("\n").trim();
    if (title.trim() === SECTIONS.checks) {
      for (const line of content.split("\n").filter((l) => l.trim())) {
        const m = /^-\s+(.+?):\s+`(.+)`$/.exec(line.trim());
        const hit = m && catalog.find((c) => c.command === m[2]) // on the command only: a hand-written `- Build: `make build`` stays as it is;
        if (hit && !step.checks.includes(hit.id)) step.checks.push(hit.id);
        else step.keep.checks.push(line);
      }
    } else if (title.trim() === SECTIONS.fail && content === FAIL_TEXT.block()) step.fail = "block";
    else if (title.trim() === SECTIONS.fail && content === FAIL_TEXT.warn()) step.fail = "warn";
    else if (title.trim() === SECTIONS.fail && [1, 2, 3].some((n) => content === FAIL_TEXT.fix(n))) (step.fail = "fix"), (step.tries = Number(/maximaal (\d)/.exec(content)![1]));
    else if (title.trim() === SECTIONS.approve && content === APPROVE_TEXT) step.approve = true;
    else otherSections.push(part.replace(/\n+$/, ""));
  }
  step.keep.extra = [extra.join("\n"), ...otherSections].filter(Boolean).join("\n\n");
  return step;
}

export function renderSkill(s: WorkflowStep, catalog: WorkflowEditData["catalog"]): string {
  const front = ["---", `name: ${s.folder}`, `description: ${yaml(s.when.replace(/\n/g, " "))}`, ...(s.on ? [] : ["disable-model-invocation: true"]), ...s.keep.meta, "---"];
  const rules = s.rules.map((r) => r.replace(/\n/g, " ").trim()).filter(Boolean);
  const checks = [...catalog.filter((c) => s.checks.includes(c.id)).map((c) => `- ${c.label}: \`${c.command}\``), ...s.keep.checks];
  const blocks = [
    `# ${s.name.replace(/\n/g, " ").trim() || s.folder}`,
    rules.map((r, i) => `${i + 1}. ${r}`).join("\n"),
    s.keep.extra,
    checks.length ? `${SECTIONS.checks}\n${checks.join("\n")}` : "",
    s.fail ? `${SECTIONS.fail}\n${FAIL_TEXT[s.fail](s.tries ?? 2)}` : "",
    s.approve ? `${SECTIONS.approve}\n${APPROVE_TEXT}` : "",
  ].filter(Boolean);
  return `${front.join("\n")}\n\n${blocks.join("\n\n")}\n`;
}

export const folderOf = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "stap";


// Templates per kind of project (plan 0045): the same five steps, with the checks that fit. Only scripts the project has (the catalog).
export type TemplateKind = "payload" | "frontend" | "api";
export const TEMPLATES: { id: TemplateKind; label: string; build: boolean; e2e: boolean; payloadTypes: boolean }[] = [
  { id: "payload", label: "Next.js + Payload", build: true, e2e: true, payloadTypes: true },
  { id: "frontend", label: "Alleen frontend", build: true, e2e: true, payloadTypes: false },
  { id: "api", label: "API-service", build: false, e2e: false, payloadTypes: false },
];
// shortcut: the index only knows Next.js, so a Vite or Remix frontend gets API-service; add frameworks to the index when that bites.
export const kindOf = (p: { framework: string; payload: boolean }): TemplateKind => (p.payload ? "payload" : p.framework === "nextjs" ? "frontend" : "api");

// Skill folders by their place in the five steps, English or Dutch names.
export const stepOfSkill: Record<string, number> = { design: 0, ontwerpen: 0, build: 1, bouwen: 1, check: 2, checken: 2, test: 3, testen: 3, ship: 4, uitrollen: 4 };
const placeOf = (s: WorkflowStep) => (Object.hasOwn(stepOfSkill, s.folder.toLowerCase()) ? stepOfSkill[s.folder.toLowerCase()] : -1);

// A build often fails on a missing env var; the agent must not "repair" code for that, so a step with build warns.
const BUILD_RULE = "Faalt build door een ontbrekende env-variabele, meld dat en verander geen code.";

// The standard workflow (board WerkwijzeBewerken) for the kind of project.
export function templateSteps(catalog: WorkflowEditData["catalog"], kind: TemplateKind = "frontend"): WorkflowStep[] {
  const t = TEMPLATES.find((x) => x.id === kind) ?? TEMPLATES[1];
  const has = (...ids: string[]) => ids.filter((id) => catalog.some((c) => c.id === id));
  const script = (...names: string[]) => names.map((n) => `script:${n}`).filter((id) => catalog.some((c) => c.id === id)).slice(0, 1);
  const keep = () => ({ meta: [], checks: [], extra: "" });
  const types = script("typecheck", "type-check", "check-types", "tsc");
  const build = t.build ? script("build") : [];
  return [
    { folder: "ontwerpen", name: "Ontwerpen", when: "Bij elke nieuwe feature, voordat er code geschreven wordt", on: true, rules: ["Schrijf een plan in .rigora/plans/ met doel, schermen, bestanden en datamodel", "Hergebruik bestaande componenten; zoek ze op met rigora_list_components", "Leg echte keuzes vast met rigora_log_decision", "Laat het plan goedkeuren voordat je code schrijft"], checks: [], approve: true, keep: keep() },
    { folder: "bouwen", name: "Bouwen", when: "Na een goedgekeurd plan", on: true, rules: ["Maak een eigen branch vanaf main", "Commit in kleine stappen met duidelijke berichten", "Werk de stap in het plan bij"], checks: [...(t.payloadTypes ? script("generate:types") : []), ...types], fail: "warn", approve: false, keep: keep() },
    { folder: "checken", name: "Checken", when: "Na het bouwen, voordat iemand de code bekijkt", on: true, rules: ["Open een concept-PR, zodat er een preview komt", "Draai de checks en de beveiligingsscans", "Lees de diff zelf door voordat je hem aanbiedt", ...(build.length ? [BUILD_RULE] : [])], checks: [...types, ...script("lint"), ...build, ...has("semgrep", "gitleaks", "osv", "security-review")], ...(build.length ? { fail: "warn" as const } : { fail: "fix" as const, tries: 3 }), approve: false, keep: keep() },
    { folder: "testen", name: "Testen", when: "Na groene checks, op de preview en op staging", on: true, rules: ["Draai de unit-tests", ...(t.e2e ? ["Draai de e2e-tests op staging"] : []), "Test handmatig de belangrijkste flow"], checks: [...script("test", "test:unit"), ...(t.e2e ? script("e2e", "test:e2e") : [])], fail: "fix", tries: 2, approve: false, keep: keep() },
    { folder: "uitrollen", name: "Uitrollen", when: "Als alle checks en tests groen zijn", on: true, rules: ["Zet de concept-PR op klaar voor review", "Merge na goedkeuring en groene checks", "Controleer productie na de uitrol"], checks: has("review"), fail: "block", approve: true, keep: keep() },
  ];
}

// Sets the template's checks on the steps in the same place; every other field stays, except that a step that gets build warns and gets the build rule. Without steps: the whole template.
export function applyTemplate(steps: WorkflowStep[], template: WorkflowStep[]): WorkflowStep[] {
  if (!steps.length) return template;
  return steps.map((s) => {
    if (placeOf(s) < 0) return s;
    const checks = template[placeOf(s)].checks;
    if (!checks.includes("script:build") || s.checks.includes("script:build")) return { ...s, checks };
    return { ...s, checks, fail: "warn", tries: undefined, rules: s.rules.includes(BUILD_RULE) ? s.rules : [...s.rules, BUILD_RULE] };
  });
}

// The template whose checks the steps have (the preferred one first), or undefined when they were changed or no step has a known place.
// Build is optional for matching: workflows saved from the first default had no build.
export function templateOf(steps: WorkflowStep[], catalog: WorkflowEditData["catalog"], prefer?: TemplateKind): TemplateKind | undefined {
  if (!steps.some((s) => placeOf(s) >= 0)) return undefined;
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const fits = TEMPLATES.map((t) => t.id).filter((k) => {
    const t = templateSteps(catalog, k);
    const fit = (own: string[], want: string[]) => same(own, want) || same(own, want.filter((c) => c !== "script:build"));
    return steps.every((s) => placeOf(s) < 0 || fit(s.checks, t[placeOf(s)].checks));
  });
  return prefer && fits.includes(prefer) ? prefer : fits[0];
}
