import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Exec } from "@rigora/adapters";
import { buildIssues } from "@rigora/core";
import { expect, it } from "vitest";
import { formatSecurity, leaksOutdated, ownFile, readSecurity, reportFindings, scanAgain, scanLeaks, scanSecurity } from "./security.ts";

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
  expect(failed).toMatchObject({ error: "Semgrep stopped with code 2: rules could not be fetched" });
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
  expect(text).toContain("Semgrep CE: failed (Semgrep stopped with code 2: rules could not be fetched)");
  expect(text).not.toContain("a.env");
  expect(formatSecurity(o, new Set(), true)).toContain("critical Generic API Key in Git history  a.env:2 · commit abcdef1  (Gitleaks)");
  await expect(scanSecurity(root, exec, { semgrep: undefined, gitleaks: undefined, osv: undefined })).rejects.toThrow("No scanner installed");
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

it("wants a new scan for leaks only after a scan, and only when a lockfile changed since", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-leaks-"));
  const lock = join(root, "package-lock.json");
  writeFileSync(lock, "{}");
  expect(await leaksOutdated(root, "/bin/osv")).toBe(false); // never scanned: nothing goes to osv.dev by itself
  let code = 0;
  const ran: string[] = [];
  const exec: Exec = async (file) => (ran.push(file), { code, stdout: "{}", stderr: "x" });
  const at = (ms: number) => utimesSync(lock, new Date(ms), new Date(ms));
  at(Date.now() - 60_000);
  await scanLeaks(root, exec, "/bin/osv");
  expect(new Set(ran)).toEqual(new Set(["/bin/osv"])); // not Semgrep or Gitleaks
  await scanAgain(root, exec, (s) => `/bin/${s}`);
  expect(new Set(ran)).toEqual(new Set(["/bin/osv"])); // Semgrep and Gitleaks never ran here, so they do not start by themselves
  at(Date.now() - 60_000);
  expect(await leaksOutdated(root, "/bin/osv")).toBe(false);
  at(Date.now() + 5000);
  expect(await leaksOutdated(root, "/bin/osv")).toBe(false); // a time in the future does not scan forever
  expect(await leaksOutdated(root, "/bin/osv", Date.now() + 10_000)).toBe(true);
  at(Date.now() - 60_000);
  // A slow scan that started earlier does not write over a newer one.
  let release = () => {};
  const slow = scanLeaks(root, async () => (await new Promise<void>((r) => (release = r)), { code: 127, stdout: "", stderr: "old" }), "/bin/osv");
  await new Promise((r) => setTimeout(r, 20));
  await scanLeaks(root, exec, "/bin/osv");
  release();
  expect((await slow).runs.find((r) => r.source === "osv")?.error).toBeUndefined();
  code = 127;
  await scanLeaks(root, exec, "/bin/osv");
  expect(await leaksOutdated(root, "/bin/osv", Date.now() + 10_000)).toBe(false); // failed just now
  expect(await leaksOutdated(root, "/bin/osv", Date.now() + 11 * 60_000)).toBe(true);
});

it("reads a run saved with the Dutch texts as English", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-sec-nl-"));
  const file = (await import("node:crypto")).createHash("sha256").update(root).digest("hex").slice(0, 16);
  const old = { key: "osv:x", source: "osv", severity: "high", title: "Bekend lek in next", file: "package.json", fix: "Werk next bij naar 15.2.3 of nieuwer." };
  writeFileSync(join(process.env.RIGORA_CACHE_DIR!, `security-${file}-osv.json`), JSON.stringify({ source: "osv", ranAt: 1, findings: [old], resolved: [] }));
  const [run] = (await readSecurity(root)).runs;
  expect(run.findings[0]).toMatchObject({ title: "Known vulnerability in next", fix: "Update next to 15.2.3 or newer." });
});
