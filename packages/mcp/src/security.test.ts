import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Exec } from "@rigora/adapters";
import { buildIssues } from "@rigora/core";
import { expect, it } from "vitest";
import { formatSecurity, ownFile, readSecurity, reportFindings, scanSecurity } from "./security.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-sec-cache-"));

const leak = (file: string) => ({ RuleID: "generic-api-key", Description: "Generic API Key", File: file, StartLine: 2, Commit: "abcdef1234" });
const semgrep = (n: number) => JSON.stringify({ results: Array.from({ length: n }, (_, i) => ({ check_id: `rule${i}`, path: "app/x.ts", start: { line: i + 1 }, extra: { message: `Problem ${i}`, severity: "WARNING" } })) });

it("keeps the last run per source, marks what is gone as resolved, and answers in short lines", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-sec-"));
  let leaks = [leak("a.env"), leak("b.env")];
  let semgrepFails = false;
  const exec: Exec = async (bin, args) => {
    if (bin.endsWith("gitleaks")) {
      const report = args[args.indexOf("--report-path") + 1];
      (await import("node:fs")).writeFileSync(report, JSON.stringify(leaks));
      return { code: 0, stdout: "", stderr: "" };
    }
    return semgrepFails ? { code: 2, stdout: "", stderr: "rules could not be fetched" } : { code: 0, stdout: semgrep(2), stderr: "" };
  };
  const paths = { semgrep: "/bin/semgrep", gitleaks: "/bin/gitleaks", osv: undefined };

  let o = await scanSecurity(root, exec, paths);
  expect(o.runs.map((r) => [r.source, r.findings.length])).toEqual([["semgrep", 2], ["gitleaks", 2]]);

  // The next scan: one leak removed, Semgrep cannot fetch its rules.
  leaks = [leak("a.env")];
  semgrepFails = true;
  o = await scanSecurity(root, exec, paths);
  const gitleaks = o.runs.find((r) => r.source === "gitleaks")!;
  expect(gitleaks.resolved.map((f) => f.file)).toEqual(["b.env"]);
  const failed = o.runs.find((r) => r.source === "semgrep")!;
  expect(failed).toMatchObject({ error: "Semgrep stopte met code 2: rules could not be fetched" });
  expect(failed.findings).toHaveLength(2); // the last findings stay

  // An AI audit reports, then reports again with one finding fixed.
  await reportFindings(root, "security-review", [{ title: "SQL met ongefilterde invoer", severity: "high", file: "app/api/x.ts", line: 31 }, { title: "Geen rate limit", severity: "medium" }]);
  const twice = await reportFindings(root, "security-review", [{ title: "SQL", severity: "high", file: "a.ts", line: 3 }, { title: "SQL", severity: "high", file: "a.ts", line: 9 }]);
  expect(twice.findings).toHaveLength(2); // two hits of one rule in one file stay two
  await reportFindings(root, "security-review", [{ title: "SQL met ongefilterde invoer", severity: "high", file: "app/api/x.ts", line: 31 }, { title: "Geen rate limit", severity: "medium" }]);
  const again = await reportFindings(root, "security-review", [{ title: "Geen rate limit", severity: "medium" }]);
  expect(again.resolved.map((f) => f.title)).toEqual(["SQL met ongefilterde invoer"]);
  await expect(reportFindings(root, "gitleaks", [])).rejects.toThrow("through its scanner");

  o = await readSecurity(root);
  const all = o.runs.flatMap((r) => r.findings);
  const issues = buildIssues([], null, [], all);
  expect(issues.find((i) => i.source === "scanner" && i.title.startsWith("Generic"))).toMatchObject({ severity: "error", area: "security", key: "scanner:gitleaks:generic-api-key:a.env:abcdef1:2" });
  expect(issues.filter((i) => i.severity === "warning")).toHaveLength(3);

  const text = formatSecurity(o, new Set(["scanner:gitleaks:generic-api-key:a.env:abcdef1:2"]));
  expect(text.split("\n")[0]).toBe("3 open: 0 critical, 0 high, 3 medium, 0 low.");
  expect(text).toContain("Semgrep CE: failed (Semgrep stopte met code 2: rules could not be fetched)");
  expect(text).not.toContain("a.env");
  expect(formatSecurity(o, new Set(), true)).toContain("critical Generic API Key in Git-geschiedenis  a.env:2 · commit abcdef1  (Gitleaks)");
  await expect(scanSecurity(root, exec, { semgrep: undefined, gitleaks: undefined, osv: undefined })).rejects.toThrow("Geen scanner geïnstalleerd");
});

it("leaves out files inside a nested worktree or repo", () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-own-"));
  mkdirSync(join(root, ".claude", "worktrees", "a", "src"), { recursive: true });
  writeFileSync(join(root, ".claude", "worktrees", "a", ".git"), "gitdir: elsewhere");
  const own = ownFile(root);
  expect(own("package-lock.json")).toBe(true);
  expect(own("src/lib/crypto.ts")).toBe(true);
  expect(own(undefined)).toBe(true);
  expect(own(".claude/worktrees/a/package-lock.json")).toBe(false);
  expect(own(".claude/worktrees/a/src/x.ts")).toBe(false);
});
