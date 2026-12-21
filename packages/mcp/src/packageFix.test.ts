import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { lockVersions, raiseRange, startPackageFix } from "./packageFix.ts";
import { canApply } from "./taskPrompt.ts";
import { readTasks } from "./tasks.ts";
import type { Pkg } from "./verifyTask.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-pkgfix-"));
Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });

it("only offers an update within the same line", () => {
  expect(canApply({ name: "next", version: "16.2.6", fix: "16.2.9" })).toBe(true);
  expect(canApply({ name: "@payloadcms/db-sqlite", version: "3.86.0", fix: "3.97.0" })).toBe(true);
  expect(canApply({ name: "next", version: "15.5.6", fix: "16.0.7" })).toBe(false); // a new major version
  expect(canApply({ name: "esbuild", version: "0.24.2", fix: "0.25.0" })).toBe(false); // on 0.x the minor is the line
  expect(canApply({ name: "esbuild", version: "0.25.0", fix: "0.25.10" })).toBe(true);
  expect(canApply({ name: "next", version: "16.2.6" })).toBe(false);
  expect(canApply({ name: "x; rm -rf", version: "1.0.0", fix: "1.0.1" })).toBe(false);
});

it("reads a package's versions from every lockfile", () => {
  const v = (text: string) => [...lockVersions(text, "next")].sort();
  expect(v("packages:\n\n  next@16.2.9:\n    resolution: {}\n  '@x/next@1.0.0':\n    x: y\n  next-auth@4.0.0:\n")).toEqual(["16.2.9"]); // pnpm
  expect(v('    "next": ["next@16.2.9", "", {}],')).toEqual(["16.2.9"]); // bun
  expect(v('"next@npm:^16.2.6":\n  version: 16.2.9\n  resolution: "next@npm:16.2.9"\n')).toEqual(["16.2.9"]); // yarn 2+
  expect(v('next@^16.2.6:\n  version "16.2.9"\n')).toEqual(["16.2.9"]); // yarn 1
  expect(v('"node_modules/next": {\n      "version": "16.2.9",\n "node_modules/x/node_modules/next": { "version": "16.2.6"')).toEqual(["16.2.6", "16.2.9"]); // npm
});

it("raises only a plain range that stands once", () => {
  const json = '{\n  "dependencies": {\n    "next": "^16.2.6",\n    "react": "19.0.0"\n  }\n}\n';
  expect(raiseRange(json, "next", "16.2.9")).toBe(json.replace("^16.2.6", "^16.2.9"));
  expect(raiseRange(json, "react", "19.0.1")).toContain('"react": "19.0.1"');
  expect(raiseRange('{"dependencies":{"next":"latest"}}', "next", "16.2.9")).toBeUndefined();
  expect(raiseRange('{"dependencies":{"next":"^16.2.6"},"peerDependencies":{"next":"^16.2.6"}}', "next", "16.2.9")).toBeUndefined();
});

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd }).toString().trim();
function project(lock: string) {
  const origin = realpathSync.native(mkdtempSync(join(tmpdir(), "rigora-pkgfix-origin-")));
  git(origin, "init", "-q", "--bare", "-b", "main");
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "rigora-pkgfix-root-")));
  git(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { lint: "eslint", typecheck: "tsc", build: "next build" }, dependencies: { next: "^16.2.6" } }, null, 2));
  writeFileSync(join(root, "pnpm-lock.yaml"), lock);
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "start");
  git(root, "remote", "add", "origin", origin);
  git(root, "push", "-q", "origin", "main");
  return root;
}
// GitHub as far as Apply fix uses it: a draft pull request on the pushed branch.
function github() {
  const calls: string[][] = [];
  const gh = async (args: string[], cwd?: string) => {
    calls.push(args);
    if (args[1] === "create") return "https://github.com/x/y/pull/9\n";
    if (args[1] === "view") return JSON.stringify({ url: "https://github.com/x/y/pull/9", state: "OPEN", baseRefName: "main", headRefOid: git(cwd!, "rev-parse", "HEAD") });
    return "";
  };
  return { gh, calls };
}
const installs = (to: string): Pkg => async (_pm, args, cwd) => {
  if (args.includes("--no-frozen-lockfile")) writeFileSync(join(cwd, "pnpm-lock.yaml"), `packages:\n  next@${to}:\n`);
  return { code: 0, output: "" };
};
const LEAKS = ["scanner:osv:GHSA-1:pnpm-lock.yaml:next@16.2.6", "scanner:osv:GHSA-2:pnpm-lock.yaml:next@16.2.6"];

it("updates the package on a branch from the base, checks it and opens a pull request", async () => {
  const root = project("packages:\n  next@16.2.6:\n");
  const { gh, calls } = github();
  const { task, done } = await startPackageFix(root, { name: "next", version: "16.2.6", fix: "16.2.9", keys: LEAKS }, { gh, pkg: installs("16.2.10"), detect: async () => [] });
  await expect(startPackageFix(root, { name: "next", version: "16.2.6", fix: "16.2.9", keys: LEAKS }, { gh })).rejects.toThrow(/already works on next/);
  await done;
  const t = (await readTasks(root)).find((x) => x.id === task.id)!;
  expect(t).toMatchObject({ state: "pr", own: true, branch: `rigora/${task.id}`, pr: "https://github.com/x/y/pull/9", issues: LEAKS, commit: git(root, "rev-parse", `origin/rigora/${task.id}`) });
  expect(git(root, "show", `origin/rigora/${task.id}:package.json`)).toContain('"next": "^16.2.9"');
  expect(git(root, "log", "-1", "--format=%s", `origin/rigora/${task.id}`)).toBe("Update next to 16.2.10");
  expect(calls.find((c) => c[1] === "create")).toEqual(expect.arrayContaining(["--draft", "--base", "main"]));
  expect(calls.at(-1)).toEqual(["pr", "ready", "https://github.com/x/y/pull/9"]);
  expect(git(root, "worktree", "list")).not.toContain(task.id);
});

it("fails, and pushes nothing, when the old version stays in the lockfile", async () => {
  const root = project("packages:\n  next@16.2.6:\n");
  const { gh, calls } = github();
  const stays: Pkg = async (_pm, args, cwd) => (args.includes("--no-frozen-lockfile") && writeFileSync(join(cwd, "pnpm-lock.yaml"), "packages:\n  next@16.2.6:\n  next@16.2.9:\n"), { code: 0, output: "" });
  const { task, done } = await startPackageFix(root, { name: "next", version: "16.2.6", fix: "16.2.9", keys: LEAKS }, { gh, pkg: stays });
  await done;
  expect((await readTasks(root)).find((x) => x.id === task.id)).toMatchObject({ state: "failed", note: expect.stringMatching(/still has next 16.2.6/) });
  expect(calls).toEqual([]);
  expect(git(root, "ls-remote", "origin", `rigora/${task.id}`)).toBe("");
});
