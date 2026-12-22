import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { formatBranchScan, readBranchScan, scanBranch } from "./branchScan.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-branchscan-"));
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd }).toString().trim();

// Semgrep as far as the scan uses it: a finding for each file that holds "eval".
const exec = async (_bin: string, _args: string[], cwd: string) => {
  const results = ["a.ts", "b.ts"].filter((f) => existsSync(join(cwd, f)) && readFileSync(join(cwd, f), "utf8").includes("eval")).map((path) => ({ check_id: "eval", path, start: { line: 1 }, extra: { message: `eval in ${path}.`, severity: "ERROR" } }));
  return { code: results.length ? 1 : 0, stdout: JSON.stringify({ results }), stderr: "" };
};
const only = (s: string) => (s === "semgrep" ? "semgrep" : undefined);

it("says what is new and what is fixed on a branch, without touching the folder", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "rigora-branchscan-root-")));
  git(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, "a.ts"), "eval(x)");
  writeFileSync(join(root, "b.ts"), "ok");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "start");
  git(root, "switch", "-q", "-c", "feature");
  writeFileSync(join(root, "a.ts"), "ok");
  writeFileSync(join(root, "b.ts"), "eval(y)");
  git(root, "commit", "-qam", "swap");
  git(root, "switch", "-q", "main");
  writeFileSync(join(root, "a.ts"), "not committed");

  const s = await scanBranch(root, "feature", { exec, find: only });
  expect(s).toMatchObject({ branch: "feature", base: "main", same: 0, errors: [] });
  expect(s.added.map((f) => f.file)).toEqual(["b.ts"]);
  expect(s.fixed.map((f) => f.file)).toEqual(["a.ts"]);
  expect(formatBranchScan(s)).toMatch(/^feature at \w{7} compared with main: 1 new, 1 fixed, 0 on both\.\nNew on this branch:\n- high · eval in b\.ts\. · b\.ts:1/);
  expect(await readBranchScan(root, "feature")).toEqual(s);
  expect(git(root, "status", "--short")).toBe("M a.ts"); // the user's folder as it was
  expect(git(root, "worktree", "list").split("\n")).toHaveLength(1);
  await expect(scanBranch(root, "main", { exec, find: only })).rejects.toThrow(/base branch/);
  await expect(scanBranch(root, "--upload-pack=x", { exec, find: only })).rejects.toThrow(/Not a branch/);
});
