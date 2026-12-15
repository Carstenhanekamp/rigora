import { envNamesIn, exampleNames, HEALTH, kindOf } from "@rigora/adapters";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { addEnvironment, formatHosting, readHosting, readHosts, removeEnvironment } from "./hosting.ts";

const project = () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-host-"));
  mkdirSync(join(root, "src", "app", "(site)", "api", "health"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { build: "next build" } }));
  writeFileSync(join(root, ".nvmrc"), "v22\n");
  writeFileSync(join(root, ".env.example"), "DATABASE_URI=\nexport PAYLOAD_SECRET=x\n");
  writeFileSync(join(root, "src", "app", "(site)", "api", "health", "route.ts"), "export const GET = () => new Response('ok')");
  writeFileSync(join(root, "src", "db.ts"), "const a = process.env.DATABASE_URI; const b = process.env['PAYLOAD_SECRET']; const c = process.env.SMTP_HOST; const d = process.env.NODE_ENV;");
  execFileSync("git", ["init", "-q"], { cwd: root });
  return root;
};

// gh api answers: deployments newest first, then statuses per deployment.
const gh = (deploys: object[], statuses: Record<number, object[]>) => async (args: string[]) => {
  const m = /deployments\/(\d+)\/statuses/.exec(args[1]);
  return JSON.stringify(m ? (statuses[Number(m[1])] ?? []) : deploys);
};
const now = Date.now();
const iso = (ago: number) => new Date(now - ago).toISOString();

it("finds environments from GitHub deployments and checks readiness", async () => {
  const root = project();
  const run = gh(
    [
      { id: 3, environment: "Production", sha: "ebbaeac0cb", ref: "ebbaeac0cb", created_at: iso(1000), creator: { login: "vercel[bot]" } },
      { id: 2, environment: "Preview", sha: "86e8c5186b", ref: "86e8c5186b", created_at: iso(2000), creator: { login: "vercel[bot]" } },
      { id: 1, environment: "Production", sha: "0000000000", ref: "x", created_at: iso(9000), creator: { login: "vercel[bot]" } },
    ],
    { 3: [{ state: "success", description: "Deployment has completed", environment_url: "https://site.vercel.app", log_url: "https://vercel.com/logs/3", created_at: iso(500) }, { state: "pending", created_at: iso(900) }] },
  );
  const probed: string[] = [];
  const o = await readHosting(root, "main", run, async (url) => (probed.push(url), 200), async () => []);
  expect(o.github).toEqual({ state: "ok" });
  expect(o.environments.map((e) => `${e.kind}:${e.target}:${e.branch ?? ""}`)).toEqual(["production:vercel:main", "preview:vercel:"]);
  const prod = o.environments[0];
  expect(prod.deployment).toMatchObject({ state: "success", sha: "ebbaeac", url: "https://site.vercel.app", logUrl: "https://vercel.com/logs/3" });
  expect(prod.deployment!.log.map((l) => l.state)).toEqual(["pending", "success"]);
  expect(o.environments[1].previews).toBe(1);
  expect(probed).toEqual(["https://site.vercel.app/api/health"]);
  expect(prod.ready.map((r) => `${r.id}:${r.state}:${r.detail}`)).toEqual([
    "build:ok:next build",
    "node:ok:22 in .nvmrc",
    "env:error:SMTP_HOST niet in .env.example",
    "health:ok:/api/health: 200",
  ]);
  expect(formatHosting(o).split("\n")[1]).toMatch(/^Productie: Vercel, main, live ebbaeac .*, 1 readiness points$/);
  expect(formatHosting(o, "production")).toContain("FIX Env-variabelen 2 van 3: SMTP_HOST niet in .env.example");
});

it("a production moved to a homeserver does not show the old Vercel deploy", async () => {
  const root = project();
  await addEnvironment(root, { kind: "production", target: "homeserver", url: "https://voorbeeld.nl/" });
  const run = gh([{ id: 3, environment: "Production", sha: "ebbaeac0cb", ref: "ebbaeac0cb", created_at: iso(1000), creator: { login: "vercel[bot]" } }], { 3: [{ state: "failure", created_at: iso(500) }] });
  const o = await readHosting(root, "main", run, async () => 200, async () => []);
  expect(o.environments.map((e) => `${e.kind}:${e.target}`)).toEqual(["production:homeserver"]);
  expect(o.environments[0].deployment).toBeUndefined();
});

it("uses configured environments, checks the tunnel, and works without GitHub", async () => {
  const root = project();
  await addEnvironment(root, { kind: "staging", target: "homeserver", branch: "staging", url: "https://staging.example.nl/" });
  await expect(addEnvironment(root, { kind: "staging", target: "homeserver", url: "ftp://x" })).rejects.toThrow("https://");
  await expect(addEnvironment(root, { kind: "staging", target: "homeserver", branch: "a b" })).rejects.toThrow("branchnaam");
  const offline = async () => {
    throw new Error("gh: not logged in");
  };
  let o = await readHosting(root, "main", offline, async () => 503, async (host) => (host === "staging.example.nl" ? ["abc.cfargotunnel.com"] : []));
  expect(o.github.state).toBe("off");
  const staging = o.environments[0];
  expect(staging).toMatchObject({ kind: "staging", target: "homeserver", configured: true, url: "https://staging.example.nl" });
  expect(staging.ready.slice(-2).map((r) => `${r.id}:${r.state}:${r.detail}`)).toEqual(["health:error:/api/health: 503", "tunnel:ok:staging.example.nl via Cloudflare Tunnel"]);
  // A hand-edited, broken address does not break the screen.
  writeFileSync(join(root, ".rigora", "config.json"), JSON.stringify({ environments: [{ kind: "staging", target: "vps", url: "https://host:80a" }] }));
  o = await readHosting(root, "main", offline, async () => 200, async () => []);
  expect(o.environments[0].ready.find((r) => r.id === "health")).toMatchObject({ state: "error", detail: "ongeldig adres: https://host:80a" });
  await expect(addEnvironment(root, { kind: "staging", target: "vps", url: "https://[x" })).rejects.toThrow("https://");
  await removeEnvironment(root, "staging");
  o = await readHosting(root, "main", offline, async () => 200, async () => []);
  expect(o.environments).toEqual([]);
  expect(formatHosting(o)).toContain("No environments found");
});

it("reads env names, example files, health routes and environment names", () => {
  expect(envNamesIn("process.env.A_B; process.env[\"C\"]; process.env.VERCEL_URL; process.env.lower; const { D, E: e, F = 1 } = process.env")).toEqual(["A_B", "C", "D", "E", "F"]);
  expect(exampleNames("# c\nA=1\n  export B=\nnot a line")).toEqual(["A", "B"]);
  expect(["app/api/health/route.ts", "src/app/(site)/api/healthz/route.js", "pages/api/status.ts", "src/pages/api/health/index.ts", "app/api/healthy/route.ts"].map((f) => HEALTH.exec(f)?.[1])).toEqual(["health", "healthz", "status", "health", undefined]);
  expect(["Production", "Preview – site", "staging", "pr-12", "qa", "preprod"].map(kindOf)).toEqual(["production", "preview", "staging", "preview", undefined, undefined]);
});

it("reads the hosts without GitHub: the config, else production from the files", async () => {
  const root = project();
  expect(await readHosts(root)).toEqual([]);
  writeFileSync(join(root, "vercel.json"), "{}");
  expect(await readHosts(root)).toEqual([{ kind: "production", target: "vercel" }]);
  await addEnvironment(root, { kind: "staging", target: "homeserver" });
  await addEnvironment(root, { kind: "production", target: "vps" });
  expect((await readHosts(root)).map((e) => `${e.kind}:${e.target}`)).toEqual(["staging:homeserver", "production:vps"]);
});
