import type { Finding, Severity } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { findBin } from "./github.ts";

// Beveiliging (plan 0011): free scanners that run on this computer. Rigora runs what is installed; it never downloads them (yet).

export type Scanner = "semgrep" | "gitleaks" | "osv";
export const SCANNERS: Scanner[] = ["semgrep", "gitleaks", "osv"];
const BIN: Record<Scanner, string> = { semgrep: "semgrep", gitleaks: "gitleaks", osv: "osv-scanner" };

export type Exec = (bin: string, args: string[], cwd: string) => Promise<{ code: number; stdout: string; stderr: string }>;

const liveExec: Exec = (bin, args, cwd) =>
  new Promise((resolve, reject) =>
    execFile(bin, args, { cwd, timeout: 15 * 60_000, maxBuffer: 256 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = typeof error?.code === "number" ? error.code : error ? -1 : 0;
      if (code !== -1) resolve({ code, stdout, stderr });
      else reject(new Error(error?.killed ? `${bin} duurde langer dan 15 minuten en is gestopt` : tooLong(`${bin} kon niet starten: ${error?.message ?? ""}`, 200))); // not started, or killed by the timeout
    }),
  );

export const scannerPath = (s: Scanner) => findBin(BIN[s]);

// Paths in findings are relative to the project, with /.
const rel = (root: string, p: string) => (isAbsolute(p) ? relative(root, p) : p.replace(/^\.[\\/]/, "")).split(sep).join("/");
const tooLong = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// The key has no line number, so an edit above a finding keeps its status (and a false positive stays ignored):
// the nth time a rule hits a file. Semgrep's own fingerprint needs a login.
export function parseSemgrep(text: string, root: string): Finding[] {
  const levels: Record<string, Severity> = { CRITICAL: "critical", ERROR: "high", HIGH: "high", WARNING: "medium", MEDIUM: "medium", INFO: "low", LOW: "low" };
  const seen = new Map<string, number>();
  const results: any[] = [...(JSON.parse(text).results ?? [])].sort((a, b) => String(a.path).localeCompare(String(b.path)) || (a.start?.line ?? 0) - (b.start?.line ?? 0));
  return results.map((r: any): Finding => {
    const file = rel(root, r.path);
    const rule = String(r.check_id);
    const message = String(r.extra?.message ?? rule).trim();
    const n = (seen.get(`${rule}:${file}`) ?? 0) + 1;
    seen.set(`${rule}:${file}`, n);
    return {
      key: `semgrep:${rule}:${file}:${n}`,
      source: "semgrep",
      rule,
      title: tooLong(message.split(/(?<=\.)\s/)[0], 120),
      severity: levels[r.extra?.severity] ?? "low",
      file,
      line: r.start?.line,
      detail: tooLong(message),
      ...(r.extra?.fix ? { fix: tooLong(String(r.extra.fix)) } : {}),
    };
  });
}

// Every leaked secret is critical: it works for anyone who can read the repo (memory 0014). Gitleaks redacts the value.
export function parseGitleaks(text: string): Finding[] {
  return (JSON.parse(text || "[]") as any[]).map((l): Finding => ({
    key: `gitleaks:${l.RuleID}:${l.File}:${String(l.Commit).slice(0, 7)}:${l.StartLine}`,
    source: "gitleaks",
    rule: String(l.RuleID),
    title: `${l.Description || l.RuleID} in Git-geschiedenis`,
    severity: "critical",
    file: String(l.File).split(sep).join("/"),
    line: l.StartLine,
    commit: String(l.Commit).slice(0, 7),
    fix: "Trek de sleutel in bij de dienst en maak een nieuwe; de oude blijft in de Git-geschiedenis staan.",
  }));
}

const fromScore = (score: number): Severity => (score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : "low");
const LEVELS: Record<string, Severity> = { CRITICAL: "critical", HIGH: "high", MODERATE: "medium", MEDIUM: "medium", LOW: "low" };

// One finding per group of aliases (a GHSA and its CVE are the same problem).
export function parseOsv(text: string, root: string): Finding[] {
  const out: Finding[] = [];
  for (const result of JSON.parse(text || "{}").results ?? []) {
    const file = rel(root, result.source?.path ?? "");
    for (const p of result.packages ?? []) {
      const { name, version } = p.package ?? {};
      const vulns: any[] = p.vulnerabilities ?? [];
      const groups: any[] = p.groups?.length ? p.groups : vulns.map((v) => ({ ids: [v.id] }));
      for (const g of groups) {
        const v = vulns.find((x) => g.ids.includes(x.id)) ?? { id: g.ids[0] };
        const score = Number.parseFloat(g.max_severity);
        const fixed = (v.affected ?? [])
          .filter((a: any) => a.package?.name === name)
          .flatMap((a: any) => a.ranges ?? [])
          .flatMap((r: any) => r.events ?? [])
          .map((e: any) => e.fixed)
          .find(Boolean);
        out.push({
          key: `osv:${v.id}:${name}:${file}`, // no version: an update that is still vulnerable stays the same finding
          source: "osv",
          rule: v.id,
          title: tooLong(v.summary || `Bekend lek in ${name}`, 120),
          severity: LEVELS[String(v.database_specific?.severity).toUpperCase()] ?? (Number.isFinite(score) ? fromScore(score) : "medium"),
          file,
          package: `${name}@${version}`,
          detail: tooLong(`${v.id}${v.aliases?.length ? ` (${v.aliases.join(", ")})` : ""}: ${v.summary ?? v.details ?? ""}`),
          ...(fixed ? { fix: `Werk ${name} bij naar ${fixed} of nieuwer.` } : {}),
        });
      }
    }
  }
  return out;
}

const failed = (name: string, r: { code: number; stderr: string }) => new Error(`${name} stopte met code ${r.code}: ${tooLong(r.stderr.trim().split("\n").pop() ?? "", 200)}`);

export async function runScanner(scanner: Scanner, root: string, exec: Exec = liveExec, bin = scannerPath(scanner)): Promise<Finding[]> {
  if (!bin) throw new Error(`${BIN[scanner]} is niet geïnstalleerd`);
  if (scanner === "semgrep") {
    // p/default: rules come from the registry; no code is sent (metrics off).
    const r = await exec(bin, ["scan", "--config", "p/default", "--json", "--metrics=off", "--quiet", "."], root);
    if (r.code !== 0 && r.code !== 1) throw failed("Semgrep", r);
    return parseSemgrep(r.stdout, root);
  }
  if (scanner === "gitleaks") {
    // shortcut: the Git history only; a secret in a file that is not committed yet is not seen. Add `gitleaks dir` when users ask.
    const dir = await mkdtemp(join(tmpdir(), "rigora-gitleaks-"));
    try {
      const report = join(dir, "report.json");
      const r = await exec(bin, ["detect", "--source", ".", "--report-format", "json", "--report-path", report, "--redact", "--no-banner", "--exit-code", "0"], root);
      if (r.code !== 0) throw failed("Gitleaks", r);
      return parseGitleaks(await readFile(report, "utf8").catch(() => "[]"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  // OSV-Scanner exits 1 when it finds something and 128 when there is no lockfile. v2 has `scan source`, v1 not.
  let r = await exec(bin, ["scan", "source", "-r", "--format", "json", "."], root);
  if (![0, 1, 128].includes(r.code) && /unknown|not defined|usage|no help topic|not found|no such file/i.test(r.stderr)) r = await exec(bin, ["-r", "--format", "json", "."], root);
  if (![0, 1, 128].includes(r.code)) throw failed("OSV-Scanner", r);
  return r.code === 128 ? [] : parseOsv(r.stdout, root);
}
