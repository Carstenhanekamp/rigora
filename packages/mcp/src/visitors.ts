import { findScripts, liveRybbit, readRybbit, RYBBIT_ERRORS, VISITOR_PERIODS, type RybbitGet } from "@rigora/adapters";
import { readConfig, updateConfig } from "@rigora/core";
import type { AnalyticsScript, VisitorsConfig, VisitorsOverview } from "@rigora/protocol";

// Visitors (plan 0021): the user's own Rybbit. Address and site ID in .rigora/config.json, the key never here.

export const providerLabel: Record<AnalyticsScript["provider"], string> = {
  rybbit: "Rybbit",
  plausible: "Plausible",
  umami: "Umami",
  google: "Google Analytics",
  vercel: "Vercel Analytics",
  posthog: "PostHog",
  fathom: "Fathom",
  matomo: "Matomo",
};

const isConfig = (c: unknown): c is VisitorsConfig => !!c && typeof (c as VisitorsConfig).url === "string" && (c as VisitorsConfig).url.length <= 190 && typeof (c as VisitorsConfig).site === "string";
export const readVisitorsConfig = async (root: string): Promise<VisitorsConfig | undefined> => {
  const c = (await readConfig(root)).visitors;
  return isConfig(c) ? c : undefined;
};
const period = (days: unknown) => (VISITOR_PERIODS.includes(Number(days)) ? Number(days) : 7);

// files: layout files from the index. Without a key: the config and the scripts only.
export async function readVisitors(root: string, files: readonly string[], key?: string, days?: unknown, get: RybbitGet = liveRybbit): Promise<VisitorsOverview> {
  const [config, scripts] = await Promise.all([readVisitorsConfig(root), findScripts(root, files)]);
  if (!config || !key) return { ...(config ? { config } : {}), scripts };
  try {
    return { config, scripts, stats: await readRybbit(config, key, period(days), get) };
  } catch (e) {
    return { config, scripts, error: (e as Error).message };
  }
}

// The key leaves the computer only for the Rybbit the user typed, over https. Saved only when Rybbit accepts it.
export async function connectVisitors(root: string, files: readonly string[], input: { url?: unknown; site?: unknown; key?: unknown }, days?: unknown, get: RybbitGet = liveRybbit): Promise<VisitorsOverview> {
  const url = String(input.url ?? "").trim().replace(/\/+$/, "");
  const site = String(input.site ?? "").trim();
  const key = String(input.key ?? "").trim();
  if (url.length > 190) throw new Error("Het adres is te lang"); // the keychain name is capped at 200
  if (!URL.canParse(url) || new URL(url).protocol !== "https:" || new URL(url).search || new URL(url).hash) throw new Error("Het adres moet met https:// beginnen");
  if (!/^[\w-]{1,64}$/.test(site)) throw new Error("Ongeldig site-ID");
  if (!key) throw new Error("Geen API-sleutel");
  const config = { url, site };
  const stats = await readRybbit(config, key, period(days), get); // throws when Rybbit refuses
  await updateConfig(root, "visitors", () => config);
  return { config, scripts: await findScripts(root, files), stats };
}

export const disconnectVisitors = (root: string) => updateConfig(root, "visitors", () => undefined);

const n = (v: number) => Math.round(v).toLocaleString("en-US");
const top = (list: { value: string; count: number }[]) => list.slice(0, 5).map((r) => `${r.value || "(direct)"} ${n(r.count)}`).join(" · ") || "none";
const scriptLine = (scripts: AnalyticsScript[]) => (scripts.length ? `Tracking script in code: ${scripts.map((s) => `${providerLabel[s.provider]} (${s.file})`).join(", ")}.` : "No analytics script found in the code.");

// keyMissing: connected, but the key could not be read here.
export function formatVisitors(o: VisitorsOverview, keyMissing = false): string {
  if (!o.config) return `Visitor stats not connected. ${scriptLine(o.scripts)} Connect the user's own Rybbit on Rigora's Bezoekers screen.`;
  const head = `Rybbit ${new URL(o.config.url).host}, site ${o.config.site}`;
  if (o.error) return `${head}: ${RYBBIT_ERRORS[o.error] ?? o.error.replace(/^Rybbit gaf fout (\d+)$/, "Rybbit answered with HTTP $1")}.`;
  if (!o.stats) return `${head}. ${keyMissing ? "The API key is not readable here (it stays in the OS keychain); open Bezoekers in Rigora." : "No numbers."} ${scriptLine(o.scripts)}`;
  const s = o.stats;
  const minutes = Math.floor(s.duration / 60);
  return [
    `${head}, last ${s.days} days`,
    `${n(s.visitors)} visitors · ${n(s.pageviews)} pageviews · ${n(s.sessions)} sessions · bounce ${Math.round(s.bounceRate)}% · avg visit ${minutes}m ${Math.round(s.duration % 60)}s`,
    `Top pages: ${top(s.pages)}`,
    `Top sources: ${top(s.sources)}`,
  ].join("\n");
}
