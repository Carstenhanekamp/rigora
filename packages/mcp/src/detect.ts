import { runScanner, scannerPath } from "@rigora/adapters";
import { buildIssues, readMemory } from "@rigora/core";
import { ProjectIndex } from "@rigora/index";
import type { TaskProblem } from "@rigora/protocol";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isIssueKey } from "./taskPrompt.ts";
import { git } from "./verifyTask.ts";

// "The problem is no longer detected" (plan 0068): the same detection that found it, run again on a throwaway copy of the project (at).
// from: the commit the work started from. The copy goes there when Semgrep still finds the same rule in the same file: a key ends with
// the nth hit, so only fewer hits than at the start say that one is solved.
// later: a live site, a domain, a CI run or the Git history, which a branch cannot show; also when the scanner is missing or fails.
export async function detectProblems(at: string, keys: string[], from?: string, scan: typeof runScanner = runScanner, has = scannerPath): Promise<TaskProblem[]> {
  const known = keys.filter(isIssueKey);
  const ruleOf = (k: string) => k.slice(0, k.lastIndexOf(":")); // a Semgrep key ends with the nth hit of a rule in a file
  const indexed = known.some((k) => /^(index|payload|memory):/.test(k)) ? await fromIndex(at).catch(() => undefined) : undefined;
  const scanned = async (s: "semgrep" | "osv") => (known.some((k) => k.startsWith(`scanner:${s}:`)) && has(s) ? scan(s, at).then((f) => f.map((x) => `scanner:${x.key}`), () => undefined) : undefined);
  const [semgrep, osv] = await Promise.all([scanned("semgrep"), scanned("osv")]);
  const count = (list: string[], key: string) => list.filter((k) => ruleOf(k) === ruleOf(key)).length;
  const unsure = !!semgrep && !!from && known.some((k) => k.startsWith("scanner:semgrep:") && count(semgrep, k));
  const before = unsure ? await git(at, ["checkout", "--force", "--detach", from]).then(() => scanned("semgrep"), () => undefined) : undefined;
  const gone = new Map<string, number>(); // per rule and file, how many hits went away: a key's number shifts when an earlier hit is solved
  return known.map((key): TaskProblem => {
    const found = /^(index|payload|memory):/.test(key) ? indexed : key.startsWith("scanner:osv:") ? osv : undefined;
    if (found) return { key, state: found.includes(key) ? "open" : "gone" };
    if (!key.startsWith("scanner:semgrep:") || !semgrep) return { key, state: "later" };
    if (!count(semgrep, key)) return { key, state: "gone" };
    if (!before?.includes(key)) return { key, state: "later" }; // not in the code at the start: only in the user's own folder
    const rule = ruleOf(key);
    const left = gone.get(rule) ?? count(before, key) - count(semgrep, key);
    gone.set(rule, left - 1);
    return { key, state: left > 0 ? "gone" : "open" };
  });
}

async function fromIndex(at: string): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), "rigora-index-")); // the copy is gone in a minute, so its index is not kept either
  const index = new ProjectIndex(at, dir);
  try {
    await index.update();
    return buildIssues(index.componentInfo(), null, [], [], [], await readMemory(at), await index.payloadIssues()).map((i) => i.key);
  } finally {
    index.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
