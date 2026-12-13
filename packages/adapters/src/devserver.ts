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

// The first local address a dev server prints: Next.js "- Local: http://localhost:3000", Vite "Local: http://localhost:5173/".
export function urlInOutput(out: string): string | undefined {
  const m = /(https?):\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d{2,5})/.exec(plain(out));
  return m ? `${m[1]}://localhost:${m[2]}` : undefined;
}

// Only read when the server stopped: Next.js also prints "Port 3000 is in use, using 3001 instead" and carries on.
export function busyPort(out: string): number | undefined {
  const m = /(?:EADDRINUSE|already in use)\D*?(\d{2,5})|port (\d{2,5}) is (?:already )?in use/i.exec(plain(out));
  return m ? Number(m[1] ?? m[2]) : undefined;
}

export function stopMessage(out: string): string {
  const port = busyPort(out);
  if (port) return `Poort ${port} is al in gebruik.`;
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

// A small file only this project serves, to recognise its dev server: the first file in public/, or the app favicon.
export async function projectProbe(root: string): Promise<{ path: string; body: Buffer } | undefined> {
  const files = await readdir(join(root, "public"), { withFileTypes: true }).catch(() => []);
  const candidates = [
    ...files.filter((f) => f.isFile() && /^[\w.-]+$/.test(f.name)).map((f) => ({ path: `/${f.name}`, file: join(root, "public", f.name) })),
    { path: "/favicon.ico", file: join(root, "app", "favicon.ico") },
    { path: "/favicon.ico", file: join(root, "src", "app", "favicon.ico") },
  ];
  for (const c of candidates) {
    const size = await stat(c.file).then((s) => s.size, () => -1);
    if (size > 0 && size < 512 * 1024) return { path: c.path, body: await readFile(c.file) };
  }
  return undefined;
}
