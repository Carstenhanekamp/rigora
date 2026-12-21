import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { expect, it } from "vitest";
import { checkTask, claudeArgs, killTask, onTaskEnd, pickUpTasks, setRunOptions, startTask, worktreeOf, type Spawn } from "./runTask.ts";
import { NO_ACCESS, runOptionsOf } from "./taskPrompt.ts";
import { addTask, readTasks, reportTask, stopTask } from "./tasks.ts";
import type { Pkg } from "./verifyTask.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-verify-"));

setRunOptions({ review: false }); // the second review has its own tests

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd }).toString().trim();
const PKG = JSON.stringify({ scripts: { lint: "eslint", typecheck: "tsc", test: "vitest", build: "next build", "test:e2e": "playwright test", deploy: "x" } });

// A project with a GitHub-like origin, and a Claude that commits, pushes and reports a PR.
function project(pkg = PKG, at = "") {
  const origin = mkdtempSync(join(tmpdir(), "rigora-origin-"));
  git(origin, "init", "-q", "--bare", "-b", "main");
  const root = mkdtempSync(join(tmpdir(), "rigora-verify-root-"));
  git(root, "init", "-q", "-b", "main");
  mkdirSync(join(root, at), { recursive: true });
  writeFileSync(join(root, at, "package.json"), pkg);
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "start");
  git(root, "remote", "add", "origin", origin);
  git(root, "push", "-q", "origin", "main");
  return join(root, at);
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
const commit = async (cwd: string) => {
  writeFileSync(join(cwd, "fix.txt"), "x");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "fix");
  return { code: 0, output: "Klaar" };
};
const ended = (root: string, id: string) =>
  new Promise<Awaited<ReturnType<typeof readTasks>>[number]>((done) => onTaskEnd((r, t) => r === root && t.id === id && done(t)));

// Fails the named scripts, per commit: the task's ("new") or the one before it ("base").
function tools(fails: { new?: string[]; base?: string[] } = {}, during: (script: string) => void = () => {}) {
  const ran: string[] = [];
  const gh: string[][] = [];
  const pkg: Pkg = async (_pm, args, cwd) => {
    const top = git(cwd, "rev-parse", "--show-toplevel");
    expect(basename(top)).toMatch(/-check$/); // never in the task's folder
    const at = existsSync(join(top, "fix.txt")) ? "new" : "base";
    const name = args.at(-1)!;
    writeFileSync(join(cwd, "package.json"), "{}\n"); // a build that rewrites a tracked file
    during(name);
    ran.push(`${at}:${args.join(" ")}`);
    return fails[at]?.includes(name) ? { code: 1, output: `src/a.ts:12 kapot` } : { code: 0, output: "" };
  };
  return { ran, gh, deps: { bin: "claude", signedIn: async () => true, pkg, gh: async (args: string[]) => (args[1] === "view" || gh.push(args), "") } }; // view only reads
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
  expect(task).toMatchObject({ state: "draft", note: "typecheck fails (src/a.ts:12)" });
  expect(gh).toEqual([["pr", "ready", `rigora/${id}`, "--undo"]]);
  expect(existsSync(worktreeOf(root, id))).toBe(true); // the user goes on in this folder
  expect(existsSync(`${worktreeOf(root, id)}-check`)).toBe(false);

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
  expect((await run({ new: ["install"] })).task).toMatchObject({ state: "draft", note: expect.stringMatching(/^installing did not work/) });
  expect((await run({ new: ["build"], base: ["install"] })).task).toMatchObject({ state: "draft" }); // cannot tell if it failed before
  expect((await run({}, undefined, "{}")).task).toMatchObject({ state: "draft", note: expect.stringMatching(/^no lint/) });
  const only = JSON.stringify({ scripts: { test: "x" } });
  expect((await run({ new: ["test"], base: ["test"] }, undefined, only)).task).toMatchObject({ state: "draft", note: expect.stringMatching(/not even before/) });
});

it("sees work that is not committed or not on GitHub", async () => {
  expect((await run({}, (cwd) => writeFileSync(join(cwd, "los.txt"), "x"))).task).toMatchObject({ state: "draft", note: "not committed: los.txt" });
  expect((await run({}, (cwd) => writeFileSync(join(cwd, "next-env.d.ts"), "x"))).task.state).toBe("pr"); // Next writes it by itself
  const ahead = (cwd: string) => void git(cwd, "commit", "-q", "--allow-empty", "-m", "later");
  expect((await run({}, ahead)).task).toMatchObject({ state: "draft", note: expect.stringMatching(/branch on GitHub differs/) });
});

it("says so when the PR cannot be marked ready", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  const end = ended(root, id);
  await startTask(root, id, { ...tools().deps, spawn: claude(root, id), gh: () => Promise.reject(new Error("geen verbinding")) });
  expect(await end).toMatchObject({ state: "draft", note: expect.stringMatching(/checks are green.*geen verbinding/) });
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
  expect((await readTasks(root)).find((x) => x.id === b.id)?.state).toBe("draft"); // its pull request is still open on GitHub
});

it("passes only listed models and efforts to Claude Code", () => {
  setRunOptions({ model: "sonnet", effort: "max" });
  expect(claudeArgs("/p", "rigora/tabc123").slice(1, 5)).toEqual(["--model", "sonnet", "--effort", "max"]);
  setRunOptions({ review: false });
  expect(runOptionsOf({ model: "--dangerously-skip-permissions", effort: "x", review: 1 })).toEqual({ model: "opus", effort: "high", review: true });
});

it("lets no client change the branch or skip the checks of a run Rigora started", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  const t = tools({ new: ["test"] });
  const end = ended(root, id);
  const claims: Spawn = (_b, _a, cwd) => ({
    kill: () => {},
    done: (async () => {
      git(cwd, "commit", "-q", "--allow-empty", "-m", "fix");
      writeFileSync(join(cwd, "fix.txt"), "x");
      git(cwd, "add", ".");
      git(cwd, "commit", "-q", "-m", "fix");
      git(cwd, "push", "-q", "origin", `rigora/${id}`);
      await reportTask(root, id, { done: true, pr: "#3", branch: `origin/rigora/${id}` });
      return { code: 0, output: "" };
    })(),
  });
  await startTask(root, id, { ...t.deps, spawn: claims });
  expect(await end).toMatchObject({ state: "draft", branch: `rigora/${id}` });
});

it("does not check a task the user's own client finished", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  await startTask(root, id, { ...tools().deps, spawn: () => ({ kill: () => {}, done: Promise.resolve({ code: 1, output: "Not logged in" }) }) });
  for (let i = 0; i < 4000 && !(await readTasks(root))[0].note?.includes("sign in"); i++) await new Promise((r) => setTimeout(r, 25));
  await reportTask(root, id, { start: true }, "codex");
  expect((await reportTask(root, id, { done: true })).task.state).toBe("done");
});

it("does not mark ready what was pushed during the checks, and keeps edits made meanwhile", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  const dir = worktreeOf(root, id);
  const pushes = tools({}, (s) => {
    if (s !== "build") return;
    git(dir, "commit", "-q", "--allow-empty", "-m", "later");
    git(dir, "push", "-q", "origin", `rigora/${id}`);
  });
  let end = ended(root, id);
  await startTask(root, id, { ...pushes.deps, spawn: claude(root, id) });
  expect(await end).toMatchObject({ state: "draft", note: expect.stringMatching(/during the checks/) });
  expect(pushes.gh).toEqual([["pr", "ready", `rigora/${id}`, "--undo"]]);

  const b = await addTask(root, "Nog een", "Doe dit.");
  const edits = tools({}, (s) => s === "build" && writeFileSync(join(worktreeOf(root, b.id), "mijn.txt"), "werk"));
  end = ended(root, b.id);
  await startTask(root, b.id, { ...edits.deps, spawn: claude(root, b.id) });
  expect((await end).state).toBe("pr");
  await new Promise((r) => setTimeout(r, 300));
  expect(existsSync(join(worktreeOf(root, b.id), "mijn.txt"))).toBe(true);
});

it("takes in work pushed from another computer before it checks again", async () => {
  const { root, id } = await run({ new: ["test"] });
  const other = mkdtempSync(join(tmpdir(), "rigora-other-"));
  git(other, "clone", "-q", "-b", `rigora/${id}`, git(root, "remote", "get-url", "origin"), ".");
  git(other, "commit", "-q", "--allow-empty", "-m", "elders");
  git(other, "push", "-q");
  const end = ended(root, id);
  await checkTask(root, id, tools().deps);
  expect((await end).state).toBe("pr");
  expect(git(worktreeOf(root, id), "log", "-1", "--format=%s")).toBe("elders");
});

it("runs nothing when Stoppen comes right after Claude is done", async () => {
  const { root, id } = await run({ new: ["test"] });
  const t = tools();
  await checkTask(root, id, t.deps);
  await stopTask(root, id);
  killTask(id);
  await new Promise((r) => setTimeout(r, 400));
  expect((await readTasks(root))[0].state).toBe("draft"); // its pull request is still open on GitHub
  expect([t.ran, t.gh]).toEqual([[], []]);
});

it("runs the scripts of a project inside a monorepo, and installs where the lockfile is", async () => {
  const root = project(PKG, join("apps", "web"));
  const top = dirname(dirname(root));
  writeFileSync(join(top, "pnpm-lock.yaml"), "");
  git(top, "add", ".");
  git(top, "commit", "-q", "-m", "lock");
  git(top, "push", "-q", "origin", "main");
  const { id } = await addTask(root, "Fix", "Los het op.");
  const calls: string[] = [];
  const end = ended(root, id);
  await startTask(root, id, { ...tools().deps, pkg: async (pm, args, cwd) => (calls.push(`${pm} ${args.at(-1)} in ${basename(cwd)}`), { code: 0, output: "" }), spawn: claude(root, id) });
  expect((await end).state).toBe("pr");
  expect(calls[0]).toMatch(/^pnpm --frozen-lockfile in .*-check$/);
  expect(calls[1]).toBe("pnpm lint in web");
  expect(readdirSync(dirname(worktreeOf(root, id))).filter((n) => n.endsWith("-check"))).toEqual([]);
});

it("checks the work of a Claude that forgot to report", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  const t = tools();
  const end = ended(root, id);
  const quiet: Spawn = (_b, _a, cwd) => ({
    kill: () => {},
    done: (async () => {
      writeFileSync(join(cwd, "fix.txt"), "x");
      git(cwd, "add", ".");
      git(cwd, "commit", "-q", "-m", "fix");
      git(cwd, "push", "-q", "origin", `rigora/${id}`);
      return { code: 0, output: "Klaar" };
    })(),
  });
  await startTask(root, id, { ...t.deps, spawn: quiet, gh: async (a) => (a[1] === "view" || t.gh.push(a), a[1] === "list" ? "https://github.com/x/y/pull/9\n" : "") });
  expect(await end).toMatchObject({ state: "pr", pr: "https://github.com/x/y/pull/9" });

  // Not sure if there is a PR: no Klaar while one may still be a draft. Without a GitHub remote there is none.
  for (const [error, state] of [["error connecting to api.github.com", "draft"], ["none of the git remotes configured for this repository point to a known GitHub host", "done"]] as const) {
    const b = await addTask(root, "Nog een", "Los het op.");
    const stop = ended(root, b.id);
    await startTask(root, b.id, { ...tools().deps, spawn: (_b, _a, cwd) => ({ kill: () => {}, done: commit(cwd) }), gh: () => Promise.reject(new Error(error)) });
    expect((await stop).state).toBe(state);
  }
});

it("pushes and opens the pull request itself when Claude could not", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  const quiet: Spawn = (_b, _a, cwd) => ({ kill: () => {}, done: commit(cwd) }); // commits, but no push and no PR
  const first = ended(root, id);
  const refused = "Command failed: gh pr list\nGraphQL: Could not resolve to a Repository with the name 'x/y'. (repository)";
  await startTask(root, id, { ...tools().deps, spawn: quiet, gh: () => Promise.reject(new Error(refused)) });
  expect(await first).toMatchObject({ state: "draft", note: NO_ACCESS });

  // The user signed in and clicks Check again.
  const t = tools();
  const end = ended(root, id);
  await checkTask(root, id, { ...t.deps, gh: async (a) => (a[1] === "view" || t.gh.push(a), a[1] === "create" ? "https://github.com/x/y/pull/4\n" : "") });
  expect(await end).toMatchObject({ state: "pr", pr: "https://github.com/x/y/pull/4" });
  expect(git(root, "ls-remote", "origin", `refs/heads/rigora/${id}`)).not.toBe("");
  expect(t.gh.map((a) => a[1])).toEqual(["list", "create", "ready"]);
  expect(t.gh[1]).toEqual(expect.arrayContaining(["--draft", "--base", "main", "--head", `rigora/${id}`]));
});

it("compares with the old commit without build output of the new one", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  const end = ended(root, id);
  // build leaves a file Git does not track; typecheck fails on it, whatever the commit
  const pkg: Pkg = async (_pm, args, cwd) => {
    if (args.at(-1) === "build") writeFileSync(join(cwd, "types.gen"), "x");
    const wrong = existsSync(join(cwd, "fix.txt")) || existsSync(join(cwd, "types.gen"));
    return { code: args.at(-1) === "typecheck" && wrong ? 1 : 0, output: "" };
  };
  await startTask(root, id, { ...tools().deps, pkg, spawn: claude(root, id) });
  expect(await end).toMatchObject({ state: "draft", note: "typecheck fails" });
});

it("checks again right after Klaar voor review, while the folder is still being removed, and ends a merged PR", async () => {
  const root = project();
  const { id } = await addTask(root, "Fix", "Los het op.");
  const t = tools();
  const again = new Promise<void>((done, fail) => {
    let n = 0;
    onTaskEnd((r, task) => {
      if (r !== root || task.id !== id) return;
      if (n++) return expect([task.state, n]).toEqual(["done", 2]), done();
      expect(task.state).toBe("pr");
      checkTask(root, id, { ...t.deps, gh: async (a) => (a[1] === "view" ? "MERGED\n" : "") }).catch(fail); // the run is not over yet here
    });
  });
  await startTask(root, id, { ...t.deps, spawn: claude(root, id) });
  await again;
});
