import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assetFor, installScanner, parseGitleaks, parseOsv, parseSemgrep, runScanner, type Exec } from "./scanners.ts";

// Shapes as Semgrep 1.x, Gitleaks 8.x and OSV-Scanner 2.x print them, trimmed.
const semgrep = JSON.stringify({
  results: [
    { check_id: "javascript.express.security.audit.xss", path: "./app/api/x/route.ts", start: { line: 31 }, extra: { message: "User input flows into HTML. Escape it first.", severity: "ERROR" } },
    { check_id: "js.cookie-no-samesite", path: "lib/session.ts", start: { line: 12 }, extra: { message: "Cookie without SameSite", severity: "INFO" } },
  ],
  errors: [],
});
const gitleaks = JSON.stringify([{ RuleID: "stripe-access-token", Description: "Stripe Access Token", File: ".env.example", StartLine: 3, Commit: "7a1c0e2f9b", Secret: "REDACTED", Fingerprint: "x" }]);
const osv = JSON.stringify({
  results: [
    {
      source: { path: "/repo/package-lock.json", type: "lockfile" },
      packages: [
        {
          package: { name: "sharp", version: "0.32.0", ecosystem: "npm" },
          vulnerabilities: [
            { id: "GHSA-54xq", aliases: ["CVE-2023-4863"], summary: "sharp vulnerability in libwebp", database_specific: { severity: "HIGH" }, affected: [{ package: { name: "sharp" }, ranges: [{ events: [{ introduced: "0" }, { fixed: "0.32.6" }] }] }] },
            { id: "CVE-2023-4863", aliases: ["GHSA-54xq"], summary: "dup" },
          ],
          groups: [{ ids: ["GHSA-54xq", "CVE-2023-4863"], max_severity: "8.8" }],
        },
        { package: { name: "left", version: "1.0.0" }, vulnerabilities: [{ id: "OSV-1", summary: "x" }], groups: [{ ids: ["OSV-1"], max_severity: "3.1" }] },
      ],
    },
  ],
});

describe("scanners", () => {
  it("reads Semgrep, Gitleaks and OSV-Scanner output", () => {
    expect(parseSemgrep(semgrep, "/repo")).toEqual([
      { key: "semgrep:javascript.express.security.audit.xss:app/api/x/route.ts:1", source: "semgrep", rule: "javascript.express.security.audit.xss", title: "User input flows into HTML.", severity: "high", file: "app/api/x/route.ts", line: 31, detail: "User input flows into HTML. Escape it first." },
      expect.objectContaining({ severity: "low", file: "lib/session.ts", title: "Cookie without SameSite" }),
    ]);
    expect(parseGitleaks(gitleaks)).toEqual([expect.objectContaining({ key: "gitleaks:stripe-access-token:.env.example:7a1c0e2:3", severity: "critical", commit: "7a1c0e2", title: "Stripe Access Token in Git-geschiedenis" })]);
    expect(parseGitleaks(gitleaks)[0]).not.toHaveProperty("secret");
    const found = parseOsv(osv, "/repo");
    expect(found).toHaveLength(2); // the CVE alias is not a second finding
    expect(found[0]).toMatchObject({ key: "osv:GHSA-54xq:sharp:package-lock.json", rule: "GHSA-54xq", severity: "high", file: "package-lock.json", package: "sharp@0.32.0", fix: "Werk sharp bij naar 0.32.6 of nieuwer." }); // groupPackages reads the version from this sentence
    expect(found[1]).toMatchObject({ severity: "low", package: "left@1.0.0" });
    const next = (version: string) => parseOsv(JSON.stringify({ results: [{ source: { path: "/repo/package-lock.json" }, packages: [{ package: { name: "next", version }, vulnerabilities: [{ id: "G", affected: [{ package: { name: "next" }, ranges: [{ type: "SEMVER", events: [{ introduced: "15.0.0" }, { fixed: "15.2.3" }] }, { type: "SEMVER", events: [{ introduced: "11.0.0" }, { fixed: "12.3.5" }] }] }] }] }] }] }), "/repo")[0].fix;
    expect([next("15.1.0"), next("11.1.4")]).toEqual(["Werk next bij naar 15.2.3 of nieuwer.", "Werk next bij naar 12.3.5 of nieuwer."]);
  });

  it("keys two copies of a package in one lockfile apart", () => {
    const pkg = (version: string) => ({ package: { name: "brace-expansion", version }, vulnerabilities: [{ id: "GHSA-q2hr" }] });
    const keys = parseOsv(JSON.stringify({ results: [{ source: { path: "/repo/package-lock.json" }, packages: [pkg("1.1.11"), pkg("2.0.1")] }] }), "/repo").map((f) => f.key);
    expect(keys).toEqual(["osv:GHSA-q2hr:brace-expansion:package-lock.json", "osv:GHSA-q2hr:brace-expansion:package-lock.json:2"]);
  });

  it("keys Semgrep findings without line numbers, so an edit above keeps them", () => {
    const at = (lines: number[]) => parseSemgrep(JSON.stringify({ results: lines.map((line) => ({ check_id: "r", path: "a.ts", start: { line }, extra: { message: "m", severity: "HIGH" } })) }), "/repo");
    expect(at([10, 20]).map((f) => f.key)).toEqual(at([14, 24]).map((f) => f.key));
    expect(at([10])[0].severity).toBe("high");
  });

  it("treats OSV's exit codes and falls back to the v1 command line", async () => {
    const calls: string[][] = [];
    const exec = (answers: { code: number; stdout?: string }[]): Exec => async (_bin, args) => (calls.push(args), { stdout: "", stderr: "unknown command", ...answers.shift()! });
    expect(await runScanner("osv", "/repo", exec([{ code: 1, stdout: osv }]), "/bin/osv-scanner")).toHaveLength(2);
    expect(await runScanner("osv", "/repo", exec([{ code: 128 }]), "/bin/osv-scanner")).toEqual([]);
    // A real failure of v2 (no network) is not run again as v1.
    await expect(runScanner("osv", "/repo", async () => ({ code: 127, stdout: "", stderr: "dial tcp: no route to host" }), "/bin/osv-scanner")).rejects.toThrow("OSV-Scanner stopte met code 127");
    calls.length = 0;
    expect(await runScanner("osv", "/repo", exec([{ code: 2 }, { code: 0, stdout: "{}" }]), "/bin/osv-scanner")).toEqual([]);
    expect(calls[1]).toEqual(["-r", "--format", "json", "."]);
    await expect(runScanner("semgrep", "/repo", exec([{ code: 2 }]), "/bin/semgrep")).rejects.toThrow("Semgrep stopte met code 2: unknown command");
    await expect(runScanner("gitleaks", "/repo", exec([]), "")).rejects.toThrow("niet geïnstalleerd"); // "" and not undefined: the default would find an installed one
  });
});

describe("installScanner", () => {
  let dir: string;
  const exe = (name: string) => (process.platform === "win32" ? `${name}.exe` : name);
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const serve = (b: Buffer) => (async () => new Response(new Uint8Array(b))) as unknown as typeof fetch;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rigora-tools-"));
    process.env.RIGORA_TOOLS_DIR = dir;
  });
  afterEach(async () => {
    delete process.env.RIGORA_TOOLS_DIR;
    await rm(dir, { recursive: true, force: true });
  });

  it("has a release for each desktop OS and processor", () => {
    for (const p of ["darwin", "linux", "win32"] as const) for (const a of ["arm64", "x64"] as const) for (const s of ["gitleaks", "osv"] as const) expect(assetFor(s, p, a)?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(assetFor("osv", "win32", "x64")?.url).toMatch(/osv-scanner_windows_amd64\.exe$/);
    expect(assetFor("gitleaks", "freebsd", "x64")).toBeUndefined();
  });

  it("refuses a download whose checksum differs and installs nothing", async () => {
    const asset = { url: "https://example.test/osv-scanner", sha256: "0".repeat(64), archive: false };
    await expect(installScanner("osv", { fetch: serve(Buffer.from("evil")), asset })).rejects.toThrow(/checksum/);
    expect(existsSync(join(dir, "bin"))).toBe(false);
  });

  it("installs a plain binary and an archive into the tools folder", async () => {
    const bin = Buffer.from("osv");
    await installScanner("osv", { fetch: serve(bin), asset: { url: "https://example.test/osv-scanner", sha256: sha(bin), archive: false } });
    expect(await readFile(join(dir, "bin", exe("osv-scanner")), "utf8")).toBe("osv");

    const src = await mkdtemp(join(tmpdir(), "rigora-src-"));
    await writeFile(join(src, exe("gitleaks")), "gl");
    execFileSync("tar", ["-czf", join(src, "g.tar.gz"), "-C", src, exe("gitleaks")]);
    const archive = await readFile(join(src, "g.tar.gz"));
    await installScanner("gitleaks", { fetch: serve(archive), asset: { url: "https://example.test/g.tar.gz", sha256: sha(archive), archive: true } });
    expect(await readFile(join(dir, "bin", exe("gitleaks")), "utf8")).toBe("gl");
    await rm(src, { recursive: true, force: true });
  });
});
