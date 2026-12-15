import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, it } from "vitest";
import { checkTask, claudeArgs, killTask, onTaskEnd, pickUpTasks, setRunOptions, startTask, worktreeOf, type Spawn } from "./runTask.ts";
import { runOptionsOf } from "./taskPrompt.ts";
import { addTask, readTasks, reportTask, stopTask } from "./tasks.ts";
import type { Pkg } from "./verifyTask.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-verify-"));

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd }).toString().trim();
const PKG = JSON.stringify({ scripts: { lint: "eslint", typecheck: "tsc", test: "vitest", build: "next build", "test:e2e": "playwright test", deploy: "x" } });

// A project with a GitHub-like origin, and a Claude that commits, pushes and reports a PR.
function project(pkg = PKG) {
  const origin = mkdtempSync(join(tmpdir(), "rigora-origin-"));
  git(origin, "init", "-q", "--bare", "-b", "main");
  const root = mkdtempSync(join(tmpdir(), "rigora-verify-root-"));
  git(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, "package.json"), pkg);
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "start");
  git(root, "remote", "add", "origin", origin);
  git(root, "push", "-q", "origin", "main");
  return root;
}
const claude =
  (root: string, id: string, also: (cwd: string) => void = () => {}): Spawn =>
  (_bin, _args, cwd) => ({
    kill: () => {},
    done: (async () => {
      writeFileSync(join(cwd, "fix.txt"), "x\n");
      git(cwd, "add", ".");
      git(cwd, "commit", "-q", "-m", "fix");
      git(cwd, "push", "-q", "origin", `rigora/${id}`);
      also(cwd);
      expect((await reportTask(root, id, { done: true, pr: "https://github.com/x/y/pull/3" })).task.state).toBe("check"); // not ready yet
      return { code: 0, output: "" };
    })(),
  });
const ended = (root: string, id: string) =>
  new Promise<Awaited<ReturnType<typeof readTasks>>[number]>((done) => onTaskEnd((r, t) => r === root && t.id === id && done(t)));

// Fails the named scripts, per folder: the task's own ("new") or the commit before it ("base").
function tools(fails: { new?: string[]; base?: string[] } = {}) {
  const ran: string[] = [];
  const gh: string[][] = [];
  const pkg: Pkg = async (_pm, args, cwd) => {
    const at = basename(cwd).endsWith("-base") ? "base" : "new";
    const name = args.at(-1)!;
    ran.push(`${at}:${args.join(" ")}`);
    return fails[at]?.includes(name) ? { code: 1, output: `src/a.ts:12 kapot` } : { code: 0, output: "" };
  };
  return { ran, gh, deps: { bin: "claude", signedIn: async () => true, pkg, gh: async (args: string[]) => (gh.push(args), "") } };
}

async function run(fails: Parameters<typeof tools>[0], also?: (cwd: string) => void, pkgJson?: string) {
  const root = project(pkgJson);
  const { id } = await addTask(root, "Fix", "Los het op.");
  const t = tools(fails);
  const end = ended(root, id);
  await startTask(root, id, { ...t.deps, spawn: claude(root, id, also) });
  return { root, id, task: await end, ...t };
}

it("marks the PR ready only after install, lint, typecheck, test and build pass", async () => {
  const { task, ran, gh, id } = await run({});
  expect(ran).toEqual(["new:install", "new:run lint", "new:run typecheck", "new:run test", "new:run build"]); // no e2e, no deploy
  expect(gh).toEqual([["pr", "ready", `rigora/${id}`]]);
  expect(task).toMatchObject({ state: "pr", checks: [{ name: "lint", ok: true }, { name: "typecheck", ok: true }, { name: "test", ok: true }, { name: "build", ok: true }] });
  expect(task.note).toBeUndefined();
});

it("keeps a draft with what is open when a check fails, and checks again on a click", async () => {
  const { root, id, task, gh } = await run({ new: ["typecheck"] });
  expect(task).toMatchObject({ state: "draft", note: "typecheck faalt (src/a.ts:12)" });
  expect(gh).toEqual([["pr", "ready", `rigora/${id}`, "--undo"]]);
  expect(existsSync(worktreeOf(root, id))).toBe(true); // the user goes on in this folder
  expect(existsSync(`${worktreeOf(root, id)}-base`)).toBe(false);

  const again = tools();
  const end = ended(root, id);
  await checkTask(root, id, again.deps);
  expect(await end).toMatchObject({ state: "pr" });
  expect(again.gh).toEqual([["pr", "ready", `rigora/${id}`]]);
  expect(existsSync(worktreeOf(root, id))).toBe(true);
});

it("does not hold the PR back for a check that failed before the task too, but names it", async () => {
  const { task, ran } = await run({ new: ["build"], base: ["build"] });
  expect(ran.slice(-2)).toEqual(["base:install", "base:run build"]);
  expect(task).toMatchObject({ state: "pr", checks: expect.arrayContaining([{ name: "build", ok: false, before: true, place: "src/a.ts:12" }]) });
});

it("stays a draft when nothing can be proven", async () => {
  expect((await run({ new: ["install"] })).task).toMatchObject({ state: "draft", note: expect.stringMatching(/^installeren lukte niet/) });
  expect((await run({ new: ["build"], base: ["install"] })).task).toMatchObject({ state: "draft" }); // cannot tell if it failed before
  expect((await run({}, undefined, "{}")).task).toMatchObject({ state: "draft", note: expect.stringMatching(/^geen lint/) });
  const only = JSON.stringify({ scripts: { test: "x" } });
  expect((await run({ new: ["test"], base: ["test"] }, undefined, only)).task).toMatchObject({ state: "draft", note: expect.stringMatching(/ook niet vóór/) });
});

it("sees work that is not committed or not on GitHub", async () => {
  expect((await run({}, (cwd) => writeFileSync(join(cwd, "los.txt"), "x"))).task).toMatchObject({ state: "draft", note: "niet alles is gecommit" });
  const ahead = (cwd: string) => void git(cwd, "commit", "-q", "--allow-empty", "-m", "later");
  expect((await run({}, ahead)).task).toMatchObject({ state: "draft", note: expect.stringMatching(/GitHub is anders/) });
});

it("says so when the PR cannot be marked ready", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  const end = ended(root, id);
  await startTask(root, id, { ...tools().deps, spawn: claude(root, id), gh: () => Promise.reject(new Error("geen verbinding")) });
  expect(await end).toMatchObject({ state: "draft", note: expect.stringMatching(/checks zijn groen.*geen verbinding/) });
});

it("stops with Stoppen, and starts the checks again after the app was closed", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  let at!: () => void;
  const started = new Promise<void>((r) => (at = r));
  const hang: Pkg = (_pm, _args, _cwd, signal) => new Promise((r) => (at(), signal?.addEventListener("abort", () => r({ code: 1, output: "" }))));
  const t = tools();
  await startTask(root, id, { ...t.deps, pkg: hang, spawn: claude(root, id) });
  await started;
  killTask(id); // as on closing the app: the state stays, nothing is judged
  await new Promise((r) => setTimeout(r, 300));
  expect((await readTasks(root))[0].state).toBe("check");
  expect(t.gh).toEqual([]);
  const end = ended(root, id);
  await pickUpTasks(root, t.deps);
  expect((await end).state).toBe("pr");

  const b = await addTask(root, "Nog een", "Doe dit.");
  const again = new Promise<void>((r) => (at = r));
  await startTask(root, b.id, { ...t.deps, pkg: hang, spawn: claude(root, b.id) });
  await again;
  await stopTask(root, b.id);
  killTask(b.id);
  await new Promise((r) => setTimeout(r, 300));
  expect((await readTasks(root)).find((x) => x.id === b.id)?.state).toBe("stopped");
});

it("passes only listed models and efforts to Claude Code", () => {
  setRunOptions({ model: "sonnet", effort: "max" });
  expect(claudeArgs("/p", "rigora/tabc123").slice(1, 5)).toEqual(["--model", "sonnet", "--effort", "max"]);
  setRunOptions(null);
  expect(runOptionsOf({ model: "--dangerously-skip-permissions", effort: "x" })).toEqual({ model: "opus", effort: "high" });
});
