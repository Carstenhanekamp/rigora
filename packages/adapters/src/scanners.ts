import type { Finding, Severity } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, isAbsolute, join, relative, sep } from "node:path";
import { findBin } from "./github.ts";

// Beveiliging (plan 0011): free scanners that run on this computer. The user's own install wins; *Installeren* puts one in toolsDir (plan 0032).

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

// Rigora's own tools folder: app data, not the cache, so the OS does not clear it.
export function toolsDir(): string {
  if (process.env.RIGORA_TOOLS_DIR) return process.env.RIGORA_TOOLS_DIR; // tests
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "rigora", "tools");
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "rigora", "tools");
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "rigora", "tools");
}
const venvBin = () => join(toolsDir(), "semgrep", process.platform === "win32" ? "Scripts" : "bin");

// The venv counts only once pip finished (.ok), so a broken install shows *Installeren* again.
export const scannerPath = (s: Scanner) => findBin(BIN[s], [join(toolsDir(), "bin"), ...(s === "semgrep" && existsSync(join(toolsDir(), "semgrep", ".ok")) ? [venvBin()] : [])]);

// Fixed versions with the SHA-256 from each release's checksum file (decision 0034). A file that differs is refused.
const SEMGREP = "1.189.0";
const RELEASES = {
  gitleaks: {
    base: "https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/",
    assets: {
      "darwin-arm64": ["gitleaks_8.30.1_darwin_arm64.tar.gz", "b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5"],
      "darwin-x64": ["gitleaks_8.30.1_darwin_x64.tar.gz", "dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709"],
      "linux-arm64": ["gitleaks_8.30.1_linux_arm64.tar.gz", "e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080"],
      "linux-x64": ["gitleaks_8.30.1_linux_x64.tar.gz", "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb"],
      "win32-arm64": ["gitleaks_8.30.1_windows_arm64.zip", "b95f5e4f5c425cedca7ee203d9afd29597e692c4924a12ed42f970537c72cc0f"],
      "win32-x64": ["gitleaks_8.30.1_windows_x64.zip", "d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e"],
    },
  },
  osv: {
    base: "https://github.com/google/osv-scanner/releases/download/v2.7.1/",
    assets: {
      "darwin-arm64": ["osv-scanner_darwin_arm64", "b22c02877a811c8f78956e8643efa554932b7378f590d13f8e97d4e9448a29f3"],
      "darwin-x64": ["osv-scanner_darwin_amd64", "b8420d5485ba792626315f1bf9a5a2046e971d38eea75bf9090c38852dbc3b1b"],
      "linux-arm64": ["osv-scanner_linux_arm64", "983d22fbad9724514e3fcc6acc83b5fa64c5ffa6b0d9f510028f22c1b223ff81"],
      "linux-x64": ["osv-scanner_linux_amd64", "fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8"],
      "win32-arm64": ["osv-scanner_windows_arm64.exe", "5f3998b55c9268f8468502bbcb60645038fd5b145ee5e685e6ae2a32e923afc7"],
      "win32-x64": ["osv-scanner_windows_amd64.exe", "7121dcf420aefbbf89a7f0050c4d3094e079ff93afd334dfc96f16b02ec85800"],
    },
  },
} as const;

export type Asset = { url: string; sha256: string; archive: boolean };
export function assetFor(s: "gitleaks" | "osv", platform = process.platform, arch = process.arch): Asset | undefined {
  const r = RELEASES[s];
  const a = (r.assets as Record<string, readonly [string, string]>)[`${platform}-${arch}`];
  return a && { url: r.base + a[0], sha256: a[1], archive: s === "gitleaks" };
}

const run = (bin: string, args: string[], cwd: string, timeout = 10 * 60_000) =>
  new Promise<string>((resolve, reject) =>
    execFile(bin, args, { cwd, timeout, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) =>
      error ? reject(new Error(tooLong(String(stderr || error.message).trim().split("\n").pop() ?? "", 200))) : resolve(stdout),
    ),
  );

// A Python of 3.10 or newer. Homebrew first: a Finder-started app sees only /usr/bin, where macOS has 3.9 (or a stub that asks to install developer tools).
// On Windows the Store alias in WindowsApps is a stub, so it is skipped; `py -3` is the python.org launcher.
async function findPython(cwd: string): Promise<string[] | undefined> {
  const path = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const found = (name: string, dirs: string[]) => dirs.map((d) => join(d, name)).filter((p) => existsSync(p) && !/WindowsApps/i.test(p));
  const candidates =
    process.platform === "win32"
      ? [...found("py.exe", [...path, process.env.SystemRoot ?? "C:\\Windows", join(process.env.LOCALAPPDATA ?? "", "Programs", "Python", "Launcher")]).map((p) => [p, "-3"]), ...found("python.exe", path).map((p) => [p])]
      : found("python3", ["/opt/homebrew/bin", "/usr/local/bin", ...path, join(homedir(), ".local", "bin")])
          .filter((p) => !(process.platform === "darwin" && p === "/usr/bin/python3"))
          .map((p) => [p]);
  for (const [bin, ...pre] of candidates) {
    const ok = await run(bin, [...pre, "-c", "import sys; print(sys.version_info >= (3, 10))"], cwd, 20_000).catch(() => "");
    if (ok.trim() === "True") return [bin, ...pre];
  }
}

const installing = new Map<Scanner, Promise<string>>();
// One install per scanner at a time: a second click waits for the first instead of clearing its venv.
export function installScanner(s: Scanner, opts: { fetch?: typeof fetch; asset?: Asset } = {}): Promise<string> {
  const running = installing.get(s) ?? install(s, opts).finally(() => installing.delete(s));
  installing.set(s, running);
  return running;
}

// Downloads, checks and installs one scanner into toolsDir. Runs only on the user's click.
async function install(s: Scanner, opts: { fetch?: typeof fetch; asset?: Asset }): Promise<string> {
  const dir = toolsDir();
  if (s === "semgrep") {
    await mkdir(dir, { recursive: true });
    const python = await findPython(dir);
    if (!python) throw new Error("Semgrep CE heeft Python 3.10 of nieuwer nodig. Installeer Python en probeer opnieuw.");
    const ok = join(dir, "semgrep", ".ok");
    await rm(ok, { force: true });
    await run(python[0], [...python.slice(1), "-m", "venv", "--clear", join(dir, "semgrep")], dir).catch(() => {
      throw new Error("Python kon geen eigen omgeving (venv) maken. Op Ubuntu en Debian: installeer python3-venv en probeer opnieuw.");
    });
    // Wheels only: no build code from PyPI runs on this computer.
    await run(join(venvBin(), process.platform === "win32" ? "python.exe" : "python"), ["-m", "pip", "install", "--disable-pip-version-check", "--quiet", "--only-binary=:all:", `semgrep==${SEMGREP}`], dir);
    await writeFile(ok, SEMGREP);
  } else {
    const asset = opts.asset ?? assetFor(s);
    if (!asset) throw new Error(`${BIN[s]} is er niet voor ${process.platform} op ${process.arch}`);
    const res = await (opts.fetch ?? fetch)(asset.url, { signal: AbortSignal.timeout(5 * 60_000) });
    if (!res.ok) throw new Error(`Downloaden van ${BIN[s]} mislukt (${res.status})`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== asset.sha256) throw new Error(`Download van ${BIN[s]} klopt niet met de checksum; niets geïnstalleerd`);
    const name = process.platform === "win32" ? `${BIN[s]}.exe` : BIN[s];
    const tmp = await mkdtemp(join(tmpdir(), "rigora-tool-"));
    try {
      const file = join(tmp, asset.archive ? asset.url.split("/").pop()! : name);
      await writeFile(file, bytes);
      if (asset.archive) await run(process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar", ["-xf", file, "-C", tmp, name], tmp); // Windows' own tar (bsdtar) reads zip; a GNU tar from Git or MSYS does not
      await chmod(join(tmp, name), 0o755);
      await mkdir(join(dir, "bin"), { recursive: true });
      const target = join(dir, "bin", name);
      // rename fails across disks; then copy next to the target first, so a broken copy never has the real name
      await rename(join(tmp, name), target).catch(async () => (await writeFile(`${target}.tmp`, await readFile(join(tmp, name)), { mode: 0o755 }), await rename(`${target}.tmp`, target)));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }
  const bin = scannerPath(s);
  if (!bin) throw new Error(`${BIN[s]} is geïnstalleerd maar niet gevonden`);
  return bin;
}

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
  const seen = new Map<string, number>();
  for (const result of JSON.parse(text || "{}").results ?? []) {
    const file = rel(root, result.source?.path ?? "");
    for (const p of result.packages ?? []) {
      const { name, version } = p.package ?? {};
      const vulns: any[] = p.vulnerabilities ?? [];
      const groups: any[] = p.groups?.length ? p.groups : vulns.map((v) => ({ ids: [v.id] }));
      for (const g of groups) {
        const v = vulns.find((x) => g.ids.includes(x.id)) ?? { id: g.ids[0] };
        const score = Number.parseFloat(g.max_severity);
        // One leak can be fixed in several lines (12.3.5 and 15.2.3): the first fix above the version in use counts.
        const newer = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
        const fixes: string[] = (v.affected ?? [])
          .filter((a: any) => a.package?.name === name)
          .flatMap((a: any) => a.ranges ?? [])
          .filter((r: any) => r.type !== "GIT") // commits, not versions
          .flatMap((r: any) => r.events ?? [])
          .flatMap((e: any) => (e.fixed ? [String(e.fixed)] : []))
          .sort(newer);
        const fixed = fixes.find((f) => newer(f, String(version)) > 0) ?? fixes.at(-1);
        // No version: an update that is still vulnerable stays the same finding. A second copy of the package in the same lockfile gets :2.
        const base = `osv:${v.id}:${name}:${file}`;
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        out.push({
          key: n === 1 ? base : `${base}:${n}`,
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
