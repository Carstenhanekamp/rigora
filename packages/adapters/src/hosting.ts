import type { Deployment, EnvironmentConfig, EnvKind, HostTarget, ReadyItem } from "@rigora/protocol";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ghRun, type Run } from "./github.ts";

// Hosting (plan 0014): deploys from GitHub Deployments, readiness from the project's own files.

export const kindOf = (environment: string): EnvKind | undefined =>
  /prod/i.test(environment) && !/pre-?prod/i.test(environment) ? "production" : /stag/i.test(environment) ? "staging" : /preview|pr-\d+|pull/i.test(environment) ? "preview" : undefined;
export const targetOfBot = (login = ""): HostTarget => (/vercel/i.test(login) ? "vercel" : /amplify/i.test(login) ? "amplify" : "other");

type RawDeployment = { id: number; environment: string; sha: string; ref: string; created_at: string; creator?: { login?: string } };
type RawStatus = { state: string; description?: string; environment_url?: string; log_url?: string; target_url?: string; created_at: string };

export interface FoundDeploys {
  latest: Map<EnvKind, Deployment & { target: HostTarget }>;
  previews: number;
}

export async function readDeployments(root: string, run: Run = ghRun, now = Date.now()): Promise<FoundDeploys> {
  const deploys = (query = "") => run(["api", `repos/{owner}/{repo}/deployments?per_page=100${query}`], root).then((t) => JSON.parse(t) as RawDeployment[]);
  const list = await deploys();
  const newest = new Map<EnvKind, RawDeployment>();
  for (const d of list) {
    const kind = kindOf(d.environment);
    if (kind && !newest.has(kind)) newest.set(kind, d); // the list is newest first
  }
  // Many previews can push production off the first page: ask for it by name.
  // shortcut: exact names only; Vercel monorepos use "Production – <project>", read more pages when that misses.
  if (!newest.has("production")) {
    const prod = (await deploys("&environment=Production").catch(() => []))[0] ?? (await deploys("&environment=production").catch(() => []))[0];
    if (prod) newest.set("production", prod);
  }
  const week = now - 7 * 864e5;
  const previews = new Set(list.filter((d) => kindOf(d.environment) === "preview" && Date.parse(d.created_at) > week).map((d) => d.ref)).size;
  const latest = new Map<EnvKind, Deployment & { target: HostTarget }>();
  await Promise.all(
    [...newest].map(async ([kind, d]) => {
      const statuses = JSON.parse(await run(["api", `repos/{owner}/{repo}/deployments/${d.id}/statuses?per_page=5`], root).catch(() => "[]")) as RawStatus[];
      const last = statuses[0]; // newest first
      latest.set(kind, {
        environment: d.environment,
        state: (last?.state ?? "none") as Deployment["state"],
        sha: d.sha.slice(0, 7),
        at: Date.parse(last?.created_at ?? d.created_at),
        ...(last?.environment_url ? { url: last.environment_url } : {}), // target_url is often the host's dashboard, not the site
        ...(last?.log_url || last?.target_url ? { logUrl: last.log_url || last.target_url } : {}),
        log: statuses
          .slice()
          .reverse()
          .map((s) => ({ at: Date.parse(s.created_at), state: s.state, text: (s.description ?? "").slice(0, 200) })),
        target: targetOfBot(d.creator?.login),
      });
    }),
  );
  return { latest, previews };
}

// Without config: what the files say about the host.
export function targetFromFiles(root: string): HostTarget | undefined {
  if (existsSync(join(root, ".vercel", "project.json")) || existsSync(join(root, "vercel.json"))) return "vercel";
  if (existsSync(join(root, "amplify.yml"))) return "amplify";
  return undefined;
}

const IGNORED_ENV = /^(NODE_ENV|NEXT_RUNTIME|NEXT_PHASE|CI|VERCEL.*|PORT|HOSTNAME|TZ|npm_.*)$/;
export function envNamesIn(source: string): string[] {
  const names = new Set<string>();
  for (const m of source.matchAll(/process\.env(?:\.([A-Z_][A-Z0-9_]*)|\[\s*["'`]([A-Z_][A-Z0-9_]*)["'`]\s*\])/g)) names.add(m[1] ?? m[2]);
  // const { A, B: b, C = "x" } = process.env
  for (const m of source.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b/g)) for (const part of m[1].split(",")) if (/^\s*([A-Z_][A-Z0-9_]*)\b/.test(part)) names.add(/^\s*([A-Z_][A-Z0-9_]*)/.exec(part)![1]);
  return [...names].filter((n) => !IGNORED_ENV.test(n));
}
export const exampleNames = (text: string) => [...text.matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((m) => m[1]);

export const HEALTH = /(?:^|\/)(?:pages|app)\/(?:\([^/]+\)\/)*api\/(health|healthz|status)(?:\/route\.[cm]?[jt]sx?|\.[cm]?[jt]sx?|\/index\.[cm]?[jt]sx?)$/;

export interface ProjectFacts {
  build?: string;
  node?: { version: string; from: string };
  envUsed: string[];
  envListed?: string[]; // undefined: no example file
  example?: string;
  health?: string; // "/api/health"
}

// files: the project's source files, relative, with "/" (from the index).
export async function projectFacts(root: string, files: string[]): Promise<ProjectFacts> {
  const read = (f: string) => readFile(join(root, f), "utf8").catch(() => undefined);
  const pkg = JSON.parse((await read("package.json")) ?? "{}");
  const nvm = (await read(".nvmrc")) ?? (await read(".node-version"));
  const node = nvm?.trim() ? { version: nvm.trim().replace(/^v/, ""), from: existsSync(join(root, ".nvmrc")) ? ".nvmrc" : ".node-version" } : pkg.engines?.node ? { version: String(pkg.engines.node), from: "package.json" } : undefined;
  // shortcut: reads every source file on each call (about a second for a few thousand files); cache per file mtime when big repos feel slow.
  const code = files.filter((f) => /\.[cm]?[jt]sx?$/.test(f) && !/(^|\/)(node_modules|\.next|dist)\//.test(f));
  const used = new Set<string>();
  for (let i = 0; i < code.length; i += 50) for (const text of await Promise.all(code.slice(i, i + 50).map(read))) if (text) for (const n of envNamesIn(text)) used.add(n);
  const example = [".env.example", ".env.sample", ".env.template", ".env.local.example"].find((f) => existsSync(join(root, f)));
  const health = files.map((f) => HEALTH.exec(f)).find((m) => m);
  return {
    ...(pkg.scripts?.build ? { build: String(pkg.scripts.build) } : {}),
    ...(node ? { node } : {}),
    envUsed: [...used].sort(),
    ...(example ? { example, envListed: exampleNames((await read(example)) ?? "") } : {}),
    ...(health ? { health: `/api/${health[1]}` } : {}),
  };
}

export type Probe = (url: string) => Promise<number>; // status code, 0 when unreachable
// Addresses can come from anyone who may deploy to the repo: GET only, no redirects followed, body thrown away.
export const liveProbe: Probe = (url) =>
  fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) }).then(
    (r) => (r.body?.cancel(), r.status),
    () => 0,
  );
export type Cname = (host: string) => Promise<string[]>;

export async function readiness(env: EnvironmentConfig, facts: ProjectFacts, url: string | undefined, probe: Probe, cname: Cname): Promise<ReadyItem[]> {
  const missing = facts.envUsed.filter((n) => !facts.envListed?.includes(n));
  const items: ReadyItem[] = [
    facts.build ? { id: "build", label: "Build command", state: "ok", detail: facts.build } : { id: "build", label: "Build command", state: "error", detail: "no build script in package.json" },
    facts.node ? { id: "node", label: "Node version", state: "ok", detail: `${facts.node.version} in ${facts.node.from}` } : { id: "node", label: "Node version", state: "error", detail: "not pinned; the target picks a version itself" },
    !facts.envListed
      ? { id: "env", label: "Env variables", state: "error", detail: facts.envUsed.length ? `no .env.example for ${facts.envUsed.length} ${facts.envUsed.length === 1 ? "variable" : "variables"}` : "no .env.example" }
      : missing.length
        ? { id: "env", label: `Env variables ${facts.envUsed.length - missing.length} of ${facts.envUsed.length}`, state: "error", detail: `${missing.slice(0, 4).join(", ")}${missing.length > 4 ? ` and ${missing.length - 4} more` : ""} not in ${facts.example}` }
        : { id: "env", label: "Env variables", state: "ok", detail: `${facts.envUsed.length} in ${facts.example}` },
  ];
  const address = url && URL.canParse(url) && /^https?:$/.test(new URL(url).protocol) ? new URL(url) : undefined;
  if (url && !address) items.push({ id: "health", label: "Health check route", state: "error", detail: `invalid address: ${url.slice(0, 80)}` });
  else if (!facts.health) items.push({ id: "health", label: "Health check route", state: "error", detail: "/api/health missing" });
  else if (!address) items.push({ id: "health", label: "Health check route", state: "ok", detail: `${facts.health} in the code` });
  else {
    const code = await probe(new URL(facts.health, address).toString());
    items.push({ id: "health", label: "Health check route", state: code >= 200 && code < 400 ? "ok" : "error", detail: code ? `${facts.health}: ${code}${code >= 300 && code < 400 ? " (redirect)" : ""}` : `${facts.health} not reachable` }); // redirects are not followed, but answering one means it is up
  }
  if (env.target === "homeserver") {
    const host = address?.hostname;
    const names = host ? await cname(host).catch(() => []) : [];
    const via = host?.endsWith(".ts.net") ? "Tailscale Funnel" : names.some((n) => n.endsWith("cfargotunnel.com")) ? "Cloudflare Tunnel" : undefined;
    items.push(via ? { id: "tunnel", label: "Public tunnel", state: "ok", detail: `${host} via ${via}` } : { id: "tunnel", label: "Public tunnel", state: "error", detail: host ? `${host} does not point to a tunnel` : "no address set" });
  }
  return items;
}
