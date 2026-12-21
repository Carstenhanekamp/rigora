import type { Ci, CiLog, MergedPull, PullRequest } from "@rigora/protocol";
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

type Check = { __typename?: string; name?: string; workflowName?: string; context?: string; status?: string; conclusion?: string; state?: string; startedAt?: string };

// Latest run per check: a rollup also holds older runs of the same check. Two workflows can both have a job "test".
export function ciOf(checks: Check[] | undefined): Ci | undefined {
  if (!checks?.length) return undefined;
  const latest = new Map<string, Check>();
  for (const c of checks) {
    const name = `${c.workflowName ?? ""}\n${c.name ?? c.context ?? ""}`;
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
  previews: Preview[]; // newest first
  merged: Map<string, MergedPull>; // by the newest commit of the branch that was merged
}

export interface Preview {
  sha: string;
  ref?: string;
  url: string;
}

const DEPLOYMENTS = "query($owner:String!,$name:String!){repository(owner:$owner,name:$name){deployments(first:50,orderBy:{field:CREATED_AT,direction:DESC}){nodes{environment commitOid ref{name} latestStatus{state environmentUrl}}}}}";

// Preview addresses from GitHub deployments (decision 0056), newest first. Inactive counts: GitHub marks a preview
// inactive once another branch deploys to the same shared environment (Vercel's "Preview"), and its address still works.
export function previewsOf(raw: string): Preview[] {
  type Node = { environment?: string; commitOid?: string; ref?: { name?: string } | null; latestStatus?: { state?: string; environmentUrl?: string } | null };
  const nodes: Node[] = JSON.parse(raw)?.data?.repository?.deployments?.nodes ?? [];
  return nodes.flatMap((n) => {
    const url = n.latestStatus?.environmentUrl ?? "";
    const live = ["SUCCESS", "INACTIVE"].includes(n.latestStatus?.state ?? "");
    return live && n.commitOid && /^https:\/\/\S+$/.test(url) && !/^prod/i.test(n.environment ?? "") ? [{ sha: n.commitOid, ref: n.ref?.name, url }] : [];
  });
}

// Open pull requests with CI, the latest run on the given branches, and branch protection of the default branch.
export async function readGitHub(root: string, defaultBranch: string, runBranches: string[], run: Run = ghRun): Promise<GitHubState> {
  // Alongside the rest; a repository without deployments, or an answer that does not parse, has no previews.
  const previews = run(["api", "graphql", "-F", "owner={owner}", "-F", "name={repo}", "-f", `query=${DEPLOYMENTS}`], root)
    .then(previewsOf)
    .catch(() => []);
  // A squash leaves the branch's own commits unmerged for Git, so the pull request has to say it.
  const merged = run(["pr", "list", "--state", "merged", "--limit", "50", "--json", "number,title,url,mergedAt,headRefOid"], root)
    .then((out) => new Map((JSON.parse(out) as { number: number; title: string; url: string; mergedAt: string; headRefOid: string }[]).map((p) => [p.headRefOid, { number: p.number, title: p.title, url: p.url, at: Date.parse(p.mergedAt) }] as const)))
    .catch(() => new Map<string, MergedPull>());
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
  return { prs, ci, protected: isProtected, previews: await previews, merged: await merged };
}

const ANSI = /(?:\x1b|\^\[)\[[0-9;]*m/g; // gh prints the escape as a literal ^[
const STAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z ?/;
const ERROR_MARK = "##[error]";

// The part of a `gh run view --log-failed` log that says why: from the first failing test or error near the end
// up to the last error mark, at most 40 lines (the start and the last error kept); without one, the last 25 lines.
// Lines are cut at 300 characters, so one minified line cannot flood an MCP answer.
export function ciExcerpt(raw: string): { job?: string; lines: string[] } {
  const rows: { text: string; error: boolean; job?: string }[] = [];
  let job: string | undefined;
  for (const line of raw.split(/\r?\n/)) {
    const m = /^([^\t]*)\t[^\t]*\t(.*)$/.exec(line); // job \t step \t text
    if (m) job = m[1];
    const text = (m ? m[2] : line).replace(STAMP, "").replace(ANSI, "").trimEnd().slice(0, 300);
    if (/^##\[(end)?group\]/.test(text) || (!text && !rows.at(-1)?.text)) continue;
    rows.push(text.startsWith(ERROR_MARK) ? { text: text.slice(ERROR_MARK.length), error: true, job } : { text, error: false, job });
  }
  while (rows.length && !rows.at(-1)!.text) rows.pop();
  if (!rows.length) return { job: undefined, lines: [] };
  const last = rows.findLastIndex((r) => r.error);
  const end = last < 0 ? rows.length - 1 : last;
  const first = rows.findIndex((r, i) => i >= end - 60 && i < end && (r.error || /^\s*FAIL\b|error TS\d+/.test(r.text)));
  const start = first >= 0 ? first : Math.max(0, end - 24);
  const cut = rows.slice(start, end + 1).map((r) => r.text);
  return { job: rows[end].job, lines: cut.length > 40 ? [...cut.slice(0, 35), "…", ...cut.slice(-4)] : cut };
}

// The log of the latest run on a branch when it failed (as runCi counts it, cancelled included), cut to the lines around the error.
// shortcut: ghRun's 20 s timeout also covers downloading the log; give it its own timeout if large runs fail here.
export async function readCiLog(root: string, branch: string, run: Run = ghRun): Promise<CiLog | undefined> {
  const [failed] = JSON.parse(
    await run(["run", "list", "--branch", branch, "--limit", "1", "--json", "databaseId,url,workflowName,status,conclusion"], root),
  ) as { databaseId: number; url: string; workflowName: string; status?: string; conclusion?: string }[];
  if (runCi(failed) !== "failed") return undefined;
  const { job, lines } = ciExcerpt(await run(["run", "view", String(failed.databaseId), "--log-failed"], root));
  return { url: failed.url, workflow: failed.workflowName, job, lines };
}
