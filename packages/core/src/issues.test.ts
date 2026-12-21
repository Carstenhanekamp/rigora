import type { ComponentInfo, Finding, GitOverview } from "@rigora/protocol";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildIssues, groupKeys, groupPackages, readIgnored, setIgnored, withIgnored } from "./issues.ts";

const comp = (name: string, usedIn: string[], similar: string[] = [], duplicate = false): ComponentInfo => ({
  name,
  file: `components/${name}.tsx`,
  exported: true,
  props: [],
  propTypes: [],
  variants: [],
  shape: "",
  screen: false,
  usedIn,
  similar: similar.map((k) => ({ key: `components/${k}.tsx#${k}`, reason: "name" as const })),
  duplicate,
  example: { props: {}, from: "type" },
});

const git = {
  defaultBranch: "main",
  github: { state: "ok" },
  commits: [],
  branches: [
    { name: "main", head: "a", subject: "", author: "", who: "you", date: 1, current: true, ahead: 0, behind: 0, ci: "passed" },
    { name: "feature/blog", head: "b", subject: "", author: "", who: "claude", date: 2, current: false, ahead: 1, behind: 0, ci: "failed" },
  ],
} satisfies GitOverview;

describe("issues", () => {
  it("lists failing CI as errors and copies as warnings", () => {
    const issues = buildIssues([comp("Button", ["/", "/shop"], ["PrimaryButton"]), comp("PrimaryButton", ["/"], ["Button"], true)], git);
    expect(issues.map((i) => [i.severity, i.title, i.area, i.key])).toEqual([
      ["error", "CI failed on feature/blog", "git", "git:ci-failed:feature/blog:b"],
      ["warning", "PrimaryButton looks like Button", "components", "index:near-duplicate:components/PrimaryButton.tsx#PrimaryButton"],
    ]);
    expect(buildIssues(undefined, null)).toEqual([]);
  });

  it("lists decisions that still miss their reason", () => {
    const item = (id: string, title: string, kind: "decision" | "plan" = "decision") => ({ id, kind, title, path: id, load: "request" as const, size: 1, date: 5 });
    const items = [item(".rigora/memory/0004-rybbit.md", "0004 Rybbit voor bezoekers"), item(".rigora/memory/0005-done.md", "0005: Done"), item(".rigora/plans/0001-x.md", "Plan 0001: X", "plan")];
    const texts = new Map(items.map((i) => [i.id, i.id.includes("done") ? "## Choice\nPayload" : "## Choice\n[NOG INVULLEN]"]));
    expect(buildIssues(undefined, null, [], [], [], { items, texts })).toEqual([
      { key: "memory:unfilled:.rigora/memory/0004-rybbit.md", source: "memory", severity: "warning", title: "Decision without a reason: Rybbit voor bezoekers", place: { file: ".rigora/memory/0004-rybbit.md" }, area: "memory", at: 5 },
    ]);
  });

  it("makes one row per package version, with the version that fixes every leak", async () => {
    const leak = (id: string, pkg: string, severity: "high" | "low", fix?: string): Finding => ({ key: `osv:${id}:${pkg}`, source: "osv", rule: id, title: `Leak ${id}`, severity, file: "package-lock.json", package: pkg, ...(fix ? { fix: id === "f" ? `Werk x bij naar ${fix} of nieuwer.` : `Update x to ${fix} or newer.` } : {}) });
    const all = buildIssues([], { ...git, branches: [] }, [], [leak("a", "@p/db@3.9.0", "low", "3.9.1"), leak("b", "@p/db@3.9.0", "high", "3.10.0"), leak("c", "@p/db@3.9.0", "low", "3.9.2"), leak("d", "tar@7.5.1", "low"), leak("e", "tar@7.5.1", "low", "7.6.0"), leak("f", "tar@6.0.0", "low", "6.1.0")]);
    const rows = groupPackages(all);
    expect(rows.map((r) => [r.title, r.severity, r.package?.fix, r.leaks?.length])).toEqual([
      ["@p/db 3.9.0 · 3 vulnerabilities", "error", "3.10.0", 3], // 3.10 is newer than 3.9
      ["tar 7.5.1 · 2 vulnerabilities", "warning", undefined, 2], // one leak has no fix
      ["tar 6.0.0 · 1 vulnerability", "warning", "6.1.0", 1], // a saved scan from before plan 0064 has a Dutch sentence
    ]);
    const root = mkdtempSync(join(tmpdir(), "rigora-issues-"));
    await setIgnored(root, ["scanner:osv:a:@p/db@3.9.0", "scanner:osv:b:@p/db@3.9.0"], true);
    const split = groupPackages(withIgnored(all, await readIgnored(root))).filter((r) => r.package!.name === "@p/db");
    expect(split.map((r) => [r.ignored, r.leaks!.length])).toEqual([[true, 2], [false, 1]]); // a leak that was not ignored still shows
    expect(new Set(split.map((r) => r.key)).size).toBe(2);
  });

  it("puts what is dangerous first, and makes one row of a key that is in several commits", () => {
    const f = (source: Finding["source"], key: string, more: Partial<Finding> = {}): Finding => ({ key, source, rule: "r", severity: "high", title: key, ...more }) as Finding;
    const page = { site: "https://shop.example", checkedAt: 9, issues: [{ rule: "title-missing", severity: "error", title: "Title missing", paths: ["/"] }] };
    const list = buildIssues(undefined, git, [], [f("gitleaks", "gitleaks:stripe:lib/pay.ts:c1:4", { title: "Stripe key", commit: "c1", file: "lib/pay.ts" }), f("gitleaks", "gitleaks:stripe:lib/pay.ts:c2:4", { title: "Stripe key", commit: "c2", file: "lib/pay.ts" })], [page as never]);
    expect([...new Set(list.map((i) => i.area))]).toEqual(["security", "git", "findability"]);
    const rows = groupKeys(list);
    expect(rows[0]).toMatchObject({ title: "Stripe key · 2 commits", key: "scanner:gitleaks:key:stripe:lib/pay.ts" });
    expect(rows[0].leaks!.map((l) => l.key)).toEqual(["scanner:gitleaks:stripe:lib/pay.ts:c1:4", "scanner:gitleaks:stripe:lib/pay.ts:c2:4"]);
  });

  it("keeps ignores in the repo and survives a broken file", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-issues-"));
    expect(await readIgnored(root)).toEqual([]);
    await setIgnored(root, "git:ci-failed:x:b", true, "known");
    await setIgnored(root, "git:ci-failed:x:b", true, "known"); // twice stays once
    expect((await readIgnored(root)).map((x) => x.key)).toEqual(["git:ci-failed:x:b"]);
    const marked = withIgnored(buildIssues([], { ...git, branches: [{ ...git.branches[1], name: "x" }] }), await readIgnored(root));
    expect(marked[0]).toMatchObject({ ignored: true, reason: "known", ignoredAt: expect.any(Number) });
    const next = withIgnored(buildIssues([], { ...git, branches: [{ ...git.branches[1], name: "x", head: "c" }] }), await readIgnored(root));
    expect(next[0].ignored).toBeFalsy(); // the next failed build is not hidden
    await setIgnored(root, "git:ci-failed:x:b", false);
    expect(JSON.parse(readFileSync(join(root, ".rigora", "ignored.json"), "utf8"))).toEqual([]);
  });

  it("keeps every ignore when clicks overlap, and leaves a broken file alone", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-issues-"));
    await Promise.all(["a", "b", "c"].map((k) => setIgnored(root, k, true)));
    expect((await readIgnored(root)).map((x) => x.key).sort()).toEqual(["a", "b", "c"]);
    expect(readdirSync(join(root, ".rigora"))).toEqual(["ignored.json"]); // no temp files left

    const broken = mkdtempSync(join(tmpdir(), "rigora-issues-"));
    mkdirSync(join(broken, ".rigora"));
    const conflict = '<<<<<<< HEAD\n[{"key":"a","at":1}]\n=======\n[]\n>>>>>>> other\n';
    writeFileSync(join(broken, ".rigora", "ignored.json"), conflict);
    expect(await readIgnored(broken)).toEqual([]);
    await expect(setIgnored(broken, "z", true)).rejects.toThrow("cannot be read");
    expect(readFileSync(join(broken, ".rigora", "ignored.json"), "utf8")).toBe(conflict);
  });
});
