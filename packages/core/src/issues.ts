import type { ComponentInfo, GitOverview, Issue } from "@rigora/protocol";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeJson } from "./write.ts";

// Every finding as one kind of object (project document 2.5). Errors first, then newest first.
export function buildIssues(components: ComponentInfo[] | undefined, git: GitOverview | null | undefined): Issue[] {
  const issues: Issue[] = [];
  for (const b of git?.branches ?? [])
    if (b.ci === "failed")
      issues.push({
        key: `git:ci-failed:${b.name}`,
        source: "git",
        severity: "error",
        title: `CI mislukt op ${b.name}`,
        place: { branch: b.name, url: b.pr?.url },
        area: "git",
        at: b.date,
      });
  const byKey = new Map((components ?? []).map((c) => [`${c.file}#${c.name}`, c]));
  for (const c of components ?? []) {
    if (!c.duplicate) continue;
    const original = c.similar.map((s) => byKey.get(s.key)!).find((o) => o.usedIn.length > c.usedIn.length);
    issues.push({
      key: `index:near-duplicate:${c.file}#${c.name}`,
      source: "index",
      severity: "warning",
      title: original ? `${c.name} lijkt op ${original.name}` : `${c.name} lijkt op een ander component`,
      place: { file: c.file },
      area: "components",
    });
  }
  const rank = { error: 0, warning: 1 };
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity] || (b.at ?? 0) - (a.at ?? 0));
}

type Ignored = { key: string; at: number }[];
const file = (root: string) => join(root, ".rigora", "ignored.json");

function parse(text: string): Ignored {
  const list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error("ignored.json is not a list");
  return list.filter((x) => typeof x?.key === "string");
}

// For showing: a missing or broken file means nothing is ignored.
export async function readIgnored(root: string): Promise<Ignored> {
  return readFile(file(root), "utf8").then(parse).catch(() => []);
}

// Writes run one after another, so two quick clicks never lose one. A broken file (a merge conflict, say)
// is left alone with an error instead of being replaced by a list of one.
let queue: Promise<unknown> = Promise.resolve();
export function setIgnored(root: string, key: string, ignored: boolean): Promise<void> {
  const run = queue.then(async () => {
    const text = await readFile(file(root), "utf8").catch((e) => (e.code === "ENOENT" ? "[]" : Promise.reject(e)));
    let list: Ignored;
    try {
      list = parse(text).filter((x) => x.key !== key);
    } catch {
      throw new Error(`${file(root)} kan niet worden gelezen; los het eerst op (bijvoorbeeld een mergeconflict)`);
    }
    if (ignored) list.push({ key, at: Date.now() });
    await writeJson(file(root), list);
  });
  queue = run.catch(() => {});
  return run;
}

export const withIgnored = (issues: Issue[], ignored: Ignored): Issue[] => {
  const keys = new Set(ignored.map((x) => x.key));
  return issues.map((i) => ({ ...i, ignored: keys.has(i.key) }));
};
