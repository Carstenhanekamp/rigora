import { GhMissing, ghRun, kindOf, liveProbe, projectFacts, readDeployments, readiness, targetFromFiles, type Cname, type FoundDeploys, type Probe, type Run } from "@rigora/adapters";
import { readConfig, updateConfig } from "@rigora/core";
import type { EnvironmentConfig, EnvKind, HostingEnv, HostingOverview, HostTarget } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { resolveCname } from "node:dns/promises";
import { promisify } from "node:util";

// Hosting (plan 0014): environments from the config or found in GitHub Deployments, with readiness per environment.

export const KINDS: EnvKind[] = ["production", "staging", "preview"];
export const TARGETS: HostTarget[] = ["vercel", "amplify", "vps", "homeserver", "other"];
export const kindLabel: Record<EnvKind, string> = { production: "Productie", staging: "Staging", preview: "Previews" };
export const targetLabel: Record<HostTarget, string> = { vercel: "Vercel", amplify: "AWS Amplify", vps: "VPS", homeserver: "Homeserver", other: "Anders" };

const listFiles = (root: string) =>
  promisify(execFile)("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, maxBuffer: 64 * 1024 * 1024 }).then(
    (r) => r.stdout.split("\0").filter(Boolean),
    () => [] as string[],
  );

const isEnv = (e: unknown): e is EnvironmentConfig => !!e && typeof e === "object" && KINDS.includes((e as EnvironmentConfig).kind) && TARGETS.includes((e as EnvironmentConfig).target);
export const readEnvironments = async (root: string): Promise<EnvironmentConfig[]> => ((await readConfig(root)).environments as unknown[] | undefined)?.filter(isEnv) ?? [];

// Overzicht: the host per environment from the config and the project's files, without GitHub or probes.
export async function readHosts(root: string): Promise<EnvironmentConfig[]> {
  const envs = await readEnvironments(root);
  const fileTarget = targetFromFiles(root);
  return fileTarget && !envs.some((e) => e.kind === "production") ? [...envs, { kind: "production", target: fileTarget }] : envs;
}

export async function readHosting(root: string, defaultBranch = "main", run: Run = ghRun, probe: Probe = liveProbe, cname: Cname = resolveCname): Promise<HostingOverview> {
  const [configured, facts] = await Promise.all([readEnvironments(root), listFiles(root).then((files) => projectFacts(root, files))]);
  let github: HostingOverview["github"] = { state: "ok" };
  const found: FoundDeploys = await readDeployments(root, run).catch((e) => {
    github = { state: "off", reason: e instanceof GhMissing ? "GitHub CLI (gh) is niet geïnstalleerd" : "GitHub-deployments konden niet worden gelezen" };
    return { latest: new Map(), previews: 0 };
  });
  const fileTarget = targetFromFiles(root);
  // Configured environments first; then the ones GitHub knows about, then production when the files name a host.
  const envs: (EnvironmentConfig & { configured: boolean })[] = configured.map((e) => ({ ...e, configured: true }));
  for (const [kind, d] of found.latest) if (!envs.some((e) => e.kind === kind)) envs.push({ kind, target: d.target === "other" ? (fileTarget ?? "other") : d.target, configured: false });
  if (fileTarget && !envs.some((e) => e.kind === "production")) envs.push({ kind: "production", target: fileTarget, configured: false });
  envs.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const environments = await Promise.all(
    envs.map(async (e): Promise<HostingEnv> => {
      // A deploy on another host is not this environment's: production moved from Vercel to a homeserver keeps no Vercel failure.
      const found_ = found.latest.get(e.kind);
      const deployment = found_ && (found_.target === e.target || found_.target === "other") ? found_ : undefined;
      const branch = e.branch ?? (e.kind === "production" ? defaultBranch : e.kind === "staging" ? "staging" : undefined);
      const { target: _t, ...dep } = deployment ?? ({} as never);
      return {
        ...e,
        ...(branch ? { branch } : {}),
        ...(deployment ? { deployment: dep as HostingEnv["deployment"] } : {}),
        ...(e.kind === "preview" ? { previews: found.previews } : {}),
        // Previews change per pull request: the readiness of production's address says more than one preview's.
        ready: await readiness(e, facts, e.url ?? (e.kind === "preview" ? undefined : deployment?.url), probe, cname),
      };
    }),
  );
  return { environments, github };
}

export const isUrl = (u: string) => URL.canParse(u) && /^https?:$/.test(new URL(u).protocol);
export async function addEnvironment(root: string, env: EnvironmentConfig): Promise<void> {
  if (!isEnv(env)) throw new Error("Onbekende omgeving of doel");
  if (env.url && !isUrl(env.url)) throw new Error("Het adres moet met https:// beginnen");
  if (env.branch && !/^[\w./-]+$/.test(env.branch)) throw new Error("Ongeldige branchnaam");
  const clean: EnvironmentConfig = { kind: env.kind, target: env.target, ...(env.branch ? { branch: env.branch } : {}), ...(env.url ? { url: env.url.replace(/\/+$/, "") } : {}) };
  await updateConfig(root, "environments", (old) => [...((old as unknown[] | undefined)?.filter((e) => !(isEnv(e) && e.kind === env.kind)) ?? []), clean]);
}
export const removeEnvironment = (root: string, kind: EnvKind) => updateConfig(root, "environments", (old) => ((old as unknown[] | undefined) ?? []).filter((e) => !(isEnv(e) && e.kind === kind)));

const stateText: Record<string, string | undefined> = { success: "live", failure: "failed", error: "failed", pending: "deploying", queued: "queued", in_progress: "deploying", inactive: "replaced", none: "no state" };
export function formatHosting(o: HostingOverview, environment?: string): string {
  const pick = environment ? o.environments.find((e) => e.kind === (kindOf(environment) ?? environment)) : undefined;
  const gh = o.github.state === "off" ? ` (${o.github.reason}; no deploys)` : "";
  if (environment && !pick) return `No environment ${environment}. Known: ${o.environments.map((e) => e.kind).join(", ") || "none"}.${gh}`;
  const line = (e: HostingEnv) => {
    const open = e.ready.filter((r) => r.state === "error").length;
    const d = e.deployment ? `${stateText[e.deployment.state] ?? e.deployment.state} ${e.deployment.sha} ${new Date(e.deployment.at).toISOString().slice(0, 16).replace("T", " ")}` : "no deploy found";
    return `${kindLabel[e.kind]}: ${targetLabel[e.target]}${e.branch ? `, ${e.branch}` : ""}, ${d}${e.previews !== undefined ? `, ${e.previews} preview deploys in 7 days` : ""}${open ? `, ${open} readiness points` : ""}`;
  };
  if (pick)
    return [
      line(pick),
      ...pick.ready.map((r) => `${r.state === "ok" ? "ok  " : r.state === "error" ? "FIX " : "-   "}${r.label}: ${r.detail}`),
      ...(pick.deployment?.log.length ? ["Last log:", ...pick.deployment.log.map((l) => `  ${new Date(l.at).toISOString().slice(11, 16)} ${l.state}${l.text ? ` ${l.text}` : ""}`)] : []),
      ...(pick.deployment?.logUrl ? [`Logs: ${pick.deployment.logUrl}`] : []),
    ].join("\n");
  if (!o.environments.length) return `No environments found: no GitHub deployments and no host config.${gh} Add one in .rigora/config.json "environments" or on the Hosting screen.`;
  return [`${o.environments.length} environments.${gh}`, ...o.environments.map(line)].join("\n");
}
