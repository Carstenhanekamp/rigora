import { envNamesIn, exampleNames, HEALTH, kindOf } from "@rigora/adapters";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { addEnvironment, finishMove, formatHosting, markMoveStep, moveDns, moveSteps, readHosting, readHosts, readMove, removeEnvironment, startMove, stopMove } from "./hosting.ts";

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
    "env:error:SMTP_HOST not in .env.example",
    "health:ok:/api/health: 200",
  ]);
  expect(formatHosting(o).split("\n")[1]).toMatch(/^Production: Vercel, main, live ebbaeac .*, 1 readiness points$/);
  expect(formatHosting(o, "production")).toContain("FIX Env variables 2 of 3: SMTP_HOST not in .env.example");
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
  await expect(addEnvironment(root, { kind: "staging", target: "homeserver", branch: "a b" })).rejects.toThrow("Invalid branch name");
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
  expect(o.environments[0].ready.find((r) => r.id === "health")).toMatchObject({ state: "error", detail: "invalid address: https://host:80a" });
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

const offline = async (): Promise<string> => {
  throw new Error("gh: not logged in");
};
const config = (root: string) => JSON.parse(readFileSync(join(root, ".rigora", "config.json"), "utf8"));

it("keeps a move as a checklist: start, mark, finish only when every step is klaar, stop", async () => {
  const root = project();
  await addEnvironment(root, { kind: "production", target: "vercel", branch: "main", url: "https://voorbeeld.nl" });
  await expect(startMove(root, "vercel", { target: "vercel", url: "https://x.nl" }, "vercel")).rejects.toThrow("the same as");
  await expect(startMove(root, "amplify", { target: "vps", url: "https://x.nl" }, "vercel")).rejects.toThrow("does not run on that target (any more)");
  await expect(startMove(root, "vercel", { target: "vps", url: "ftp://x" }, "vercel")).rejects.toThrow("https://");
  await expect(startMove(root, "vercel", { target: "vps", url: "http://nieuw.voorbeeld.nl" }, "vercel")).rejects.toThrow("only for an IP address");
  await expect(startMove(root, "vercel", { target: "vps", url: "https://admin:geheim@nieuw.voorbeeld.nl" }, "vercel")).rejects.toThrow("user name or password");
  await startMove(root, "vercel", { target: "vps", url: "https://nieuw.voorbeeld.nl/" }, "vercel", 1000);
  await expect(startMove(root, "vercel", { target: "homeserver", url: "https://y.nl" }, "vercel")).rejects.toThrow("A move is already running");
  expect(await readMove(root)).toEqual({ from: "vercel", to: { target: "vps", url: "https://nieuw.voorbeeld.nl" }, started: 1000, done: [] });
  await expect(markMoveStep(root, "ready", true)).rejects.toThrow("cannot be ticked off");
  await markMoveStep(root, "data", true);
  await markMoveStep(root, "data", true);
  expect((await readMove(root))!.done).toEqual(["data"]);

  // The health route on the new address fails: the readiness step stays open, and so does finishing.
  let o = await readHosting(root, "main", offline, async () => 503, async () => []);
  expect(o.move!.steps.map((s) => `${s.id}:${s.state}`)).toEqual(["ready:open", "parallel:open", "data:klaar", "dns:open", "old:open"]);
  expect(formatHosting(o).split("\n").at(-1)).toBe("Move: Vercel → VPS, step 1 of 5 (readiness check on the new target)");
  for (const step of ["parallel", "dns", "old"] as const) await markMoveStep(root, step, true);
  await expect(finishMove(root, o)).rejects.toThrow("Not all steps are done yet");

  // Once the new target passes, the user finishes: production moves to the new target and keeps its branch and domain, the move is gone.
  writeFileSync(join(root, ".env.example"), "DATABASE_URI=\nPAYLOAD_SECRET=\nSMTP_HOST=\n");
  o = await readHosting(root, "main", offline, async () => 200, async () => []);
  expect(o.move!.steps.every((s) => s.state === "klaar")).toBe(true);
  expect(formatHosting(o)).toContain("Move: Vercel → VPS, all 5 steps done");
  await finishMove(root, o);
  expect(config(root).environments).toEqual([{ kind: "production", target: "vps", branch: "main", url: "https://voorbeeld.nl" }]);
  expect(config(root).hosting).toBeUndefined();

  // Stoppen clears only the move.
  writeFileSync(join(root, ".rigora", "config.json"), JSON.stringify({ ...config(root), hosting: { other: 1 } }));
  await startMove(root, "vps", { target: "homeserver", url: "http://192.168.1.20" }, "vps");
  await stopMove(root);
  expect(config(root).hosting).toEqual({ other: 1 });
  expect(await readMove(root)).toBeUndefined();
});

it("finishing a move with no configured production takes the new address and writes no branch", async () => {
  const root = project();
  writeFileSync(join(root, "vercel.json"), "{}");
  await startMove(root, "vercel", { target: "vps", url: "https://nieuw.voorbeeld.nl" }, "vercel");
  for (const step of ["parallel", "data", "dns", "old"] as const) await markMoveStep(root, step, true);
  writeFileSync(join(root, ".env.example"), "DATABASE_URI=\nPAYLOAD_SECRET=\nSMTP_HOST=\n");
  await finishMove(root, await readHosting(root, "main", offline, async () => 200, async () => [])); // "main" is the fallback when git cannot be read
  expect(config(root).environments).toEqual([{ kind: "production", target: "vps", url: "https://nieuw.voorbeeld.nl" }]);
});

it("marks the readiness step from the check and the parallel step from a new deploy on the new host", async () => {
  const move = { from: "amplify", to: { target: "vercel", url: "https://x.vercel.app" }, started: now - 5000, done: [] } as const;
  const ok = [{ id: "build", label: "Build-commando", state: "ok", detail: "next build" }] as const;
  expect(moveSteps({ ...move, done: [] }, [...ok], false).map((s) => s.state)).toEqual(["klaar", "open", "open", "open", "open"]);
  expect(moveSteps({ ...move, done: [] }, [{ ...ok[0], state: "error" }], true).map((s) => s.state)).toEqual(["open", "klaar", "open", "open", "open"]);

  const root = project();
  await addEnvironment(root, { kind: "production", target: "amplify" });
  await startMove(root, move.from, move.to, "amplify", move.started);
  const deploy = (ago: number) => gh([{ id: 3, environment: "Production", sha: "ebbaeac0cb", ref: "x", created_at: iso(ago), creator: { login: "vercel[bot]" } }], { 3: [{ state: "success", created_at: iso(ago) }] });
  expect((await readHosting(root, "main", deploy(9000), async () => 200, async () => [])).move!.steps[1].state).toBe("open"); // from before the move
  expect((await readHosting(root, "main", deploy(1000), async () => 200, async () => [])).move!.steps[1].state).toBe("klaar");
});

// A fake resolver that records every property the DNS step touches; it has only the three lookups.
const fakeNet = (records: Record<string, Record<string, string[]>>, calls: string[]) =>
  new Proxy({} as Record<string, unknown>, {
    get: (_, key: string) => (calls.push(key), ["a", "aaaa", "cname"].includes(key) ? async (n: string) => records[key]?.[n] ?? [] : undefined),
  }) as never;

it("DNS omzetten only reads: current against needed records, nothing written", async () => {
  const root = project();
  await addEnvironment(root, { kind: "production", target: "vercel", url: "https://voorbeeld.nl" });
  await startMove(root, "vercel", { target: "vps", url: "https://nieuw.voorbeeld.nl" }, "vercel");
  const before = readFileSync(join(root, ".rigora", "config.json"), "utf8");
  const calls: string[] = [];
  const net = fakeNet(
    {
      a: { "nieuw.voorbeeld.nl": ["203.0.113.7"], "voorbeeld.nl": ["76.76.21.21"], "oud.voorbeeld.nl": ["203.0.113.7"] },
      aaaa: { "oud.voorbeeld.nl": ["2001:db8::9"] },
      cname: { "www.voorbeeld.nl": ["nieuw.voorbeeld.nl."] },
    },
    calls,
  );
  const rows = await moveDns(root, (await readMove(root))!, net, ["voorbeeld.nl", "www.voorbeeld.nl", "nieuw.voorbeeld.nl"]);
  expect(rows).toEqual([
    { name: "voorbeeld.nl", type: "ALIAS", now: ["76.76.21.21"], needed: ["nieuw.voorbeeld.nl"], ok: false }, // an apex with a host name: ALIAS, not today's IPs
    { name: "www.voorbeeld.nl", type: "CNAME", now: ["nieuw.voorbeeld.nl."], needed: ["nieuw.voorbeeld.nl"], ok: true },
  ]);
  expect(new Set(calls)).toEqual(new Set(["a", "aaaa", "cname"]));
  expect(readFileSync(join(root, ".rigora", "config.json"), "utf8")).toBe(before);

  // An apex that already lands on the new host's addresses is ok; an old AAAA keeps it open.
  const landed = fakeNet({ a: { "nieuw.voorbeeld.nl": ["203.0.113.7"], "voorbeeld.nl": ["203.0.113.7"] }, aaaa: { "voorbeeld.nl": ["2001:db8::9"] } }, calls);
  expect(await moveDns(root, (await readMove(root))!, landed, ["voorbeeld.nl"])).toEqual([
    { name: "voorbeeld.nl", type: "ALIAS", now: ["203.0.113.7", "2001:db8::9"], needed: ["nieuw.voorbeeld.nl"], stale: ["AAAA 2001:db8::9"], ok: false },
  ]);

  // Without domains on Domeinen: production's own address. An IPv4 address needs an A record, and an AAAA there is stale.
  await stopMove(root);
  await startMove(root, "vercel", { target: "vps", url: "http://203.0.113.7" }, "vercel");
  const old = fakeNet({ a: { "voorbeeld.nl": ["203.0.113.7"] }, aaaa: { "voorbeeld.nl": ["2001:db8::9"] } }, calls);
  expect(await moveDns(root, (await readMove(root))!, old, [])).toEqual([{ name: "voorbeeld.nl", type: "A", now: ["203.0.113.7", "2001:db8::9"], needed: ["203.0.113.7"], stale: ["AAAA 2001:db8::9"], ok: false }]);

  // An IPv6 address needs an AAAA record, also on a subdomain; old A records are stale.
  await stopMove(root);
  await startMove(root, "vercel", { target: "homeserver", url: "http://[2001:db8::1]" }, "vercel");
  const v6 = fakeNet({ a: { "app.voorbeeld.nl": ["76.76.21.21"] }, aaaa: { "app.voorbeeld.nl": ["2001:db8::1"] } }, calls);
  expect(await moveDns(root, (await readMove(root))!, v6, ["app.voorbeeld.nl"])).toEqual([
    { name: "app.voorbeeld.nl", type: "AAAA", now: ["76.76.21.21", "2001:db8::1"], needed: ["2001:db8::1"], stale: ["A 76.76.21.21"], ok: false },
  ]);
  expect(new Set(calls)).toEqual(new Set(["a", "aaaa", "cname"]));
});
