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

// shortcut: lines between rules (indented continuations, loose paragraphs) are kept as one block after the rules, not in place. Parse a full Markdown tree when skills with mixed text get common.
export function parseSkill(folder: string, text: string, catalog: WorkflowEditData["catalog"]): WorkflowStep {
  const lf = text.replace(/\r\n/g, "\n");
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(lf);
  const meta: string[] = [];
  let when = "";
  let on = true;
  for (const line of fm ? fm[1].split("\n") : []) {
    const m = /^([\w-]+):\s*(.*)$/.exec(line);
    if (m?.[1] === "name") continue;
    else if (m?.[1] === "description") when = unquote(m[2].trim());
    else if (m?.[1] === "disable-model-invocation") on = m[2].trim() !== "true";
    else meta.push(line);
  }
  const body = fm ? lf.slice(fm[0].length) : lf;
  const parts = body.split(/^(?=## )/m);
  const head = parts[0];
  let name = folder;
  const rules: string[] = [];
  const extra: string[] = [];
  for (const line of head.split("\n")) {
    const t = /^#\s+(.+)$/.exec(line);
    const r = /^\d+\.\s+(.*)$/.exec(line);
    if (t && name === folder && !rules.length) name = t[1].trim();
    else if (r) rules.push(r[1]);
    else if (line.trim()) extra.push(line);
  }
  const step: WorkflowStep = { folder, name, when, on, rules, checks: [], approve: false, keep: { meta, checks: [], extra: "" } };
  const otherSections: string[] = [];
  for (const part of parts.slice(1)) {
    const [title, ...rest] = part.replace(/\n+$/, "").split("\n");
    const content = rest.join("\n").trim();
    if (title.trim() === SECTIONS.checks) {
      for (const line of content.split("\n").filter((l) => l.trim())) {
        const m = /^-\s+(.+?):\s+`(.+)`$/.exec(line.trim());
        const hit = m && catalog.find((c) => c.label === m[1] || c.command === m[2]);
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

