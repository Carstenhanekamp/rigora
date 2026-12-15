import { apexOf, domainOf, GhMissing, ghRun, kindOf, liveProbe, projectFacts, readDeployments, readiness, targetFromFiles, type Cname, type FoundDeploys, type Net, type Probe, type Run } from "@rigora/adapters";
import { readConfig, updateConfig } from "@rigora/core";
import type { DnsRow, EnvironmentConfig, EnvKind, HostingEnv, HostingMove, HostingOverview, HostTarget, MoveStep, MoveStepId, ReadyItem } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { resolveCname } from "node:dns/promises";
import { isIPv4 } from "node:net";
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
  const move = await readMove(root);
  if (!move) return { environments, github };
  const ready = await readiness({ kind: "production", target: move.to.target, url: move.to.url }, facts, move.to.url, probe, cname);
  // A deploy GitHub knows on the new host, made after the move started. shortcut: newest deploy per kind only; VPS and homeserver deploys rarely show up there, the user marks those.
  const deployed = move.to.target !== "other" && [...found.latest.values()].some((d) => d.target === move.to.target && d.state === "success" && d.at >= move.started);
  return { environments, github, move: { ...move, ready, steps: moveSteps(move, ready, deployed) } };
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
  if (o.move) {
    const at = o.move.steps.findIndex((s) => s.state !== "klaar");
    const move = `Move: ${targetLabel[o.move.from]} → ${targetLabel[o.move.to.target]}, ${at < 0 ? "all 5 steps done, the user finishes it in the app" : `step ${at + 1} of 5 (${MOVE_STEPS[at].en})`}`;
    return [formatHosting({ ...o, move: undefined }), move].join("\n");
  }
  if (!o.environments.length) return `No environments found: no GitHub deployments and no host config.${gh} Add one in .rigora/config.json "environments" or on the Hosting screen.`;
  return [`${o.environments.length} environments.${gh}`, ...o.environments.map(line)].join("\n");
}

// Verhuizen (plan 0016): a guided checklist. Rigora keeps the state; the user and Claude do the work. It never moves data or changes DNS.
export const MOVE_STEPS: { id: MoveStepId; label: string; en: string }[] = [
  { id: "ready", label: "Readiness-check op het nieuwe doel", en: "readiness check on the new target" },
  { id: "parallel", label: "Parallel uitrollen en testen", en: "deploy side by side and test" },
  { id: "data", label: "Database en uploads overzetten", en: "move database and uploads" },
  { id: "dns", label: "DNS omzetten", en: "switch DNS" },
  { id: "old", label: "Oude doel uitzetten", en: "turn off the old target" },
];
const MARKABLE: MoveStepId[] = ["parallel", "data", "dns", "old"]; // the readiness step is klaar only when the check passes

export const moveSteps = (move: HostingMove, ready: ReadyItem[], deployed: boolean): MoveStep[] =>
  MOVE_STEPS.map(({ id, label }) => ({
    id,
    label,
    state: (id === "ready" ? ready.every((r) => r.state === "ok") : move.done.includes(id) || (id === "parallel" && deployed)) ? "klaar" : "open",
  }));

const isMove = (m: unknown): m is HostingMove => {
  const v = m as HostingMove;
  return !!v && typeof v === "object" && TARGETS.includes(v.from) && !!v.to && TARGETS.includes(v.to.target) && typeof v.to.url === "string" && isUrl(v.to.url) && typeof v.started === "number" && Array.isArray(v.done);
};
export async function readMove(root: string): Promise<HostingMove | undefined> {
  const m = ((await readConfig(root)).hosting as { move?: unknown } | undefined)?.move;
  return isMove(m) ? { ...m, done: m.done.filter((d) => MARKABLE.includes(d)) } : undefined;
}
// Only the move changes; other keys under hosting stay. An empty hosting key is left out.
const writeMove = (root: string, change: (move: HostingMove | undefined) => HostingMove | undefined) =>
  updateConfig(root, "hosting", (old) => {
    const { move, ...rest } = (old && typeof old === "object" ? old : {}) as { move?: unknown };
    const next = change(isMove(move) ? move : undefined);
    return next ? { ...rest, move: next } : Object.keys(rest).length ? rest : undefined;
  });

// Start verhuizing (the user's click): from production's host to the new target.
export async function startMove(root: string, from: HostTarget, to: { target: HostTarget; url: string }, now = Date.now()): Promise<void> {
  if (!TARGETS.includes(from) || !TARGETS.includes(to?.target)) throw new Error("Onbekend doel");
  if (from === to.target) throw new Error("Het nieuwe doel is hetzelfde als het huidige");
  if (typeof to.url !== "string" || !isUrl(to.url.trim())) throw new Error("Het adres moet met https:// beginnen");
  await writeMove(root, (old) => {
    if (old) throw new Error("Er loopt al een verhuizing");
    return { from, to: { target: to.target, url: to.url.trim().replace(/\/+$/, "") }, started: now, done: [] };
  });
}
export async function markMoveStep(root: string, step: MoveStepId, on: boolean): Promise<void> {
  if (!MARKABLE.includes(step)) throw new Error("Deze stap kan niet worden afgevinkt");
  await writeMove(root, (old) => {
    if (!old) throw new Error("Er loopt geen verhuizing");
    return { ...old, done: on ? [...new Set([...old.done, step])] : old.done.filter((d) => d !== step) };
  });
}
export const stopMove = (root: string) => writeMove(root, () => undefined);
// Verhuizing afronden (the user's click): the new target becomes production, with production's branch. Only when every step is klaar.
export async function finishMove(root: string, o: HostingOverview): Promise<void> {
  if (!o.move) throw new Error("Er loopt geen verhuizing");
  if (o.move.steps.some((s) => s.state !== "klaar")) throw new Error("Nog niet alle stappen zijn klaar");
  const branch = o.environments.find((e) => e.kind === "production")?.branch;
  await addEnvironment(root, { kind: "production", target: o.move.to.target, url: o.move.to.url, ...(branch ? { branch } : {}) });
  await stopMove(root);
}

// DNS omzetten: what each domain points to now, and what it should point to. Only reads (A and CNAME lookups); Rigora never writes DNS.
// shortcut: "needed" comes from the new target's address; hosts like Vercel name their own records in their dashboard, add those per host when asked.
export async function moveDns(root: string, move: HostingMove, net: Pick<Net, "a" | "cname">, domains: string[]): Promise<DnsRow[]> {
  const host = new URL(move.to.url).hostname;
  const production = (await readEnvironments(root)).find((e) => e.kind === "production")?.url;
  const names = [...new Set([...domains, ...(domains.length || !production ? [] : [domainOf(production)])])].filter((n): n is string => !!n && n !== host);
  const ips = isIPv4(host) ? [host] : await net.a(host).catch(() => [] as string[]);
  return Promise.all(
    names.map(async (name): Promise<DnsRow> => {
      const useA = apexOf(name) === name || isIPv4(host); // an apex cannot have a CNAME
      const needed = useA ? ips : [host];
      const row = { name, type: useA ? "A" : "CNAME", needed } as const;
      try {
        const cname = await net.cname(name);
        const now = cname.length ? cname : await net.a(name);
        const same = (a: string[], b: string[]) => a.length > 0 && a.length === b.length && a.every((x) => b.includes(x.replace(/\.$/, "")));
        return { ...row, now, ok: same(now, needed) && (useA ? !cname.length : cname.length > 0) };
      } catch {
        return { ...row, now: [], ok: false, error: "geen antwoord van DNS" };
      }
    }),
  );
}
