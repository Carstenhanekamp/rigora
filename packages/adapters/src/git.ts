import type { GitBranch, GitCommit, GitFile, Who } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const git = async (cwd: string, args: string[]) => (await exec("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout;
const ok = async (cwd: string, args: string[]) => git(cwd, args).then((out) => out.trim(), () => undefined);

const DAYS = 14;
const MAX_BRANCHES = 30;
const FS = "\x1f"; // between fields
const RS = "\x1e"; // between records

// Claude Code adds a co-author trailer or a footer; that marks the commit as Claude's.
export function whoOf(email: string, message: string, me?: string): Who {
  if (/co-authored-by:\s*claude/i.test(message) || /generated with \[?claude code/i.test(message)) return "claude";
  return me && email.toLowerCase() === me.toLowerCase() ? "you" : "other";
}

export interface GitLocal {
  defaultBranch: string;
  remoteUrl?: string;
  branches: GitBranch[];
  commits: GitCommit[];
}

// Branches, and the commits of the last DAYS days, each on the lane of the first branch that has it:
// see below for how lanes are chosen.
export async function readGit(root: string): Promise<GitLocal | undefined> {
  if ((await ok(root, ["rev-parse", "--is-inside-work-tree"])) !== "true") return undefined;
  const me = await ok(root, ["config", "user.email"]);
  const current = await ok(root, ["branch", "--show-current"]);
  const remoteUrl = await ok(root, ["remote", "get-url", "origin"]);

  const refs = (await git(root, ["for-each-ref", "refs/heads", "--sort=-committerdate", `--format=%(refname:short)${FS}%(objectname)${FS}%(committerdate:unix)${FS}%(authorname)${FS}%(authoremail:trim)${FS}%(contents)${RS}`]))
    .split(RS)
    .map((r) => r.replace(/^\n/, ""))
    .filter(Boolean)
    .map((r) => {
      const [name, head, date, author, email, message = ""] = r.split(FS);
      return { name, head, date: Number(date) * 1000, author, email, message };
    });
  if (refs.length === 0) return undefined; // no commits yet

  const remoteHead = (await ok(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]))?.replace(/^origin\//, "");
  const names = refs.map((r) => r.name);
  const defaultBranch = [remoteHead, "main", "master", current].find((n): n is string => !!n && names.includes(n)) ?? names[0];
  const order = (n: string) => (n === defaultBranch ? 0 : n === "staging" ? 1 : 2);
  // Compare with what the remote has: a local default branch is often behind after merging on GitHub.
  const base = (await ok(root, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${defaultBranch}`])) ? `origin/${defaultBranch}` : defaultBranch;
  const picked = refs.sort((a, b) => order(a.name) - order(b.name)).slice(0, MAX_BRANCHES); // sort is stable: recency stays within a group

  // The default branch row shows what the remote has, for the same reason.
  if (base !== defaultBranch) {
    const out = await ok(root, ["log", "-1", `--format=%H${FS}%ct${FS}%an${FS}%ae${FS}%B`, base]);
    const row = picked.find((r) => r.name === defaultBranch);
    if (out && row) {
      const [head, date, author, email, message = ""] = out.split(FS);
      Object.assign(row, { head, date: Number(date) * 1000, author, email, message });
    }
  }

  const branches: GitBranch[] = await Promise.all(
    picked.map(async (r) => {
      const counts = r.name === defaultBranch ? "0\t0" : await ok(root, ["rev-list", "--left-right", "--count", `${base}...${r.name}`]);
      const [behind, ahead] = (counts ?? "0\t0").split(/\s+/).map(Number);
      return {
        name: r.name,
        head: r.head,
        subject: r.message.split("\n")[0],
        author: r.author,
        who: whoOf(r.email, r.message, me),
        date: r.date,
        current: r.name === current,
        ahead,
        behind,
      };
    }),
  );

  // All commits of the window, once. Each lane takes its branch's first-parent chain until it meets a commit
  // already on a lane: the default branch first, then staging, then the shortest chains, so a branch stacked
  // on another, or already merged, still keeps its own commits.
  const out = await git(root, ["log", `--since=${DAYS}.days`, `--format=%H${FS}%P${FS}%an${FS}%ae${FS}%at${FS}%B${RS}`, base, ...branches.map((b) => b.head), "--"]);
  const records = new Map<string, GitCommit>();
  for (const r of out.split(RS)) {
    const rec = r.replace(/^\n/, "");
    if (!rec) continue;
    const [hash, parents, author, email, at, message = ""] = rec.split(FS);
    const [subject, ...rest] = message.trim().split("\n");
    records.set(hash, { hash, parents: parents.split(" ").filter(Boolean), subject, body: rest.join("\n").trim(), author, who: whoOf(email, message, me), date: Number(at) * 1000, lane: "" });
  }
  const chain = (head: string) => {
    const list: GitCommit[] = [];
    for (let c = records.get(head); c && !c.lane && !list.includes(c); c = records.get(c.parents[0])) list.push(c);
    return list;
  };
  const claim = (b: GitBranch) => chain(b.head).forEach((c) => (c.lane = b.name));
  const [first, ...rest] = branches; // the default branch is first
  claim(first);
  for (const b of rest.map((b) => [b, b.name === "staging" ? -1 : chain(b.head).length] as const).sort((x, y) => x[1] - y[1])) claim(b[0]);
  const hashes = [...records.keys()]; // git log order: children before parents
  const commits = [...records.values()].filter((c) => c.lane);
  // Newest first; rev-list's order (children before parents) breaks ties, as after a rebase.
  const rank = new Map(hashes.map((h, i) => [h, i]));
  commits.sort((a, b) => b.date - a.date || rank.get(a.hash)! - rank.get(b.hash)!);
  return { defaultBranch, remoteUrl, branches, commits };
}

// Changed files of one commit with line counts, against its first parent.
export async function readCommitFiles(root: string, hash: string): Promise<GitFile[]> {
  if (!/^[0-9a-f]{7,40}$/i.test(hash)) throw new Error(`Not a commit: ${hash}`);
  const out = await git(root, ["show", "--numstat", "--format=", "--first-parent", hash]);
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [added, removed, ...path] = line.split("\t");
      return { path: path.join("\t"), added: added === "-" ? -1 : Number(added), removed: removed === "-" ? -1 : Number(removed) };
    });
}

export async function fetchRemote(root: string): Promise<void> {
  await git(root, ["fetch", "--prune"]);
}

// "git@github.com:owner/repo.git" or "https://github.com/owner/repo" → "github.com/owner/repo"
export function remoteName(url?: string): string | undefined {
  const m = url?.match(/^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/]+@)([^/:]+)[/:](.+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : undefined;
}
