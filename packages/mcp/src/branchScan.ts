import { baseRef, readGit, runScanner, scannerPath, SCANNERS, type Exec, type Scanner } from "@rigora/adapters";
import { writeJson } from "@rigora/core";
import { cacheDir } from "@rigora/index";
import type { BranchScan, Finding } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { placeOf, sourceName } from "./security.ts";
import { git } from "./verifyTask.ts";

// Scans on any branch (plan 0070, step 6): the scanners that need no install run on a clean copy of the branch and of its base,
// so a row can say whether it is new on the branch or fixed on it. The user's folder is never touched.
// shortcut: the scanners only, not the index; a branch's code issues show once the folder is on that branch.

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const file = (root: string, branch: string) => join(cacheDir(), `branch-scan-${hash(root)}-${hash(branch)}.json`);

export const readBranchScan = (root: string, branch: string): Promise<BranchScan | undefined> =>
  readFile(file(root, branch), "utf8").then((t) => JSON.parse(t) as BranchScan, () => undefined);

// A finding keeps its key across copies (paths are relative), but a leak's key names the lockfile line, not the commit.
const same = (f: Finding) => f.key;

export async function scanBranch(root: string, branch: string, o: { exec?: Exec; find?: (s: Scanner) => string | undefined } = {}): Promise<BranchScan> {
  if (!/^[\w./-]+$/.test(branch) || branch.startsWith("-")) throw new Error("Not a branch name");
  const base = (await readGit(root))?.defaultBranch;
  if (!base) throw new Error("There is no base branch to compare with");
  if (branch === base) throw new Error(`${base} is the base branch: its findings are on the Security page`);
  const bins = SCANNERS.map((s) => [s, (o.find ?? scannerPath)(s)] as const).filter((x): x is [Scanner, string] => !!x[1]);
  if (!bins.length) throw new Error("No scanner installed. Install Semgrep CE, Gitleaks or OSV-Scanner and scan again.");
  await git(root, ["fetch", "-q", "origin", branch, base]).catch(() => {}); // offline: what was fetched last
  const prefix = (await git(root, ["rev-parse", "--show-prefix"])).stdout.trim();
  const at = (name: string) => join(cacheDir(), "worktrees", `${hash(root)}-scan-${name}-${Date.now().toString(36)}`);
  const copies = [await baseRef(root, branch), await baseRef(root, base)].map((ref) => ({ ref, dir: at(hash(ref)) }));
  const commit = (await git(root, ["rev-parse", "--verify", `${copies[0].ref}^{commit}`])).stdout.trim();
  try {
    for (const c of copies) await git(root, ["worktree", "add", "-q", "--detach", c.dir, c.ref]);
    const errors: BranchScan["errors"] = [];
    const run = (dir: string) =>
      Promise.all(bins.map(([s, bin]) => runScanner(s, join(dir, prefix), o.exec, bin).then((f) => ({ s, f }), (e: Error) => ({ s, f: undefined as Finding[] | undefined, error: e.message }))));
    const [mine, theirs] = await Promise.all(copies.map((c) => run(c.dir)));
    const added: Finding[] = [];
    const fixed: Finding[] = [];
    let kept = 0;
    for (const [n, a] of mine.entries()) {
      const b = theirs[n];
      if (!a.f || !b.f) {
        errors.push({ source: a.s, error: ("error" in a && a.error) || ("error" in b && b.error) || "did not run" });
        continue; // half a comparison would call everything new or fixed
      }
      const before = new Set(b.f.map(same));
      const now = new Set(a.f.map(same));
      added.push(...a.f.filter((f) => !before.has(same(f))));
      fixed.push(...b.f.filter((f) => !now.has(same(f))));
      kept += a.f.filter((f) => before.has(same(f))).length;
    }
    const scan: BranchScan = { branch, base, commit, ranAt: Date.now(), added, fixed, same: kept, errors };
    await writeJson(file(root, branch), scan);
    return scan;
  } finally {
    for (const c of copies) await git(root, ["worktree", "remove", "--force", c.dir]).catch(() => {});
  }
}

const SEVERITY = ["critical", "high", "medium", "low"];
const worst = (a: Finding, b: Finding) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity);
export function formatBranchScan(s: BranchScan): string {
  const line = (f: Finding) => `- ${f.severity} · ${f.title}${placeOf(f) ? ` · ${placeOf(f)}` : ""} (${sourceName[f.source]})`;
  return [
    `${s.branch} at ${s.commit.slice(0, 7)} compared with ${s.base}: ${s.added.length} new, ${s.fixed.length} fixed, ${s.same} on both.`,
    ...s.errors.map((e) => `${sourceName[e.source]} did not compare: ${e.error}`),
    ...(s.added.length ? ["New on this branch:", ...[...s.added].sort(worst).slice(0, 30).map(line)] : []),
    ...(s.fixed.length ? ["Fixed on this branch:", ...[...s.fixed].sort(worst).slice(0, 30).map(line)] : []),
  ].join("\n");
}
