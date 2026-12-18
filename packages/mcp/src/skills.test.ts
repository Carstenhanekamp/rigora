import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { applyTemplate, checkCatalog, folderOf, kindOf, parseSkill, readSteps, renderSkill, saveSteps, templateOf, templateSteps } from "./skills.ts";
import { syncAgents } from "./workflow.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const catalog = [
  { id: "script:typecheck", label: "Typecheck", command: "pnpm run typecheck" },
  { id: "review", label: "Review by you", command: "by hand" },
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

it("parses checks, the fail rule and approval (also the Dutch texts from before plan 0064), and keeps text it does not know", () => {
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
    "- Review door jou: `handmatig`",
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
  expect(s).toMatchObject({ name: "Checken", when: "Na het bouwen: voor de review", on: false, rules: ["Draai de checks", "Lees de diff"], checks: ["script:typecheck", "review"], fail: "fix", tries: 3, approve: true });
  expect(s.keep).toEqual({ meta: ["allowed-tools: Bash"], checks: ["- Eigen check: `make audit`"], extra: "## Notities\nIets anders." });
  const out = renderSkill({ ...s, on: true, fail: "warn", approve: false, checks: ["script:typecheck"], rules: [...s.rules, "", "Derde"] }, catalog);
  expect(out).toContain('description: "Na het bouwen: voor de review"\nallowed-tools: Bash\n---');
  expect(out).not.toContain("disable-model-invocation");
  expect(out).toContain("1. Draai de checks\n2. Lees de diff\n3. Derde\n\n## Notities\nIets anders.\n\n## Checks\n- Typecheck: `pnpm run typecheck`\n- Eigen check: `make audit`\n\n## If a check fails\nReport the error, but go on.\n");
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

  const template = templateSteps((await readSteps(root)).catalog);
  expect(template.map((s) => s.folder)).toEqual(["design", "build", "check", "test", "ship"]);
  expect(template[2].checks).toEqual(["script:typecheck", "semgrep", "gitleaks", "osv", "security-review"]);
  await saveSteps(root, template, template.map((s) => s.folder));
  await syncAgents(root);

  let data = await readSteps(root);
  expect(data.steps.map((s) => s.folder)).toEqual(["design", "build", "check", "test", "ship"]);
  expect(readFileSync(join(root, ".claude", "skills", "test", "SKILL.md"), "utf8")).toContain("- Unit tests: `pnpm run test`");

  // Move Test up, turn Design off, change only Test and Design.
  const [o, b, c, t, u] = data.steps;
  const next = [{ ...o, on: false }, b, t, c, u];
  await saveSteps(root, next, ["design"]);
  await syncAgents(root);
  data = await readSteps(root);
  expect(data.steps.map((s) => s.folder)).toEqual(["design", "build", "test", "check", "ship"]);
  expect(data.steps[0].on).toBe(false);
  const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
  expect(agents).not.toContain("**design**");
  expect(agents).toContain("1. **build**");
  expect(agents).toContain("2. **test**");

  // The AI edited the file meanwhile: saving the old copy is refused.
  writeFileSync(join(root, ".claude", "skills", "build", "SKILL.md"), "---\nname: build\ndescription: Other\n---\n\n# Build\n\n1. New\n");
  await expect(saveSteps(root, data.steps, ["build"])).rejects.toThrow("changed outside the app");
  // A new step may not take an existing folder, or a bad name.
  const fresh = { ...template[0], folder: "check", source: undefined };
  await expect(saveSteps(root, [...data.steps.filter((s) => s.folder !== "check"), fresh], ["check"])).rejects.toThrow("already exists");
  await expect(saveSteps(root, [{ ...fresh, folder: "../x" }], ["../x"])).rejects.toThrow("Invalid folder name");
  await expect(saveSteps(root, [{ ...fresh, folder: "..", source: "x" }], [".."])).rejects.toThrow("Invalid folder name");
  // An existing folder with another kind of name does not block saving the others.
  data = await readSteps(root);
  await saveSteps(root, [...data.steps.filter((s) => s.folder !== "build"), { ...data.steps[0], folder: "My_Skill", source: "x" }], []);
});

it("picks the template from the index and only uses the project's own scripts", async () => {
  expect(kindOf({ framework: "nextjs", payload: true })).toBe("payload");
  expect(kindOf({ framework: "nextjs", payload: false })).toBe("frontend");
  expect(kindOf({ framework: "unknown", payload: false })).toBe("api");

  const root = mkdtempSync(join(tmpdir(), "rigora-templates-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { lint: "eslint", typecheck: "tsc", build: "next build", "generate:types": "payload generate:types", e2e: "playwright test" } }));
  const cat = await checkCatalog(root);
  const ids = (kind: Parameters<typeof templateSteps>[1]) => templateSteps(cat, kind).map((s) => s.checks.filter((c) => c.startsWith("script:")));
  expect(ids("payload")).toEqual([[], ["script:generate:types", "script:typecheck"], ["script:typecheck", "script:lint", "script:build"], ["script:e2e"], []]);
  expect(ids("frontend")).toEqual([[], ["script:typecheck"], ["script:typecheck", "script:lint", "script:build"], ["script:e2e"], []]);
  // No test script in package.json: no unit-test check; API service has no build and no e2e.
  expect(ids("api")).toEqual([[], ["script:typecheck"], ["script:typecheck", "script:lint"], [], []]);
  expect(templateSteps(cat, "api")[3].rules).not.toContain("Run the e2e tests on staging");
  // A step with build warns instead of repairing code, and says why; without build it repairs.
  expect(templateSteps(cat, "frontend")[2]).toMatchObject({ fail: "warn", rules: expect.arrayContaining(["If build fails on a missing env variable, report that and change no code."]) });
  expect(templateSteps(cat, "api")[2]).toMatchObject({ fail: "fix", tries: 3 });
});

it("applies a template to the checks only and knows which template the steps follow", () => {
  const cat = [
    { id: "script:typecheck", label: "Typecheck", command: "pnpm run typecheck" },
    { id: "script:build", label: "Build", command: "pnpm run build" },
    { id: "script:e2e", label: "E2e-tests", command: "pnpm run e2e" },
  ];
  const steps = templateSteps(cat, "api");
  expect(templateOf(steps, cat)).toBe("api");
  // The user's own step (English name, own rules and text) keeps everything but its checks; an unknown step is left alone.
  const own = { ...steps[2], folder: "check", name: "Check", rules: ["Mijn regel"], keep: { meta: ["owner: me"], checks: ["- Eigen: `make x`"], extra: "Tekst" }, source: "x", checks: [] };
  const extra = { ...steps[0], folder: "release-notes", checks: ["script:build"] };
  expect(templateOf([own, extra], cat)).toBeUndefined();
  const out = applyTemplate([own, extra], templateSteps(cat, "frontend"));
  expect(out[0]).toEqual({ ...own, checks: ["script:typecheck", "script:build"], fail: "warn", tries: undefined, rules: ["Mijn regel", "If build fails on a missing env variable, report that and change no code."] });
  expect(out[1]).toBe(extra);
  // Without a generate:types script Payload and frontend are the same; the project's own kind wins, a kind that does not fit does not.
  expect(templateOf(out, cat, "frontend")).toBe("frontend");
  expect(templateOf(out, cat, "api")).toBe("payload");
  // A workflow saved from the first default (no build in Check) on a Next.js project is the frontend template, not API service or own checks.
  const old = templateSteps(cat, "frontend").map((x, i) => (i === 2 ? { ...x, checks: x.checks.filter((c) => c !== "script:build") } : x));
  expect(templateOf(old, cat, "frontend")).toBe("frontend");
  expect(templateOf(old, cat, "payload")).toBe("payload");
  // Without steps, applying is the whole template; steps without a known place follow no template.
  expect(applyTemplate([], steps)).toBe(steps);
  expect(templateOf([extra], cat)).toBeUndefined();
});

it("matches a check on its command, so a hand-written build line stays as it is", () => {
  const cat = [{ id: "script:build", label: "Build", command: "pnpm run build" }];
  const text = "---\nname: checken\ndescription: Checks\n---\n\n# Checken\n\n1. Bouw\n\n## Checks\n- Build: `make build`\n- Build: `pnpm run build`\n";
  const step = parseSkill("checken", text, cat);
  expect(step.checks).toEqual(["script:build"]);
  expect(step.keep.checks).toEqual(["- Build: `make build`"]);
  expect(renderSkill(step, cat)).toContain("- Build: `pnpm run build`\n- Build: `make build`");
});
