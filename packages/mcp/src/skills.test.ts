import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { folderOf, parseSkill, readSteps, renderSkill, saveSteps, templateSteps } from "./skills.ts";
import { syncAgents } from "./workflow.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const catalog = [
  { id: "script:typecheck", label: "Typecheck", command: "pnpm run typecheck" },
  { id: "review", label: "Review door jou", command: "handmatig" },
];

it("reads this repo's own skills and writes them back unchanged", () => {
  const dir = join(repo, ".claude", "skills");
  for (const folder of readdirSync(dir)) {
    const text = readFileSync(join(dir, folder, "SKILL.md"), "utf8");
    const step = parseSkill(folder, text, catalog);
    expect(step.rules.length).toBeGreaterThan(0);
    expect(renderSkill(step, catalog)).toBe(text.replace(/\r\n/g, "\n"));
  }
});

it("parses checks, the fail rule and approval, and keeps text it does not know", () => {
  const text = [
    "---",
    "name: checken",
    'description: "Na het bouwen: voor de review"',
    "allowed-tools: Bash",
    "disable-model-invocation: true",
    "---",
    "",
    "# Checken",
    "",
    "1. Draai de checks",
    "2. Lees de diff",
    "",
    "## Checks",
    "- Typecheck: `pnpm run typecheck`",
    "- Eigen check: `make audit`",
    "",
    "## Als een check faalt",
    "Probeer de fout zelf te repareren en draai de checks opnieuw, maximaal 3 keer. Meld daarna wat er misging en wat je hebt aangepast. Lukt het niet, stop en meld de fout.",
    "",
    "## Goedkeuring",
    "Wacht op goedkeuring van de gebruiker voordat je aan de volgende stap begint.",
    "",
    "## Notities",
    "Iets anders.",
    "",
  ].join("\n");
  const s = parseSkill("checken", text, catalog);
  expect(s).toMatchObject({ name: "Checken", when: "Na het bouwen: voor de review", on: false, rules: ["Draai de checks", "Lees de diff"], checks: ["script:typecheck"], fail: "fix", tries: 3, approve: true });
  expect(s.keep).toEqual({ meta: ["allowed-tools: Bash"], checks: ["- Eigen check: `make audit`"], extra: "## Notities\nIets anders." });
  const out = renderSkill({ ...s, on: true, fail: "warn", approve: false, rules: [...s.rules, "", "Derde"] }, catalog);
  expect(out).toContain('description: "Na het bouwen: voor de review"\nallowed-tools: Bash\n---');
  expect(out).not.toContain("disable-model-invocation");
  expect(out).toContain("1. Draai de checks\n2. Lees de diff\n3. Derde\n\n## Notities\nIets anders.\n\n## Checks\n- Typecheck: `pnpm run typecheck`\n- Eigen check: `make audit`\n\n## Als een check faalt\nMeld de fout, maar ga door.\n");
  expect(parseSkill("checken", out, catalog)).toMatchObject({ fail: "warn", approve: false, rules: ["Draai de checks", "Lees de diff", "Derde"] });
  expect(folderOf("Één nieuwe stap!")).toBe("een-nieuwe-stap");
});

it("keeps multi-line frontmatter, paragraphs and code blocks intact", () => {
  const text = [
    "---",
    "name: notes",
    "description: >",
    "  Use when writing",
    "  release notes.",
    "metadata:",
    "  owner: team",
    "---",
    "",
    "# Notes",
    "",
    "Intro paragraph.",
    "",
    "1. First",
    "   - a sub-bullet",
    "",
    "```sh",
    "## not a section",
    "1. not a rule",
    "",
    "```",
    "",
  ].join("\n");
  const s = parseSkill("notes", text, catalog);
  expect(s).toMatchObject({ name: "Notes", when: "Use when writing release notes.", rules: [] });
  expect(s.keep.meta).toEqual(["metadata:\n  owner: team"]);
  const out = renderSkill({ ...s, on: false }, catalog);
  expect(out).toBe(["---", "name: notes", "description: Use when writing release notes.", "disable-model-invocation: true", "metadata:", "  owner: team", "---", "", ...text.split("\n").slice(9)].join("\n"));
  expect(parseSkill("notes", out, catalog)).toMatchObject({ on: false, when: "Use when writing release notes." });
});

it("saves changed steps and the order, refuses a file changed outside the app, and keeps off steps out of AGENTS.md", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-skills-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { typecheck: "tsc", test: "vitest" } }));
  writeFileSync(join(root, "pnpm-lock.yaml"), "");
  expect((await readSteps(root)).steps).toEqual([]);

  const template = await templateSteps(root);
  expect(template.map((s) => s.folder)).toEqual(["ontwerpen", "bouwen", "checken", "testen", "uitrollen"]);
  expect(template[2].checks).toEqual(["script:typecheck", "semgrep", "gitleaks", "osv", "security-review"]);
  await saveSteps(root, template, template.map((s) => s.folder));
  await syncAgents(root);

  let data = await readSteps(root);
  expect(data.steps.map((s) => s.folder)).toEqual(["ontwerpen", "bouwen", "checken", "testen", "uitrollen"]);
  expect(readFileSync(join(root, ".claude", "skills", "testen", "SKILL.md"), "utf8")).toContain("- Unit-tests: `pnpm run test`");

  // Move Testen up, turn Ontwerpen off, change only Testen and Ontwerpen.
  const [o, b, c, t, u] = data.steps;
  const next = [{ ...o, on: false }, b, t, c, u];
  await saveSteps(root, next, ["ontwerpen"]);
  await syncAgents(root);
  data = await readSteps(root);
  expect(data.steps.map((s) => s.folder)).toEqual(["ontwerpen", "bouwen", "testen", "checken", "uitrollen"]);
  expect(data.steps[0].on).toBe(false);
  const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
  expect(agents).not.toContain("**ontwerpen**");
  expect(agents).toContain("1. **bouwen**");
  expect(agents).toContain("2. **testen**");

  // The AI edited the file meanwhile: saving the old copy is refused.
  writeFileSync(join(root, ".claude", "skills", "bouwen", "SKILL.md"), "---\nname: bouwen\ndescription: Anders\n---\n\n# Bouwen\n\n1. Nieuw\n");
  await expect(saveSteps(root, data.steps, ["bouwen"])).rejects.toThrow("buiten de app gewijzigd");
  // A new step may not take an existing folder, or a bad name.
  const fresh = { ...template[0], folder: "checken", source: undefined };
  await expect(saveSteps(root, [...data.steps.filter((s) => s.folder !== "checken"), fresh], ["checken"])).rejects.toThrow("bestaat al");
  await expect(saveSteps(root, [{ ...fresh, folder: "../x" }], ["../x"])).rejects.toThrow("Ongeldige mapnaam");
  await expect(saveSteps(root, [{ ...fresh, folder: "..", source: "x" }], [".."])).rejects.toThrow("Ongeldige mapnaam");
  // An existing folder with another kind of name does not block saving the others.
  data = await readSteps(root);
  await saveSteps(root, [...data.steps.filter((s) => s.folder !== "bouwen"), { ...data.steps[0], folder: "My_Skill", source: "x" }], []);
});
