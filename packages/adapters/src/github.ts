import type { Ci, PullRequest } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

export type Run = (args: string[], cwd: string) => Promise<string>;

// A GUI app on macOS does not get the shell's PATH, so also look where Homebrew and the installers put tools.
// shortcut: on Windows only .exe is found; npm's .cmd shims need a shell, add that when Codex via npm must work there.
export const findBin = (name: string, extra: string[] = []) =>
  [...(process.env.PATH ?? "").split(delimiter), ...extra, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/snap/bin", join(homedir(), ".local", "bin")]
    .filter(Boolean) // an empty entry would mean the current folder
    .map((dir) => join(dir, process.platform === "win32" ? `${name}.exe` : name))
    .find((p) => existsSync(p));

const ghPath = () => findBin("gh", [join(process.env.ProgramFiles ?? "C:\\Program Files", "GitHub CLI")]);

export const ghRun: Run = async (args, cwd) => {
  const gh = ghPath();
  if (!gh) throw new GhMissing();
  return (await promisify(execFile)(gh, args, { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 20_000 })).stdout;
};

export class GhMissing extends Error {
  constructor() {
    super("GitHub CLI (gh) is not installed");
  }
}

type Check = { __typename?: string; name?: string; context?: string; status?: string; conclusion?: string; state?: string; startedAt?: string };

// Latest run per check: a rollup also holds older runs of the same check.
export function ciOf(checks: Check[] | undefined): Ci | undefined {
  if (!checks?.length) return undefined;
  const latest = new Map<string, Check>();
  for (const c of checks) {
    const name = c.name ?? c.context ?? "";
    const seen = latest.get(name);
    if (!seen || (c.startedAt ?? "") > (seen.startedAt ?? "")) latest.set(name, c);
  }
  const states = [...latest.values()].map((c) => {
    const v = (c.conclusion || c.state || c.status || "").toUpperCase();
    if (["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(v)) return "failed";
    if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(v)) return "passed";
    return "running";
  });
  return states.includes("failed") ? "failed" : states.includes("running") ? "running" : "passed";
}

const runCi = (run: { status?: string; conclusion?: string } | undefined): Ci | undefined =>
  !run ? undefined : run.status !== "completed" ? "running" : ["success", "neutral", "skipped"].includes(run.conclusion ?? "") ? "passed" : "failed";

export interface GitHubState {
  prs: Map<string, PullRequest>; // by head branch
  ci: Map<string, Ci>; // latest workflow run per branch without a pull request
  protected?: boolean;
}

// Open pull requests with CI, the latest run on the given branches, and branch protection of the default branch.
export async function readGitHub(root: string, defaultBranch: string, runBranches: string[], run: Run = ghRun): Promise<GitHubState> {
  const list = JSON.parse(
    await run(["pr", "list", "--state", "open", "--limit", "100", "--json", "number,title,url,isDraft,headRefName,baseRefName,statusCheckRollup,mergeStateStatus"], root),
  ) as { number: number; title: string; url: string; isDraft: boolean; headRefName: string; baseRefName: string; statusCheckRollup?: Check[]; mergeStateStatus?: string }[];
  const prs = new Map(
    list.map((p) => {
      const ci = ciOf(p.statusCheckRollup);
      return [p.headRefName, { number: p.number, title: p.title, url: p.url, draft: p.isDraft, base: p.baseRefName, ci, ready: !p.isDraft && p.mergeStateStatus === "CLEAN" }] as const;
    }),
  );
  const ci = new Map<string, Ci>();
  await Promise.all(
    runBranches.map(async (branch) => {
      const runs = JSON.parse(await run(["run", "list", "--branch", branch, "--limit", "1", "--json", "status,conclusion"], root)) as { status?: string; conclusion?: string }[];
      const state = runCi(runs[0]);
      if (state) ci.set(branch, state);
    }),
  );
  const isProtected = await run(["api", `repos/{owner}/{repo}/branches/${encodeURIComponent(defaultBranch)}`, "--jq", ".protected"], root).then(
    (out) => out.trim() === "true",
    () => undefined, // needs admin rights on some plans; leave it out
  );
  return { prs, ci, protected: isProtected };
}
