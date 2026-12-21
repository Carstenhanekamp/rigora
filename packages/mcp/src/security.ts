import { runScanner, scannerPath, SCANNERS, type Exec, type Scanner } from "@rigora/adapters";
import { writeJson } from "@rigora/core";
import { cacheDir } from "@rigora/index";
import type { Finding, SecurityOverview, SecuritySource, Severity, SourceRun } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

// Beveiliging (plan 0011): the last run per source stays on this computer, never in the repo.
// One file per source: the app and the MCP server are separate processes, so a scan and an AI report never overwrite each other.
const cacheFile = (root: string, source: SecuritySource) => join(cacheDir(), `security-${createHash("sha256").update(root).digest("hex").slice(0, 16)}-${source}.json`);
const SOURCES: SecuritySource[] = ["semgrep", "gitleaks", "osv", "security-review", "cloudflare-audit", "aikido"];
export const AUDITS: SecuritySource[] = ["security-review", "cloudflare-audit", "aikido"];
export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

// A run saved before plan 0064 holds the scanners' Dutch texts; they read as the English ones now written.
const english = (f: Finding): Finding => ({
  ...f,
  title: f.title.replace(/ in Git-geschiedenis$/, " in Git history").replace(/^Bekend lek in /, "Known vulnerability in "),
  ...(f.fix ? { fix: f.fix.replace(/^Werk (.+) bij naar (.+) of nieuwer\.$/, "Update $1 to $2 or newer.").replace(/^Trek de sleutel in bij de dienst en maak een nieuwe; de oude blijft in de Git-geschiedenis staan\.$/, "Revoke the key at the service and make a new one; the old one stays in the Git history.") } : {}),
});
const readRuns = async (root: string): Promise<SourceRun[]> =>
  (await Promise.all(SOURCES.map((s) => readFile(cacheFile(root, s), "utf8").then((t) => ((r: SourceRun) => ({ ...r, findings: r.findings.map(english), resolved: (r.resolved ?? []).map(english) }))(JSON.parse(t)), () => undefined)))).filter((r) => !!r);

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

// A finding of the run before that is gone now is resolved. A failed run keeps the last findings and says why.
function nextRun(previous: SourceRun | undefined, source: SecuritySource, result: { findings: Finding[] } | { error: string }, ranAt = Date.now()): SourceRun {
  if ("error" in result) return { source, ranAt, error: result.error, findings: previous?.findings ?? [], resolved: previous?.resolved ?? [] };
  const keys = new Set(result.findings.map((f) => f.key));
  return { source, ranAt, findings: result.findings, resolved: (previous?.findings ?? []).filter((f) => !keys.has(f.key)) };
}

// Tells the app which scanner starts; the answer is called when it ends. One place, so every way to scan is covered.
let started: (root: string, scanner: Scanner) => () => void = () => () => {};
export const onScan = (listener: typeof started) => void (started = listener);

// Runs every installed scanner, side by side.
export async function scanSecurity(root: string, exec?: Exec, paths: Partial<Record<Scanner, string | undefined>> = {}): Promise<SecurityOverview> {
  const startedAt = Date.now(); // a lockfile that changes during the scan is newer than the scan
  const bins = SCANNERS.map((s) => [s, s in paths ? paths[s] : scannerPath(s)] as const).filter(([, bin]) => bin);
  if (!bins.length) throw new Error("No scanner installed. Install Semgrep CE, Gitleaks or OSV-Scanner and scan again.");
  await Promise.all(
    bins.map(async ([s, bin]) => {
      const end = started(root, s);
      const result = await runScanner(s, root, exec, bin)
        .then(
          (findings) => ({ findings }),
          (e: Error) => ({ error: e.message }),
        )
        .finally(end);
      // Saved per source: two scans can run at once (Semgrep takes minutes, a lockfile rescan seconds), and the one that started last counts.
      const previous = (await readRuns(root)).find((r) => r.source === s);
      if ((previous?.ranAt ?? 0) <= startedAt) await writeJson(cacheFile(root, s), nextRun(previous, s, result, startedAt));
    }),
  );
  return readSecurity(root);
}

const LOCKFILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock"];
const RETRY = 10 * 60_000;
// The known leaks are from before the last change of a lockfile (decision 0075). Only after the user has scanned once.
// shortcut: lockfiles in the root and those with a leak in the last scan; a new one in a subfolder waits for Scan nu.
export async function leaksOutdated(root: string, bin = scannerPath("osv"), now = Date.now()): Promise<boolean> {
  const run = (await readSecurity(root)).runs.find((r) => r.source === "osv");
  if (!run?.ranAt || !bin) return false;
  if (run.error) return now - run.ranAt > RETRY;
  const files = new Set([...LOCKFILES, ...run.findings.flatMap((f) => f.file ?? [])]);
  const times = await Promise.all([...files].map((f) => stat(join(root, ...f.split("/"))).then((s) => s.mtimeMs, () => 0)));
  return times.some((t) => t > run.ranAt! && t <= now); // a time in the future would scan forever
}
// Try again on one check (plan 0068): only that scanner.
export const scanOne = (root: string, only: Scanner, exec?: Exec, find: (s: Scanner) => string | undefined = scannerPath) =>
  scanSecurity(root, exec, Object.fromEntries(SCANNERS.map((s) => [s, s === only ? find(s) : undefined])));
export const scanLeaks = (root: string, exec?: Exec, bin = scannerPath("osv")) => scanSecurity(root, exec, { semgrep: undefined, gitleaks: undefined, osv: bin });
// After a merge: every scanner the user has run before, and no other. The leaks only when the lockfile rescan has not done them
// yet, so its list of what was resolved stays.
export async function scanAgain(root: string, exec?: Exec, find: (s: Scanner) => string | undefined = scannerPath): Promise<SecurityOverview> {
  const ran = new Set<string>((await readRuns(root)).map((r) => r.source));
  if (!(await leaksOutdated(root, find("osv")))) ran.delete("osv");
  const paths = Object.fromEntries(SCANNERS.map((s) => [s, ran.has(s) ? find(s) : undefined]));
  return Object.values(paths).some(Boolean) ? scanSecurity(root, exec, paths) : readSecurity(root);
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
  await writeJson(cacheFile(root, source), run);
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
