import { runScanner, scannerPath, SCANNERS, type Exec, type Scanner } from "@rigora/adapters";
import { writeJson } from "@rigora/core";
import { cacheDir } from "@rigora/index";
import type { Finding, SecurityOverview, SecuritySource, Severity, SourceRun } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

// Beveiliging (plan 0011): the last run per source stays on this computer, never in the repo.
// One file per source: the app and the MCP server are separate processes, so a scan and an AI report never overwrite each other.
const cacheFile = (root: string, source: SecuritySource) => join(cacheDir(), `security-${createHash("sha256").update(root).digest("hex").slice(0, 16)}-${source}.json`);
const SOURCES: SecuritySource[] = ["semgrep", "gitleaks", "osv", "security-review", "cloudflare-audit", "aikido"];
export const AUDITS: SecuritySource[] = ["security-review", "cloudflare-audit", "aikido"];
export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

const readRuns = async (root: string): Promise<SourceRun[]> =>
  (await Promise.all(SOURCES.map((s) => readFile(cacheFile(root, s), "utf8").then((t) => JSON.parse(t) as SourceRun, () => undefined)))).filter((r) => !!r);

// A file inside a folder with its own .git (a worktree of an AI tool, a nested repo) is not this project's: a lockfile copy there
// would repeat every finding once per worktree.
export function ownFile(root: string): (file?: string) => boolean {
  const nested = new Map<string, boolean>();
  const isNested = (dir: string): boolean => {
    if (!nested.has(dir)) nested.set(dir, existsSync(join(root, ...dir.split("/"), ".git")) || (dir.includes("/") && isNested(dir.slice(0, dir.lastIndexOf("/")))));
    return nested.get(dir)!;
  };
  return (file) => !file || !file.includes("/") || !isNested(file.slice(0, file.lastIndexOf("/")));
}

export async function readSecurity(root: string): Promise<SecurityOverview> {
  const installed = Object.fromEntries(SCANNERS.map((s) => [s, !!scannerPath(s)])) as SecurityOverview["installed"];
  const own = ownFile(root);
  const runs = (await readRuns(root)).map((r) => ({ ...r, findings: r.findings.filter((f) => own(f.file)), resolved: r.resolved.filter((f) => own(f.file)) }));
  return { runs, installed };
}

const saveRuns = (root: string, fresh: SourceRun[]) => Promise.all(fresh.map((r) => writeJson(cacheFile(root, r.source), r)));

// A finding of the run before that is gone now is resolved. A failed run keeps the last findings and says why.
function nextRun(previous: SourceRun | undefined, source: SecuritySource, result: { findings: Finding[] } | { error: string }): SourceRun {
  if ("error" in result) return { source, ranAt: Date.now(), error: result.error, findings: previous?.findings ?? [], resolved: previous?.resolved ?? [] };
  const keys = new Set(result.findings.map((f) => f.key));
  return { source, ranAt: Date.now(), findings: result.findings, resolved: (previous?.findings ?? []).filter((f) => !keys.has(f.key)) };
}

// Runs every installed scanner, side by side.
export async function scanSecurity(root: string, exec?: Exec, paths: Partial<Record<Scanner, string | undefined>> = {}): Promise<SecurityOverview> {
  const old = await readRuns(root);
  const bins = SCANNERS.map((s) => [s, s in paths ? paths[s] : scannerPath(s)] as const).filter(([, bin]) => bin);
  if (!bins.length) throw new Error("Geen scanner geïnstalleerd. Installeer Semgrep CE, Gitleaks of OSV-Scanner en scan opnieuw.");
  const fresh = await Promise.all(
    bins.map(async ([s, bin]) =>
      nextRun(
        old.find((r) => r.source === s),
        s,
        await runScanner(s, root, exec, bin).then(
          (findings) => ({ findings }),
          (e: Error) => ({ error: e.message }),
        ),
      ),
    ),
  );
  await saveRuns(root, fresh);
  return readSecurity(root);
}

export type Reported = { title: string; severity: Severity; file?: string; line?: number; rule?: string; detail?: string; fix?: string };

// An AI audit or Aikido reports what it found; that replaces the source's last report.
export async function reportFindings(root: string, source: SecuritySource, reported: Reported[]): Promise<SourceRun> {
  if (!AUDITS.includes(source)) throw new Error(`${source} reports through its scanner, not by hand`);
  const seen = new Map<string, number>();
  const findings = reported.map((r): Finding => {
    const rule = r.rule || r.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || createHash("sha256").update(r.title).digest("hex").slice(0, 12);
    // Written by an AI: keep only paths inside the project.
    const file = r.file?.split("\\").join("/").replace(/^\.\//, "");
    const inside = file && !isAbsolute(file) && !/^[a-z]:/i.test(file) && !file.split("/").includes("..") ? file : undefined;
    // No line number in the key, so an edit above the finding keeps its status: the nth time a rule hits a file, like Semgrep.
    const base = `${source}:${rule}:${inside ?? ""}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { key: `${base}:${n}`, source, rule, title: r.title, severity: r.severity, ...(inside ? { file: inside } : {}), ...(inside && r.line ? { line: r.line } : {}), ...(r.detail ? { detail: r.detail } : {}), ...(r.fix ? { fix: r.fix } : {}) };
  });
  const run = nextRun((await readRuns(root)).find((r) => r.source === source), source, { findings: [...new Map(findings.map((f) => [f.key, f])).values()] });
  await saveRuns(root, [run]);
  return run;
}

export const sourceName: Record<SecuritySource, string> = { semgrep: "Semgrep CE", gitleaks: "Gitleaks", osv: "OSV-Scanner", "security-review": "Claude /security-review", "cloudflare-audit": "Cloudflare security-audit", aikido: "Aikido" };
const severityName: Record<Severity, string> = { critical: "critical", high: "high", medium: "medium", low: "low" };
export const placeOf = (f: Finding) => [f.file && (f.line ? `${f.file}:${f.line}` : f.file), f.package, f.commit && `commit ${f.commit}`].filter(Boolean).join(" · ");

// Counts first, then one line per open finding, worst first.
export function formatSecurity(o: SecurityOverview, ignored: Set<string>, all = false): string {
  const findings = o.runs.flatMap((r) => r.findings).filter((f) => all || !ignored.has(`scanner:${f.key}`));
  const missing = SCANNERS.filter((s) => !o.installed[s] && !o.runs.some((r) => r.source === s));
  const head = o.runs.length
    ? `${findings.length} ${all ? "findings" : "open"}: ${SEVERITIES.map((s) => `${findings.filter((f) => f.severity === s).length} ${severityName[s]}`).join(", ")}.`
    : "No scan yet.";
  const runs = o.runs.map((r) => `${sourceName[r.source]}: ${r.error ? `failed (${r.error})` : `${r.findings.length} found`}${r.ranAt ? `, ${new Date(r.ranAt).toISOString().slice(0, 16).replace("T", " ")}` : ""}`);
  const sorted = [...findings].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
  const MAX = 40;
  const lines = sorted.slice(0, MAX).map((f) => `${severityName[f.severity].padEnd(9)}${f.title}  ${placeOf(f)}  (${sourceName[f.source]}${ignored.has(`scanner:${f.key}`) ? ", ignored" : ""})${f.source === "osv" && f.fix ? `  ${f.fix}` : ""}`);
  if (sorted.length > MAX) lines.push(`… ${sorted.length - MAX} more.`);
  return [head, ...runs, ...(missing.length ? [`Not installed: ${missing.map((s) => sourceName[s]).join(", ")}.`] : []), ...lines].join("\n");
}
