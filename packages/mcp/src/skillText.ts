import type { WorkflowEditData, WorkflowStep } from "@rigora/protocol";

// SKILL.md as fields and back (plan 0013). No Node imports: the edit screen uses it for its live preview.

const FAIL_TEXT = {
  fix: (tries: number) => `Try to fix the error yourself and run the checks again, at most ${tries} ${tries === 1 ? "time" : "times"}. Then report what went wrong and what you changed. If it does not work, stop and report the error.`,
  block: () => "Stop and report the error. Only go on when everything is green.",
  warn: () => "Report the error, but go on.",
};
const APPROVE_TEXT = "Wait for the user's approval before you start the next step.";
const SECTIONS = { checks: "## Checks", fail: "## If a check fails", approve: "## Approval" };
// The Dutch texts from before plan 0064: a SKILL.md written with them still reads as fields.
const OLD_FAIL_TEXT: typeof FAIL_TEXT = {
  fix: (tries: number) => `Probeer de fout zelf te repareren en draai de checks opnieuw, maximaal ${tries} keer. Meld daarna wat er misging en wat je hebt aangepast. Lukt het niet, stop en meld de fout.`,
  block: () => "Stop en meld de fout. Ga pas verder als alles groen is.",
  warn: () => "Meld de fout, maar ga door.",
};
const OLD_APPROVE_TEXT = "Wacht op goedkeuring van de gebruiker voordat je aan de volgende stap begint.";
const OLD_SECTIONS = { fail: "## Als een check faalt", approve: "## Goedkeuring" };
// The review check's command before plan 0064.
const OLD_COMMANDS: Record<string, string> = { handmatig: "by hand" };
const failText = (kind: keyof typeof FAIL_TEXT, content: string, tries = 0) => content === FAIL_TEXT[kind](tries) || content === OLD_FAIL_TEXT[kind](tries);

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
    const fail = [SECTIONS.fail, OLD_SECTIONS.fail].includes(title.trim());
    if (title.trim() === SECTIONS.checks) {
      for (const line of content.split("\n").filter((l) => l.trim())) {
        const m = /^-\s+(.+?):\s+`(.+)`$/.exec(line.trim());
        const hit = m && catalog.find((c) => c.command === (OLD_COMMANDS[m[2]] ?? m[2])) // on the command only: a hand-written `- Build: `make build`` stays as it is;
        if (hit && !step.checks.includes(hit.id)) step.checks.push(hit.id);
        else step.keep.checks.push(line);
      }
    } else if (fail && failText("block", content)) step.fail = "block";
    else if (fail && failText("warn", content)) step.fail = "warn";
    else if (fail && [1, 2, 3].some((n) => failText("fix", content, n))) (step.fail = "fix"), (step.tries = Number(/(?:at most|maximaal) (\d)/.exec(content)![1]));
    else if ([SECTIONS.approve, OLD_SECTIONS.approve].includes(title.trim()) && [APPROVE_TEXT, OLD_APPROVE_TEXT].includes(content)) step.approve = true;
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
    .slice(0, 40) || "step";


// Templates per kind of project (plan 0045): the same five steps, with the checks that fit. Only scripts the project has (the catalog).
export type TemplateKind = "payload" | "frontend" | "api";
export const TEMPLATES: { id: TemplateKind; label: string; build: boolean; e2e: boolean; payloadTypes: boolean }[] = [
  { id: "payload", label: "Next.js + Payload", build: true, e2e: true, payloadTypes: true },
  { id: "frontend", label: "Frontend only", build: true, e2e: true, payloadTypes: false },
  { id: "api", label: "API service", build: false, e2e: false, payloadTypes: false },
];
// shortcut: the index only knows Next.js, so a Vite or Remix frontend gets API service; add frameworks to the index when that bites.
export const kindOf = (p: { framework: string; payload: boolean }): TemplateKind => (p.payload ? "payload" : p.framework === "nextjs" ? "frontend" : "api");

// Skill folders by their place in the five steps, English or Dutch names.
export const stepOfSkill: Record<string, number> = { design: 0, ontwerpen: 0, build: 1, bouwen: 1, check: 2, checken: 2, test: 3, testen: 3, ship: 4, uitrollen: 4 };
const placeOf = (s: WorkflowStep) => (Object.hasOwn(stepOfSkill, s.folder.toLowerCase()) ? stepOfSkill[s.folder.toLowerCase()] : -1);

// A build often fails on a missing env var; the agent must not "repair" code for that, so a step with build warns.
const BUILD_RULE = "If build fails on a missing env variable, report that and change no code.";
const OLD_BUILD_RULE = "Faalt build door een ontbrekende env-variabele, meld dat en verander geen code."; // before plan 0064

// The standard workflow (board WerkwijzeBewerken) for the kind of project.
export function templateSteps(catalog: WorkflowEditData["catalog"], kind: TemplateKind = "frontend"): WorkflowStep[] {
  const t = TEMPLATES.find((x) => x.id === kind) ?? TEMPLATES[1];
  const has = (...ids: string[]) => ids.filter((id) => catalog.some((c) => c.id === id));
  const script = (...names: string[]) => names.map((n) => `script:${n}`).filter((id) => catalog.some((c) => c.id === id)).slice(0, 1);
  const keep = () => ({ meta: [], checks: [], extra: "" });
  const types = script("typecheck", "type-check", "check-types", "tsc");
  const build = t.build ? script("build") : [];
  return [
    { folder: "design", name: "Design", when: "For every new feature, before any code is written", on: true, rules: ["Write a plan in .rigora/plans/ with the goal, screens, files and data model", "Reuse existing components; look them up with rigora_list_components", "Record real choices with rigora_log_decision", "Get the plan approved before you write code"], checks: [], approve: true, keep: keep() },
    { folder: "build", name: "Build", when: "After an approved plan", on: true, rules: ["Make a branch of your own from main", "Commit in small steps with clear messages", "Update the step in the plan"], checks: [...(t.payloadTypes ? script("generate:types") : []), ...types], fail: "warn", approve: false, keep: keep() },
    { folder: "check", name: "Check", when: "After building, before anyone reviews the code", on: true, rules: ["Open a draft PR, so a preview is made", "Run the checks and the security scans", "Read the diff yourself before you offer it", ...(build.length ? [BUILD_RULE] : [])], checks: [...types, ...script("lint"), ...build, ...has("semgrep", "gitleaks", "osv", "security-review")], ...(build.length ? { fail: "warn" as const } : { fail: "fix" as const, tries: 3 }), approve: false, keep: keep() },
    { folder: "test", name: "Test", when: "After green checks, on the preview and on staging", on: true, rules: ["Run the unit tests", ...(t.e2e ? ["Run the e2e tests on staging"] : []), "Test the main flow by hand"], checks: [...script("test", "test:unit"), ...(t.e2e ? script("e2e", "test:e2e") : [])], fail: "fix", tries: 2, approve: false, keep: keep() },
    { folder: "ship", name: "Ship", when: "When all checks and tests are green", on: true, rules: ["Mark the draft PR ready for review", "Merge after approval and green checks", "Check production after the release"], checks: has("review"), fail: "block", approve: true, keep: keep() },
  ];
}

// Sets the template's checks on the steps in the same place; every other field stays, except that a step that gets build warns and gets the build rule. Without steps: the whole template.
export function applyTemplate(steps: WorkflowStep[], template: WorkflowStep[]): WorkflowStep[] {
  if (!steps.length) return template;
  return steps.map((s) => {
    if (placeOf(s) < 0) return s;
    const checks = template[placeOf(s)].checks;
    if (!checks.includes("script:build") || s.checks.includes("script:build")) return { ...s, checks };
    return { ...s, checks, fail: "warn", tries: undefined, rules: s.rules.includes(BUILD_RULE) || s.rules.includes(OLD_BUILD_RULE) ? s.rules : [...s.rules, BUILD_RULE] };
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
