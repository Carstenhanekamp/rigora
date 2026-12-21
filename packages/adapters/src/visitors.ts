import type { AnalyticsScript, VisitorCount, VisitorsConfig, VisitorStats } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

// Visitors (plan 0021): numbers from the user's own Rybbit, read with their own API key.

export const VISITOR_PERIODS = [7, 30, 90];
export const keyName = (url: string) => `rybbit:${url}`; // the keychain account; the app uses the same name

// GET with the key; answers the parsed JSON or throws a message for the screen.
export type RybbitGet = (url: string, key: string) => Promise<unknown>;
export const liveRybbit: RybbitGet = async (url, key) => {
  // No redirects: the key must only go to the address the user typed.
  const res = await fetch(url, { headers: { authorization: `Bearer ${key}` }, redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch((e: Error) => {
    throw new Error(e.name === "TimeoutError" || e.name === "AbortError" ? "Rybbit did not answer in time" : "Rybbit could not be reached");
  });
  if (res.status >= 300 && res.status < 400) throw new Error("Rybbit redirected; the key only goes to the configured address");
  if (res.status === 401 || res.status === 403) throw new Error("Rybbit refused the API key");
  if (res.status === 404) throw new Error("Site not found in Rybbit");
  if (!res.ok) throw new Error(`Rybbit answered with HTTP ${res.status}`);
  return res.json();
};

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
// Paths and referrers come from anyone who visits the site (referrer spam): no control or bidi characters, at most 80.
export const cleanValue = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, 80);
const counts = (body: unknown): VisitorCount[] =>
  ((body as { data?: { data?: { value?: unknown; count?: unknown }[] } })?.data?.data ?? []).map((r) => ({ value: cleanValue(r.value), count: num(r.count) }));

export async function readRybbit(config: VisitorsConfig, key: string, days: number, get: RybbitGet = liveRybbit, today = new Date()): Promise<VisitorStats> {
  const dayList = Array.from({ length: days }, (_, i) => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i))));
  const range = new URLSearchParams({ start_date: dayList[0], end_date: dayList[days - 1], time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const api = (path: string, extra: Record<string, string> = {}) => get(`${config.url}/api/sites/${encodeURIComponent(config.site)}/${path}?${new URLSearchParams({ ...Object.fromEntries(range), ...extra })}`, key);
  const [overview, series, pages, sources] = await Promise.all([
    api("overview"),
    api("overview/time-series", { bucket: "day" }),
    api("metric", { parameter: "pathname", limit: "10" }),
    api("metric", { parameter: "referrer", limit: "10" }),
  ]);
  const o = ((overview as { data?: Record<string, unknown> })?.data ?? {}) as Record<string, unknown>;
  const byDay = new Map(((series as { data?: Record<string, unknown>[] })?.data ?? []).map((r) => [String(r.time ?? "").slice(0, 10), r]));
  return {
    days,
    visitors: num(o.users),
    pageviews: num(o.pageviews),
    sessions: num(o.sessions),
    bounceRate: num(o.bounce_rate),
    duration: num(o.session_duration),
    perDay: dayList.map((day) => ({ day, visitors: num(byDay.get(day)?.users), pageviews: num(byDay.get(day)?.pageviews) })), // days without data are 0
    pages: counts(pages),
    sources: counts(sources),
  };
}

// Analytics scripts in the code. Rybbit's snippet is <script src="https://…/api/script.js" data-site-id="…">.
const PROVIDERS: [AnalyticsScript["provider"], RegExp][] = [
  ["rybbit", /rybbit|\/api\/script\.js[^>]*data-site-id|data-site-id[^>]*\/api\/script\.js/i],
  ["plausible", /plausible/i],
  ["umami", /umami|data-website-id/i],
  ["google", /googletagmanager\.com|gtag\(|@next\/third-parties\/google|GoogleAnalytics/],
  ["vercel", /@vercel\/analytics/],
  ["posthog", /posthog/i],
  ["fathom", /usefathom|fathom-client/i],
  ["matomo", /matomo/i],
];
const ENTRY_FILES = ["pages/_app", "pages/_document", "src/pages/_app", "src/pages/_document"].flatMap((f) => [".tsx", ".jsx", ".ts", ".js"].map((x) => f + x));

// files: candidates from the index (layouts); package.json and the pages router's _app and _document are always read.
export async function findScripts(root: string, files: readonly string[]): Promise<AnalyticsScript[]> {
  const found: AnalyticsScript[] = [];
  for (const file of ["package.json", ...new Set([...files, ...ENTRY_FILES])]) {
    let text = await readFile(join(root, ...file.split("/")), "utf8").catch(() => "");
    if (file === "package.json" && text) {
      let pkg: { dependencies?: object; devDependencies?: object } = {};
      try {
        pkg = JSON.parse(text);
      } catch {}
      text = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).join("\n"); // names only, not scripts or the description
    }
    for (const [provider, re] of PROVIDERS) {
      if (!re.test(text) || found.some((f) => f.provider === provider)) continue;
      const src = provider === "rybbit" ? /["'](https:\/\/[^"'\s]+?)\/api\/script\.js["']/.exec(text)?.[1] : undefined;
      const site = provider === "rybbit" ? /data-site-id=\{?["']([^"']+)["']/.exec(text)?.[1] : undefined;
      found.push({ provider, file, ...(src ? { url: src } : {}), ...(site ? { site } : {}) });
    }
  }
  return found;
}

// For `rigora mcp`, which runs without the app: the OS's own tool reads the entry the app wrote (decision 0022).
export type Exec = (file: string, args: string[]) => Promise<string>;
const liveExec: Exec = (file, args) => promisify(execFile)(file, args, { timeout: 30_000 }).then((r) => r.stdout);
export async function readKeychain(name: string, exec: Exec = liveExec, platform = process.platform): Promise<string | undefined> {
  const read = async (account: string) => {
    const cmd: [string, string[]] | undefined =
      platform === "darwin" ? ["security", ["find-generic-password", "-s", "rigora", "-a", account, "-w"]] : platform === "linux" ? ["secret-tool", ["lookup", "service", "rigora", "username", account]] : undefined;
    return cmd && ((await exec(...cmd).catch(() => "")).trim() || undefined);
  };
  // shortcut: Windows has no built-in reader for Credential Manager; the MCP tool answers without numbers there.
  if (platform !== "darwin") return read(name);
  // On macOS the app keeps all secrets in one "vault" item (apps/desktop/src-tauri/src/secret.rs); older ones stand alone.
  const vault = (await read("vault")) ?? "{}";
  let inVault: unknown;
  // `security -w` prints hex when the value holds non-ASCII; JSON itself never looks like hex.
  try { inVault = JSON.parse(/^[0-9a-f]+$/i.test(vault) ? Buffer.from(vault, "hex").toString() : vault)[name]; } catch { /* unreadable vault: try the old item */ }
  return typeof inVault === "string" ? inVault : read(name);
}
