import type { ComponentInfo, GitOverview, Issue } from "@rigora/protocol";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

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

export async function readIgnored(root: string): Promise<Ignored> {
  try {
    const list = JSON.parse(await readFile(file(root), "utf8"));
    return Array.isArray(list) ? list.filter((x) => typeof x?.key === "string") : [];
  } catch {
    return []; // missing or broken: nothing ignored
  }
}

// Written through a temporary file, so a crash never leaves half a list.
export async function setIgnored(root: string, key: string, ignored: boolean): Promise<void> {
  const list = (await readIgnored(root)).filter((x) => x.key !== key);
  if (ignored) list.push({ key, at: Date.now() });
  await mkdir(join(root, ".rigora"), { recursive: true });
  const tmp = `${file(root)}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(list, null, 2) + "\n");
  await rename(tmp, file(root));
}

export const withIgnored = (issues: Issue[], ignored: Ignored): Issue[] => {
  const keys = new Set(ignored.map((x) => x.key));
  return issues.map((i) => ({ ...i, ignored: keys.has(i.key) }));
};
