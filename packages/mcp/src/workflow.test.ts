import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitBranch, GitOverview } from "@rigora/protocol";
import { placeOf, runScript } from "@rigora/adapters";
import { expect, it } from "vitest";
import { formatWorkflow, readWorkflow, runChecks, startFeature, syncAgents } from "./workflow.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-wf-cache-"));

const branch = (name: string, over: Partial<GitBranch> = {}): GitBranch => ({ name, head: "aaa", subject: "", author: "", who: "you", date: 0, current: false, ahead: 0, behind: 0, ...over });
const plan = (n: string, step: string, branchName?: string, status = "approved") => `---\nstatus: ${status}\nstep: ${step}\n${branchName ? `branch: ${branchName}\n` : ""}---\n\n# Plan ${n}: Feature ${n}\n`;

it("finds running features with their step and checklist, runs checks, and keeps AGENTS.md in sync", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-wf-"));
  mkdirSync(join(root, ".rigora", "plans"), { recursive: true });
  writeFileSync(join(root, ".rigora", "plans", "0001-blog.md"), plan("0001", "check", "feat/blog"));
  writeFileSync(join(root, ".rigora", "plans", "0002-done.md"), plan("0002", "ship", "feat/done")); // merged: no commits ahead
  writeFileSync(join(root, ".rigora", "plans", "0003-idea.md"), plan("0003", "design", undefined, "draft"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { lint: "eslint .", typecheck: "tsc", "bad;rm": "x" } }));
  for (const [name, desc] of [["test", "Tests last"], ["design", "Plan first"], ["build", "Own branch"]]) {
    mkdirSync(join(root, ".claude", "skills", name), { recursive: true });
    writeFileSync(join(root, ".claude", "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${desc}\n---\n`);
  }
  const git: GitOverview = { defaultBranch: "main", branches: [branch("main"), branch("feat/blog", { ahead: 12, current: true, head: "c1", ci: "failed" }), branch("feat/done")] } as unknown as GitOverview;

  let o = await readWorkflow(root, git);
  expect(o.features.map((f) => f.title)).toEqual(["Feature 0001", "Feature 0003"]);
  const blog = o.features[0];
  expect(blog.steps.map((s) => `${s.id}:${s.state}:${s.note ?? ""}`)).toEqual(["design:done:approved", "build:done:12 commits", "check:current:4 open", "test:todo:", "ship:todo:"]);
  expect(blog.checks.map((c) => `${c.label}:${c.state}`)).toEqual(["lint:none", "typecheck:none", "CI:error", "Review of the diff:none"]);
  expect(o.skills.map((s) => s.name)).toEqual(["design", "build", "test"]);
  expect(o.agents).toBe("missing");

  // Local checks: typecheck fails with a file and line.
  const run = async (_pm: string, script: string) => (script === "lint" ? { code: 0, output: "ok" } : { code: 2, output: "\u001b[31mapp/blog/page.tsx(42,7): error TS2322: string | undefined\u001b[0m" });
  o = await runChecks(root, git, blog.plan, run);
  expect(o.features[0].checks.slice(0, 2)).toEqual([
    { id: "script:lint", label: "lint", state: "ok", detail: "passed" },
    { id: "script:typecheck", label: "typecheck", state: "error", detail: "app/blog/page.tsx:42", output: "app/blog/page.tsx(42,7): error TS2322: string | undefined" },
  ]);
  // A new commit makes the results stale.
  const moved = { ...git, branches: git.branches.map((b) => (b.name === "feat/blog" ? { ...b, head: "c2" } : b)) };
  expect((await readWorkflow(root, moved)).features[0].checks[0].state).toBe("none");
  await expect(runChecks(root, { ...git, branches: git.branches.map((b) => ({ ...b, current: false })) }, blog.plan, run)).rejects.toThrow("Check out feat/blog in your working folder first");
  await expect(runScript(root, "bad;rm", run)).rejects.toThrow("Unknown script");

  // AGENTS.md: written at the end, then in place; other text stays.
  writeFileSync(join(root, "AGENTS.md"), "# Rules\r\n\r\nBe kind.\r\n");
  await syncAgents(root);
  expect((await readWorkflow(root, git)).agents).toBe("synced");
  const text = readFileSync(join(root, "AGENTS.md"), "utf8");
  expect(text.startsWith("# Rules\r\n\r\nBe kind.\r\n\r\n<!-- rigora:workflow:start -->")).toBe(true);
  expect(text).toContain("1. **design**: Plan first\r\n2. **build**: Own branch");
  const dutch = text.replace("## Workflow", "## Werkwijze").replace("Follow these steps, in this order, for every change. Claude Code loads them as skills from `.claude/skills/`.", "Volg bij elke wijziging deze stappen, in deze volgorde. Claude Code laadt ze als skills uit `.claude/skills/`.");
  writeFileSync(join(root, "AGENTS.md"), dutch);
  expect((await readWorkflow(root, git)).agents).toBe("synced"); // the Dutch block from before plan 0064
  writeFileSync(join(root, "AGENTS.md"), text);
  writeFileSync(join(root, ".claude", "skills", "test", "SKILL.md"), "---\nname: test\ndescription: Changed\n---\n");
  expect((await readWorkflow(root, git)).agents).toBe("outdated");
  await syncAgents(root);
  expect(readFileSync(join(root, "AGENTS.md"), "utf8").match(/rigora:workflow:start/g)).toHaveLength(1);

  expect(formatWorkflow(o).split("\n")[0]).toBe("2 running features. Skills: design, build, test; AGENTS.md block missing; ci: missing.");
  expect(formatWorkflow(o, undefined, "Frontend only").split("\n")[0]).toContain("Skills: design, build, test (template: Frontend only);");
  expect(formatWorkflow(o, "blog")).toContain("FAIL typecheck  app/blog/page.tsx:42");
  expect(formatWorkflow(o, "nope")).toContain("No running feature matches nope");
});

it("finds file and line in common outputs", () => {
  expect(placeOf("src/a.ts:12:5 - error TS1")).toBe("src/a.ts:12");
  expect(placeOf("  ./components/Nav.tsx:3:1  Error: x")).toBe("components/Nav.tsx:3");
  expect(placeOf(" FAIL  tests/x.test.ts > y\n ❯ tests/x.test.ts:8:20")).toBe("tests/x.test.ts:8");
  expect(placeOf("all good")).toBeUndefined();
});

it("starts a feature: its branch from GitHub's default branch, then its plan", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-feature-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" }).toString().trim();
  const commit = (m: string) => git("-c", "user.email=me@example.com", "-c", "user.name=Me", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", m);
  git("init", "-q", "-b", "main");
  commit("first");
  commit("merged on GitHub");
  git("update-ref", "refs/remotes/origin/main", "HEAD"); // origin/main is ahead of the local main
  git("reset", "-q", "--hard", "HEAD~1");
  git("switch", "-q", "-c", "other");
  const plan = await startFeature(root, "Blog met filters");
  expect(plan).toBe(".rigora/plans/0001-blog-met-filters.md");
  expect(git("branch", "--show-current")).toBe("feature/blog-met-filters");
  expect(git("rev-parse", "HEAD")).toBe(git("rev-parse", "origin/main"));
  expect(() => git("config", "--get", "branch.feature/blog-met-filters.merge")).toThrow(); // no upstream
  expect(readFileSync(join(root, plan), "utf8")).toContain("status: draft\nstep: design\nbranch: feature/blog-met-filters\n");
  // The plan is not committed yet: a next feature is refused rather than taking it along.
  await expect(startFeature(root, "Tweede")).rejects.toThrow("Commit or stash your changes first");
  expect(git("branch", "--list", "feature/tweede")).toBe("");
  git("add", ".");
  commit("plan");
  // The same name again: the branch exists, so no second plan is written.
  await expect(startFeature(root, "Blog met filters")).rejects.toThrow(/already exists/);
  expect(readdirSync(join(root, ".rigora", "plans"))).toEqual(["0001-blog-met-filters.md"]);
  await expect(startFeature(root, "!!")).rejects.toThrow("Give the feature a name");
});
