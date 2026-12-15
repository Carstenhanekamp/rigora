import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

// Echte pagina (plan 0018, step 6): the project's own dev server, started on a click. The pure parts live here; the
// process itself is the sidecar's (apps/desktop/sidecar/devserver.ts). Decision 0020.

export const DEV_SCRIPTS = ["dev", "develop", "start:dev"];

export async function devScript(root: string): Promise<{ name: string; command: string } | undefined> {
  const scripts = (await readFile(join(root, "package.json"), "utf8").then(JSON.parse, () => ({})))?.scripts ?? {};
  const name = DEV_SCRIPTS.find((s) => typeof scripts[s] === "string");
  return name ? { name, command: scripts[name] } : undefined;
}

// The ports an already running dev server of the project may use: the one in the script, then Next.js' defaults.
export function candidatePorts(command: string): number[] {
  const m = /(?:-p|--port)[ =](\d{2,5})|PORT=(\d{2,5})/.exec(command);
  return [...new Set([...(m ? [Number(m[1] ?? m[2])] : []), 3000, 3001, 3002, 3003])];
}

const plain = (out: string) => out.replace(/\u001b\[[0-9;]*m/g, "");

const local = "(https?):\\/\\/(?:localhost|127\\.0\\.0\\.1|\\[::1\\]|0\\.0\\.0\\.0):(\\d{2,5})";

// The address a dev server prints on its Local line (Next.js "- Local: http://localhost:3000", Vite "Local: http://localhost:5173/"),
// else the first local address in the output.
export function urlInOutput(out: string): string | undefined {
  const text = plain(out);
  const m = new RegExp(`Local:\\s*${local}`).exec(text) ?? new RegExp(local).exec(text);
  return m ? `${m[1]}://localhost:${m[2]}` : undefined;
}

// A port that could not be opened. Not Next.js' "Port 3000 is in use, using available port 3001 instead": that one carries on.
export function busyPort(out: string): number | undefined {
  const m = /(?:EADDRINUSE|address already in use)[^\d\n]*(\d{2,5})|port (\d{2,5}) is already in use/i.exec(plain(out));
  return m ? Number(m[1] ?? m[2]) : undefined;
}

export function stopMessage(out: string): string {
  const port = busyPort(out);
  if (port) return `Poort ${port} is al in gebruik.`;
  // sh "command not found", cmd "is not recognized", or Node missing a package: the project's packages are not installed
  const tail = plain(out).split("\n").slice(-8).join("\n"); // only the end: an earlier tool's error in a predev script is not the reason
  if (/command not found|is not recognized as an internal or external command|wordt niet herkend als een interne|Cannot find module '(next|vite|payload|@payloadcms\/[\w-]+)(\/[^']*)?'/i.test(tail)) return "De pakketten van het project zijn niet geïnstalleerd. Installeer ze eerst (bijvoorbeeld pnpm install).";
  const last = plain(out).split("\n").map((l) => l.trim()).filter(Boolean).at(-1);
  return last ? `De dev-server is gestopt: ${last.slice(0, 160)}` : "De dev-server is gestopt.";
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// /blog/[slug] matches /blog/hello; [...x] one or more segments; [[...x]] zero or more.
export function routePattern(route: string): RegExp {
  const parts = route
    .split("/")
    .filter(Boolean)
    .map((seg) => (/^\[\[\.\.\.[^\]]+\]\]$/.test(seg) ? "(?:/[^?#]+)?" : /^\[\.\.\.[^\]]+\]$/.test(seg) ? "/[^?#]+" : /^\[[^\]]+\]$/.test(seg) ? "/[^/?#]+" : `/${escape(seg)}`));
  return new RegExp(`^${parts.join("")}/?$`);
}

// Same-site links from a page and every <loc> of a sitemap (those carry the production domain, so only the path counts).
export function pathsIn(text: string, base: string): string[] {
  const origin = new URL(base).origin;
  const paths: string[] = [];
  for (const m of text.matchAll(/href="([^"]+)"|<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    try {
      const url = new URL((m[1] ?? m[2]).replace(/&amp;/g, "&"), base);
      if (m[1] && url.origin !== origin) continue;
      if (url.pathname.startsWith("/_next/") || /\.[a-z0-9]{2,5}$/i.test(url.pathname)) continue; // assets, not pages
      paths.push(url.pathname);
    } catch {} // not a URL
  }
  return paths;
}

export type GetText = (url: string) => Promise<string>;

// A real path for the route: itself when static, else the first matching link on /, the route's static parent or the sitemap.
export async function pagePath(base: string, route: string, get: GetText): Promise<string | undefined> {
  const segs = route.split("/");
  const first = segs.findIndex((s) => s.startsWith("["));
  if (first < 0) return route;
  const parent = segs.slice(0, first).join("/") || "/";
  if (/^\[\[\.\.\./.test(segs[first]) && first === segs.length - 1) return parent; // optional catch-all: the parent is the page
  const pattern = routePattern(route);
  for (const source of new Set(["/", parent, "/sitemap.xml"])) {
    const text = await get(new URL(source, base).href).catch(() => "");
    const hit = pathsIn(text, base).find((p) => pattern.test(p));
    if (hit) return hit;
  }
  return undefined;
}

// Files that create-next-app and the Payload templates ship unchanged: every project from a template serves the same bytes.
const TEMPLATE_FILES = /^(next|vercel|file|globe|window)\.svg$|^favicon\.(ico|svg|png)$|^(apple-touch-icon|icon)\.png$|^robots\.txt$|^website-template-OG\.webp$/i;

// Up to three files from public/ that this project serves and a template does not, to recognise its dev server.
// None (only template files): the project is never matched, and Rigora starts its own server.
export async function projectProbe(root: string): Promise<{ path: string; body: Buffer }[]> {
  const files = await readdir(join(root, "public"), { withFileTypes: true }).catch(() => []);
  const probe: { path: string; body: Buffer }[] = [];
  for (const f of files.sort((a, b) => a.name.localeCompare(b.name))) {
    if (probe.length === 3) break;
    if (!f.isFile() || f.name.startsWith(".") || !/^[\w.-]+$/.test(f.name) || TEMPLATE_FILES.test(f.name)) continue;
    const file = join(root, "public", f.name);
    const size = await stat(file).then((s) => s.size, () => -1);
    if (size > 0 && size < 512 * 1024) probe.push({ path: `/${f.name}`, body: await readFile(file) });
  }
  return probe;
}

// A page that forbids frames shows blank in the panel; the panel then shows its address instead.
export const frameBlocked = (headers: Headers) => headers.has("x-frame-options") || /frame-ancestors/i.test(headers.get("content-security-policy") ?? "");
