import { baseRef, GhMissing, ghRun, readGit, runPackage, type Run } from "@rigora/adapters";
import { cacheDir } from "@rigora/index";
import type { TaskCheck, TaskProblem } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { mkdir, open as openFile, rm, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { detectProblems } from "./detect.ts";
import { git, leftOf, verifyTask, type Pkg } from "./verifyTask.ts";

// rigora_check (plan 0070): Rigora judges the work of an agent in the agent's own folder. It runs the project's checks on the
// last commit, against the branch its pull request goes into, and stops first when the work cannot be judged fairly.

export const MAX_FILES = 300; // more than any one task needs; the source of plan 0070 changed 892
export type Judged = { stop?: string; branch?: string; base?: string; pr?: string; commit?: string; checks: TaskCheck[]; open: string[]; problems: TaskProblem[]; deploy: string[] };
const out = (cwd: string, args: string[]) => git(cwd, args).then((r) => r.stdout.trim(), () => undefined);

// The folder Rigora knows the project by: the main folder of the repository, also when the agent works in a worktree of it.
export async function mainFolder(folder: string): Promise<string> {
  const common = await out(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!common) throw new Error("This folder is not in a Git repository");
  const own = await out(folder, ["rev-parse", "--path-format=absolute", "--git-dir"]);
  if (own === common || basename(common) !== ".git") return folder; // the main folder itself, as the app knows it; or a bare repository
  return resolve(dirname(common), (await out(folder, ["rev-parse", "--show-prefix"])) ?? ""); // resolve: no trailing slash, the key of the task file
}

export async function judge(folder: string, o: { issues?: string[]; large?: boolean; gh?: Run; pkg?: Pkg; detect?: typeof detectProblems; say?: (line: string) => Promise<void> } = {}): Promise<Judged> {
  const none = { checks: [], open: [], problems: [], deploy: [] };
  const stop = (why: string, more: Partial<Judged> = {}): Judged => ({ ...none, ...more, stop: why });
  const branch = await out(folder, ["branch", "--show-current"]);
  if (!branch) return stop("the folder is not on a branch; work on a branch of its own");
  const left = await leftOf(folder);
  if (left === undefined) return stop("Git could not say what changed in this folder", { branch });
  if (left.length) return stop(`not committed: ${left.slice(0, 3).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}. Commit first`, { branch });

  // The pull request's own base when there is one: that is where the work goes. Else the project's base branch (decision 0106).
  const gh = o.gh ?? ghRun;
  let unknown = false;
  const pull = await gh(["pr", "view", branch, "--json", "url,state,baseRefName,headRefOid"], folder).then(
    (t) => JSON.parse(t) as { url: string; state: string; baseRefName: string; headRefOid: string },
    (e: Error & { stderr?: string }) => void (unknown = !(e instanceof GhMissing) && !/no pull requests? found|no git remotes|none of the git remotes/i.test(`${e.stderr ?? ""} ${e.message}`)),
  );
  // Guessing the base is what plan 0070 is against: without an answer there is nothing fair to compare with.
  if (unknown) return stop("GitHub did not answer, so the base of a pull request on this branch is unknown. Check the GitHub login (gh auth status) and try again", { branch });
  const open = pull?.state === "OPEN" ? pull : undefined;
  const name = open?.baseRefName ?? (await readGit(folder))?.defaultBranch;
  if (!name) return stop("there is no base branch to compare with", { branch });
  if (name === branch) return stop(`this is ${name} itself; work on a branch of its own`, { branch, base: name });
  const base = await baseRef(folder, name);
  const commit = (await git(folder, ["rev-parse", "HEAD"])).stdout.trim();
  const seen = { branch, base: name, commit, ...(open ? { pr: open.url } : {}) };
  if (open && open.headRefOid !== commit) return stop("the pull request on GitHub has another commit than this folder. Push first, or pull what is there", seen);

  const from = await out(folder, ["merge-base", base, "HEAD"]);
  if (!from) return stop(`this branch has no commit in common with ${name}`, seen);
  // A commit with exactly the files of a commit on the base did not start from it: it copied it (the source of plan 0070).
  const trees = new Set((await out(folder, ["log", "--format=%T", "-n", "5000", base]))?.split("\n"));
  trees.delete((await out(folder, ["rev-parse", `${from}^{tree}`])) ?? ""); // back where it started: nothing to judge, said below
  let copy: string | undefined;
  for (const [hash, tree] of ((await out(folder, ["log", "--no-merges", "--format=%h %T", `${from}..HEAD`])) ?? "").split("\n").map((l) => l.split(" "))) {
    if (!trees.has(tree) || (await out(folder, ["rev-parse", `${hash}^^{tree}`])) === tree) continue; // an empty commit keeps its parent's files
    copy = hash;
    break;
  }
  if (copy) return stop(`commit ${copy} has exactly the files of a commit on ${name}: it copies ${name} instead of starting from it, or it is already merged. Start a new branch from ${name} and put only the real change on it`, seen);
  const files = (await out(folder, ["diff", "--name-only", from, "HEAD"]))?.split("\n").filter(Boolean).length ?? 0;
  if (!files) return stop(`there is nothing on this branch that ${name} does not have`, seen);
  if (files > MAX_FILES && !o.large) return stop(`the change touches ${files} files compared with ${name}. Check that the branch started from ${name}; pass large when the user wants a change this size`, seen);

  // One check of a folder at a time, also from another MCP process: the clean copy it runs in has one place.
  const at = join(cacheDir(), "checks", createHash("sha256").update(folder).digest("hex").slice(0, 16));
  const lock = `${at}.lock`;
  await mkdir(dirname(lock), { recursive: true });
  const age = await stat(lock).then((s) => Date.now() - s.mtimeMs, () => -1);
  if (age > 3 * 3600_000) await rm(lock, { force: true }); // left by a process that died; no check takes this long
  const held = await openFile(lock, "wx").then((h) => h.close().then(() => false), (e: NodeJS.ErrnoException) => (e.code === "EEXIST" ? true : Promise.reject(e)));
  if (held) return stop("a check of this folder is already running", seen);
  try {
    const prefix = (await out(folder, ["rev-parse", "--show-prefix"])) ?? "";
    const keys = o.issues ?? [];
    const say = async (line: string) => o.say?.(line);
    const proof = await verifyTask(folder, { base, branch, pr: false, prefix, at }, say, o.pkg ?? runPackage, undefined, undefined, keys.length ? (p) => (o.detect ?? detectProblems)(p, keys, from) : undefined);
    if (proof.commit !== commit) return stop("work was added during the check; check again", seen);
    return { ...seen, checks: proof.checks, open: proof.open, problems: proof.problems, deploy: proof.deploy };
  } finally {
    await rm(lock, { force: true });
  }
}

// A few lines for the agent: what was checked, and what it must do now.
export function formatJudged(j: Judged): string {
  const where = j.branch && j.base ? ` ${j.branch}${j.commit ? ` at ${j.commit.slice(0, 7)}` : ""}, compared with ${j.base}` : "";
  if (j.stop) return `Rigora stopped${where}: ${j.stop}. Nothing was checked. Tell the user if you cannot solve this yourself.`;
  const checks = j.checks.map((c) => `${c.name} ${c.ok ? "passes" : c.before ? "fails, also before this branch" : "fails"}${c.place ? ` (${c.place})` : ""}`);
  const problems = j.problems.length ? [`${j.problems.filter((p) => p.state !== "open").length} of ${j.problems.length} problems are gone`] : [];
  return [
    `Rigora checked${where}: ${j.open.length ? "not ready" : "ready"}.`,
    ...[...checks, ...problems].map((l) => `- ${l}`),
    ...(j.open.length ? [`Still open: ${j.open.join("; ")}. Solve this, commit, and call rigora_check again.`] : [j.pr ? "Tell the user it is ready for review." : "Open a draft pull request into " + j.base + "."]),
  ].join("\n");
}
