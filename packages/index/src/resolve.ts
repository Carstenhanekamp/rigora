import type { IndexedFile, Route } from "@rigora/protocol";
import { posix } from "node:path";
import { ts } from "ts-morph";

// Import resolution and route matching, shared by structure.ts and paths.ts (kept apart so neither imports the other).

const extensions = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs"];

// tsconfig.json `paths` (with `baseUrl`) as [prefix, suffix, targets] for `@/*`-style aliases.
// shortcut: no `extends`; a tsconfig that inherits its paths is not followed yet.
export function aliasesOf(tsconfigText: string | undefined): [string, string, string[]][] {
  if (!tsconfigText) return [];
  const options = ts.parseConfigFileTextToJson("tsconfig.json", tsconfigText).config?.compilerOptions ?? {};
  const base = posix.normalize(options.baseUrl ?? ".");
  return Object.entries((options.paths ?? {}) as Record<string, string[]>).map(([pattern, targets]) => {
    const [prefix, suffix = ""] = pattern.split("*");
    return [prefix, suffix, targets.map((t) => posix.join(base, t))];
  });
}

// An import specifier to a project file, or undefined for packages and files outside the index.
export function resolveImport(from: string, spec: string, files: Map<string, IndexedFile>, aliases: [string, string, string[]][]): string | undefined {
  const bases: string[] = [];
  if (spec.startsWith(".")) bases.push(posix.join(posix.dirname(from), spec));
  else
    for (const [prefix, suffix, targets] of aliases) {
      const star = pattern(prefix, suffix, spec);
      if (star !== undefined) bases.push(...targets.map((t) => t.replace("*", star)));
    }
  for (const base of bases.map((b) => posix.normalize(b)))
    for (const candidate of [base, ...extensions.map((e) => base + e), ...extensions.map((e) => `${base}/index${e}`)])
      if (files.has(candidate)) return candidate;
  return undefined;
}

function pattern(prefix: string, suffix: string, spec: string): string | undefined {
  const wildcard = prefix.length < spec.length && spec.startsWith(prefix) && spec.endsWith(suffix);
  if (!wildcard) return spec === prefix ? "" : undefined;
  return spec.slice(prefix.length, spec.length - suffix.length);
}

const segments = (url: string) => url.split(/[?#]/)[0].split("/").filter(Boolean);

// Does a fetched URL hit this route path? `[x]` takes one segment, `[...x]` one or more, `[[...x]]` any.
// A `*` in the URL (a template part, plan 0067) stands for any one segment.
export function matchesRoute(url: string, route: string): boolean {
  const got = segments(url);
  const want = route.split("/").filter(Boolean);
  for (let i = 0; i < want.length; i++) {
    const w = want[i];
    if (w.startsWith("[[...")) return true;
    if (w.startsWith("[...")) return got.length > i;
    if (got[i] === undefined || (!w.startsWith("[") && w !== got[i] && got[i] !== "*")) return false;
  }
  return got.length === want.length;
}

// Per segment, how closely a route fits a URL: static before `[x]` before `[...x]` before `[[...x]]`. A `*` is a
// variable, so for it `[x]` fits better than a static segment that it only might equal.
function fit(url: string, route: string): number[] {
  const got = segments(url);
  return route
    .split("/")
    .filter(Boolean)
    .map((w, i) => (w.startsWith("[[...") ? 0 : w.startsWith("[...") ? 1 : w.startsWith("[") ? (got[i] === "*" ? 3 : 2) : got[i] === "*" ? 2 : 3));
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0.5) - (b[i] ?? 0.5); // an exact end beats an optional catch-all
    if (d) return d;
  }
  return 0;
}

// A catch-all in the `(payload)` route group is Payload's REST API.
export const payloadRest = (r: Route) => r.file.split("/").includes("(payload)") && r.path.split("/").some((s) => s.startsWith("[..."));

export type ApiMatch = { route: Route; slug?: string } | { tied: string[] } | undefined;

// The route handler a fetched URL reaches: the most specific match. Equally specific matches are a tie, and Rigora
// picks none. Payload's REST catch-all only takes URLs no other handler matches; `slug` is the collection it serves.
export function apiFor(url: string, handlers: Route[]): ApiMatch {
  const matches = handlers.filter((r) => matchesRoute(url, r.path));
  const own = matches.filter((r) => !payloadRest(r));
  if (own.length) {
    const ranked = own.map((route) => ({ route, fit: fit(url, route.path) })).sort((a, b) => compare(b.fit, a.fit));
    const tied = ranked.filter((r) => compare(r.fit, ranked[0].fit) === 0);
    return tied.length > 1 ? { tied: tied.map((r) => r.route.path) } : { route: ranked[0].route };
  }
  const rest = matches[0];
  if (!rest) return undefined;
  const prefix = rest.path.split("/").filter(Boolean).findIndex((s) => s.startsWith("["));
  const got = segments(url);
  const slug = got[prefix] === "globals" ? got[prefix + 1] : got[prefix];
  return slug && slug !== "*" ? { route: rest, slug } : { tied: [rest.path] };
}
