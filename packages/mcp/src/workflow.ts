import { CHECK_SCRIPTS, createBranch, readGit, runScript, scriptsOf, TEST_SCRIPTS, type RunScript, type ScriptResult } from "@rigora/adapters";
import { frontmatter, newMemoryFile, readMemory, slugOf, writeJson, writeText } from "@rigora/core";
import { cacheDir } from "@rigora/index";
import type { CheckItem, Feature, GitOverview, StepId, WorkflowOverview } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { readCi } from "./ci.ts";
import { skillOrder } from "./skills.ts";

// Werkwijzen (plan 0012): features from the plans, their step and checklist, the skills and the AGENTS.md block.

export const STEPS: StepId[] = ["design", "build", "check", "test", "ship"];
export const stepLabel: Record<StepId, string> = { design: "Design", build: "Build", check: "Check", test: "Test", ship: "Ship" };

const resultsFile = (root: string) => join(cacheDir(), `checks-${createHash("sha256").update(root).digest("hex").slice(0, 16)}.json`);
type Results = Record<string, ScriptResult & { head: string; dirty?: boolean }>; // by branch + script; dirty: run with uncommitted changes
const readResults = (root: string): Promise<Results> => readFile(resultsFile(root), "utf8").then(JSON.parse).catch(() => ({}));

export async function readSkills(root: string): Promise<WorkflowOverview["skills"]> {
  const dir = join(root, ".claude", "skills");
  const names = await readdir(dir).catch(() => [] as string[]);
  const skills = await Promise.all(
    names.map(async (name) => {
      const text = await readFile(join(dir, name, "SKILL.md"), "utf8").catch(() => undefined);
      if (text === undefined) return undefined;
      const fm = frontmatter(text);
      return { name, path: `.claude/skills/${name}/SKILL.md`, description: fm.description ?? "", ...(fm["disable-model-invocation"] === "true" ? { off: true as const } : {}) };
    }),
  );
  const found = skills.filter((s) => !!s);
  return (await skillOrder(root, found.map((s) => s.name))).map((n) => found.find((s) => s.name === n)!);
}

// The block Codex and other tools read: the same steps, short (2.7).
export const START = "<!-- rigora:workflow:start -->";
export const END = "<!-- rigora:workflow:end -->";
const block = (skills: WorkflowOverview["skills"], head: string, line: string) =>
  [START, head, "", line, "", ...skills.filter((s) => !s.off).map((s, i) => `${i + 1}. **${s.name}**: ${s.description}`), END].join("\n");
export const agentsBlock = (skills: WorkflowOverview["skills"]) => block(skills, "## Workflow", "Follow these steps, in this order, for every change. Claude Code loads them as skills from `.claude/skills/`.");
// The Dutch block from before plan 0064 still counts as in sync.
const oldBlock = (skills: WorkflowOverview["skills"]) => block(skills, "## Werkwijze", "Volg bij elke wijziging deze stappen, in deze volgorde. Claude Code laadt ze als skills uit `.claude/skills/`.");

function agentsState(text: string | undefined, skills: WorkflowOverview["skills"]): WorkflowOverview["agents"] {
  const lf = text?.replace(/\r\n/g, "\n");
  const start = lf?.indexOf(START) ?? -1;
  const end = start < 0 ? -1 : (lf?.indexOf(END, start) ?? -1); // a stray end marker before the block does not count
  if (!lf || start < 0 || end < start) return "missing";
  const got = lf.slice(start, end + END.length);
  return got === agentsBlock(skills) || got === oldBlock(skills) ? "synced" : "outdated";
}

// Writes the block in place, or at the end. A file without the end marker after the start is left alone.
export async function syncAgents(root: string): Promise<void> {
  const file = join(root, "AGENTS.md");
  const text = await readFile(file, "utf8").catch((e) => (e.code === "ENOENT" ? "" : Promise.reject(e)));
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lf = text.replace(/\r\n/g, "\n");
  const block = agentsBlock(await readSkills(root));
  const start = lf.indexOf(START);
  const end = start < 0 ? -1 : lf.indexOf(END, start);
  if (start >= 0 && end < start) throw new Error("AGENTS.md has a start marker but no end marker; fix that first");
  const next = start >= 0 ? lf.slice(0, start) + block + lf.slice(end + END.length) : `${lf.replace(/\n*$/, lf ? "\n\n" : "")}${block}\n`;
  await writeText(file, next.split("\n").join(eol));
}

// shortcut: "running" is read from Git (commits ahead, an open PR); a branch merged with a squash still has commits ahead. Use the PR state when that confuses users.
function running(step: StepId | undefined, branch: string | undefined, git: GitOverview | null | undefined, status?: string) {
  if (status === "done" || status === "rejected") return false;
  if (!branch) return step === "design" || step === "build" || !step;
  const b = git?.branches.find((x) => x.name === branch);
  if (!b) return step === "design"; // the branch is not made yet, or deleted after the merge
  return b.ahead > 0 || !!b.pr || step === "design" || step === "build";
}

const scriptsFor = (step: StepId, scripts: string[]) => {
  const wanted = step === "check" ? CHECK_SCRIPTS : step === "test" ? TEST_SCRIPTS : [];
  return wanted.filter((s) => scripts.includes(s));
};

function checksOf(f: { step: StepId; status?: string; branch?: string }, git: GitOverview | null | undefined, scripts: string[], results: Results): CheckItem[] {
  const b = git?.branches.find((x) => x.name === f.branch);
  const ci = b?.pr?.ci ?? b?.ci;
  const ciItem: CheckItem = { id: "ci", label: "CI", state: ci === "passed" ? "ok" : ci === "failed" ? "error" : ci === "running" ? "running" : "none", detail: ci ? { passed: "green", failed: "failed", running: "running" }[ci] : "no CI on this branch" };
  const local = scriptsFor(f.step, scripts).map((s): CheckItem => {
    const r = results[`${f.branch}\u0000${s}`];
    const fresh = r && r.head === b?.head;
    const note = r?.dirty ? " · with local changes" : "";
    if (fresh) return { id: `script:${s}`, label: s, state: r.ok ? "ok" : "error", detail: (r.ok ? "passed" : (r.place ?? "failed")) + note, ...(r.ok ? {} : { output: r.tail }) };
    return { id: `script:${s}`, label: s, state: "none", detail: b?.current ? "not run for this commit" : `not run · check out ${f.branch} in your working folder` };
  });
  if (f.step === "design") return [{ id: "plan", label: "Plan approved", state: f.status === "approved" ? "ok" : "none", detail: f.status === "approved" ? "approved" : "waiting for you" }];
  if (f.step === "build")
    return [
      { id: "branch", label: "Own branch", state: b && b.name !== git?.defaultBranch ? "ok" : "none", detail: f.branch ?? "no branch yet" },
      { id: "commits", label: "Commits", state: b?.ahead ? "ok" : "none", detail: b ? `${b.ahead} commits` : "nothing yet" },
    ];
  if (f.step === "check") return [...local, ciItem, { id: "review", label: "Review of the diff", state: "none", detail: "by you" }];
  if (f.step === "test") return [...local, ciItem, { id: "staging", label: "By hand on staging", state: "none", detail: "by you" }];
  return [
    { id: "pr", label: "Pull request", state: b?.pr ? "ok" : "none", detail: b?.pr ? `#${b.pr.number}${b.pr.draft ? " · draft" : ""}` : "no PR yet" },
    ciItem,
    { id: "merge", label: "Merge", state: "none", detail: b?.pr?.ready ? "ready; one click on Git" : "after green checks and your approval" },
  ];
}

export async function readWorkflow(root: string, git: GitOverview | null | undefined): Promise<WorkflowOverview> {
  const [memory, skills, scripts, results, agents, ci] = await Promise.all([readMemory(root), readSkills(root), scriptsOf(root), readResults(root), readFile(join(root, "AGENTS.md"), "utf8").catch(() => undefined), readCi(root, git?.defaultBranch)]);
  const features = memory.items
    .filter((i) => i.kind === "plan")
    .map((i) => ({ i, step: (STEPS.includes(i.step as StepId) ? i.step : "design") as StepId }))
    .filter(({ i, step }) => running(step, i.branch, git, i.status))
    .map(({ i, step }): Feature => {
      const checks = checksOf({ step, status: i.status, branch: i.branch }, git, scripts, results);
      const b = git?.branches.find((x) => x.name === i.branch);
      const open = checks.filter((c) => c.state !== "ok").length;
      const note: Record<StepId, string | undefined> = {
        design: i.status === "approved" ? "approved" : "waiting for approval",
        build: b ? `${b.ahead} commits` : undefined,
        check: step === "check" ? (open ? `${open} open` : "all green") : undefined,
        test: step === "test" ? (open ? `${open} open` : "all green") : undefined,
        ship: b?.pr ? `PR #${b.pr.number}` : undefined,
      };
      const at = STEPS.indexOf(step);
      return {
        plan: i.path,
        title: i.title.replace(/^Plan \d+:\s*/, ""),
        ...(i.branch ? { branch: i.branch } : {}),
        step,
        steps: STEPS.map((s, n) => ({ id: s, state: n < at ? "done" : n === at ? "current" : "todo", ...(n <= at && note[s] ? { note: note[s] } : {}) })),
        checks,
        checkedOut: !!b?.current,
      };
    });
  return { features, skills, agents: agentsState(agents, skills), ci };
}

// Nieuwe feature (plan 0037, decision 0052): branch feature/<slug> from the default branch, switched to, then its plan.
// The branch comes first, so a name that is taken leaves no plan behind. Returns the plan's path.
// A dirty working tree is refused: its changes (often the last feature's plan) would move along unnoticed.
export async function startFeature(root: string, title: string): Promise<string> {
  const slug = slugOf(title);
  if (!slug) throw new Error("Give the feature a name with letters or digits");
  const local = await readGit(root);
  if (!local) throw new Error("Not a Git repository");
  const git = (args: string[]) => promisify(execFile)("git", args, { cwd: root }).then((r) => r.stdout);
  if ((await git(["status", "--porcelain"])).trim()) throw new Error("Commit or stash your changes first");
  // GitHub's copy of the default branch when there is one: the local one is often behind after a merge there.
  const from = await git(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${local.defaultBranch}`]).then(() => `origin/${local.defaultBranch}`, () => local.defaultBranch);
  const branch = `feature/${slug}`;
  await createBranch(root, branch, from);
  return newMemoryFile(root, "plan", title, branch);
}

// Runs the current step's scripts of the feature whose branch is checked out; the result counts for this commit only.
export async function runChecks(root: string, git: GitOverview | null | undefined, plan: string, run?: RunScript): Promise<WorkflowOverview> {
  const feature = (await readWorkflow(root, git)).features.find((f) => f.plan === plan);
  if (!feature) throw new Error(`No running feature for ${plan}`);
  const b = git?.branches.find((x) => x.name === feature.branch);
  if (!b?.current) throw new Error(`Check out ${feature.branch ?? "this feature's branch"} in your working folder first; the checks run on what is there.`);
  const scripts = scriptsFor(feature.step, await scriptsOf(root));
  if (!scripts.length) throw new Error(`package.json has no script for ${stepLabel[feature.step]} (${(feature.step === "test" ? TEST_SCRIPTS : CHECK_SCRIPTS).join(", ")})`);
  // The scripts check the working tree, not HEAD: say so when it has uncommitted changes.
  const dirty = await promisify(execFile)("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: root }).then((r) => r.stdout.trim() !== "", () => false);
  const fresh: Results = {};
  for (const s of scripts) fresh[`${b.name}\u0000${s}`] = { ...(await runScript(root, s, run)), head: b.head, ...(dirty ? { dirty } : {}) }; // one after another: they share the machine
  await writeJson(resultsFile(root), { ...(await readResults(root)), ...fresh }); // read again: another feature's run may have ended meanwhile
  return readWorkflow(root, git);
}

// One run at a time per project: leaving the screen and coming back must not start a second test run next to the first.
const inFlight = new Map<string, Promise<WorkflowOverview>>();
export function runChecksOnce(root: string, git: GitOverview | null | undefined, plan: string, run?: RunScript): Promise<WorkflowOverview> {
  const busy = inFlight.get(root);
  if (busy) return busy;
  const job = runChecks(root, git, plan, run).finally(() => inFlight.delete(root));
  inFlight.set(root, job);
  return job;
}

export function formatWorkflow(o: WorkflowOverview, feature?: string, template?: string): string {
  const pick = feature ? o.features.find((f) => f.branch === feature || f.plan === feature || f.plan.includes(feature) || f.title.toLowerCase().includes(feature.toLowerCase())) : undefined;
  if (feature && !pick) return `No running feature matches ${feature}. Running: ${o.features.map((f) => f.branch ?? f.title).join(", ") || "none"}.`;
  if (pick) {
    const at = STEPS.indexOf(pick.step) + 1;
    return [
      `${pick.title} (${pick.branch ?? "no branch"}, ${pick.plan})`,
      `Step ${at}/5 ${stepLabel[pick.step]}: ${pick.steps.map((s) => `${stepLabel[s.id]} ${s.state === "done" ? "✓" : s.state === "current" ? "←" : "·"}`).join("  ")}`,
      ...pick.checks.map((c) => `${{ ok: "ok   ", error: "FAIL ", running: "run  ", none: "-    " }[c.state]}${c.label}${c.detail ? `  ${c.detail}` : ""}${c.output ? `\n${c.output.split("\n").slice(-5).map((l) => `     ${l}`).join("\n")}` : ""}`),
    ].join("\n");
  }
  const agents = { synced: "in sync", outdated: "out of date", missing: "missing" }[o.agents];
  const ci = { synced: "in sync", differs: "differs", missing: "missing", foreign: "differs, not made by Rigora" }[o.ci.state];
  const lines = o.features.slice(0, 10).map((f) => `${f.title}  ${f.branch ?? "-"}  step ${STEPS.indexOf(f.step) + 1} ${stepLabel[f.step]}${f.checks.some((c) => c.state === "error") ? `  ${f.checks.filter((c) => c.state === "error").length} failing` : ""}`);
  const more = o.features.length > 10 ? [`+${o.features.length - 10} more; ask for one by name.`] : [];
  return [`${o.features.length} running features. Skills: ${o.skills.map((s) => s.name).join(", ") || "none"}${template ? ` (template: ${template})` : ""}; AGENTS.md block ${agents}; ci: ${ci}.`, ...lines, ...more].join("\n");
}
