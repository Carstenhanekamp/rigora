import type { ComponentInfo, GitOverview } from "@rigora/protocol";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildIssues, readIgnored, setIgnored, withIgnored } from "./issues.ts";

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
      ["error", "CI mislukt op feature/blog", "git", "git:ci-failed:feature/blog"],
      ["warning", "PrimaryButton lijkt op Button", "components", "index:near-duplicate:components/PrimaryButton.tsx#PrimaryButton"],
    ]);
    expect(buildIssues(undefined, null)).toEqual([]);
  });

  it("lists decisions that still miss their reason", () => {
    const item = (id: string, title: string, kind: "decision" | "plan" = "decision") => ({ id, kind, title, path: id, load: "request" as const, size: 1, date: 5 });
    const items = [item(".rigora/memory/0004-rybbit.md", "0004 Rybbit voor bezoekers"), item(".rigora/memory/0005-done.md", "0005: Done"), item(".rigora/plans/0001-x.md", "Plan 0001: X", "plan")];
    const texts = new Map(items.map((i) => [i.id, i.id.includes("done") ? "## Choice\nPayload" : "## Choice\n[NOG INVULLEN]"]));
    expect(buildIssues(undefined, null, [], [], [], { items, texts })).toEqual([
      { key: "memory:unfilled:.rigora/memory/0004-rybbit.md", source: "memory", severity: "warning", title: "Besluit zonder reden: Rybbit voor bezoekers", place: { file: ".rigora/memory/0004-rybbit.md" }, area: "memory", at: 5 },
    ]);
  });

  it("keeps ignores in the repo and survives a broken file", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-issues-"));
    expect(await readIgnored(root)).toEqual([]);
    await setIgnored(root, "git:ci-failed:x", true);
    await setIgnored(root, "git:ci-failed:x", true); // twice stays once
    expect((await readIgnored(root)).map((x) => x.key)).toEqual(["git:ci-failed:x"]);
    const marked = withIgnored(buildIssues([], { ...git, branches: [{ ...git.branches[1], name: "x" }] }), await readIgnored(root));
    expect(marked[0].ignored).toBe(true);
    await setIgnored(root, "git:ci-failed:x", false);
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
    await expect(setIgnored(broken, "z", true)).rejects.toThrow("kan niet worden gelezen");
    expect(readFileSync(join(broken, ".rigora", "ignored.json"), "utf8")).toBe(conflict);
  });
});
