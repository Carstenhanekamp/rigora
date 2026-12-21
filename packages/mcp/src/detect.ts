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
// from: the commit the work started from. What is not found any more is only gone when it was there; else it stood in files the user
// has not pushed, which this copy does not have. The copy goes there for a second look, which costs a second scan.
// later: that, and a live site, a domain, a CI run or the Git history, which a branch cannot show; also when a scanner is missing or fails.
export async function detectProblems(at: string, keys: string[], from: string, scan: typeof runScanner = runScanner, has = scannerPath): Promise<TaskProblem[]> {
  const known = keys.filter(isIssueKey);
  const now = await look(at, known, scan, has);
  const isSemgrep = (k: string) => k.startsWith("scanner:semgrep:");
  // A Semgrep key ends with the nth hit of a rule in a file, which shifts when an earlier one is solved: only fewer hits than at the start count.
  const unsure = known.filter((k) => now(k) && (isSemgrep(k) || !now(k)!.includes(k)));
  const before = unsure.length ? await git(at, ["checkout", "--force", "--detach", from]).then(() => look(at, unsure, scan, has), () => undefined) : undefined;
  const ruleOf = (k: string) => k.slice(0, k.lastIndexOf(":"));
  const count = (list: string[], key: string) => list.filter((k) => ruleOf(k) === ruleOf(key)).length;
  const gone = new Map<string, number>(); // per rule and file, how many hits went away
  return known.map((key): TaskProblem => {
    const found = now(key);
    if (!found) return { key, state: "later" };
    if (!isSemgrep(key) && found.includes(key)) return { key, state: "open" };
    const start = before?.(key);
    if (!start?.includes(key)) return { key, state: "later" };
    if (!isSemgrep(key)) return { key, state: "gone" };
    const rule = ruleOf(key);
    const left = gone.get(rule) ?? count(start, key) - count(found, key);
    gone.set(rule, left - 1);
    return { key, state: left > 0 ? "gone" : "open" };
  });
}

// Everything the sources of these keys find in this copy; per key the list it belongs in, or nothing when that source could not look.
async function look(at: string, keys: string[], scan: typeof runScanner, has: typeof scannerPath) {
  const isIndex = (k: string) => /^(index|payload|memory):/.test(k);
  const scanned = async (s: "semgrep" | "osv") => (keys.some((k) => k.startsWith(`scanner:${s}:`)) && has(s) ? scan(s, at).then((f) => f.map((x) => `scanner:${x.key}`), () => undefined) : undefined);
  const [indexed, semgrep, osv] = [keys.some(isIndex) ? await fromIndex(at).catch(() => undefined) : undefined, ...(await Promise.all([scanned("semgrep"), scanned("osv")]))];
  return (key: string) => (isIndex(key) ? indexed : key.startsWith("scanner:osv:") ? osv : key.startsWith("scanner:semgrep:") ? semgrep : undefined);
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
