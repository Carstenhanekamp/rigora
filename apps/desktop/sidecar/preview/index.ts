import { writeJson } from "@rigora/core";
import { cacheDir, previewsFile, readPreviews } from "@rigora/index";
import type { ComponentInfo, PreviewStatus, Structure } from "@rigora/protocol";
import type { BuildOptions, Plugin } from "esbuild";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { builtinModules } from "node:module";
import { dirname, join, posix, relative, isAbsolute } from "node:path";
import { shimFor } from "./shims.ts";

// Plan 0018 / decision 0019: each component is bundled here with esbuild (the component's code never runs in this
// process) and served from 127.0.0.1 to a sandboxed iframe whose CSP blocks every network request.

export type PreviewBuild = { ok: true; url: string } | Exclude<PreviewStatus, { ok: true }>;
type Failure = Exclude<PreviewStatus, { ok: true }>;

// esbuild reads this variable once, while it loads. It must not stay: every command Rigora starts would get it, and then
// `npm ci` fails in a project with another version of esbuild.
export async function withBinary<T>(binary: string, load: () => Promise<T>): Promise<T> {
  process.env.ESBUILD_BINARY_PATH = binary;
  try {
    return await load();
  } finally {
    delete process.env.ESBUILD_BINARY_PATH;
  }
}
async function loadEsbuild() {
  const load = () => import("esbuild");
  // The packaged sidecar is one file; esbuild's binary ships next to it (scripts/build-sidecar.mjs).
  if (!process.env.ESBUILD_BINARY_PATH && (await import("node:sea").then((sea) => sea.isSea()).catch(() => false)))
    return withBinary(join(dirname(process.execPath), process.platform === "win32" ? "rigora-esbuild.exe" : "rigora-esbuild"), load);
  return load();
}

// The folders a preview may read: the project, and the Git checkout around it (a monorepo's other packages).
export function allowedRoots(root: string): string[] {
  const real = realpathSync(root);
  for (let dir = real; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return dir === real ? [real] : [real, dir];
    if (dirname(dir) === dir) return [real];
  }
}
const inside = (file: string, roots: string[]) => roots.some((r) => {
  const rel = relative(r, file);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
});

// Stand-ins for Next.js and server modules, external public-folder URLs, and a guard: every file the bundle reads
// must be inside `roots` after symlinks are followed, so nothing from elsewhere on the computer reaches the frame.
export function shims(root: string, roots = allowedRoots(root)): Plugin {
  // A bare `buffer` or `events` is the npm package when the project has it installed, the Node module otherwise.
  const builtins = builtinModules.filter((m) => !existsSync(join(root, "node_modules", m, "package.json")));
  return {
    name: "rigora-shims",
    setup(build) {
      // One stand-in per importing file, because it exports exactly the names that file imports.
      build.onResolve({ filter: /^[^./]/ }, (args) =>
        args.pluginData?.guard || shimFor(args.path, "", builtins) === undefined ? undefined : { path: `${args.path}|${args.importer}`, namespace: "rigora-shim" },
      );
      build.onLoad({ filter: /.*/, namespace: "rigora-shim" }, async (args) => {
        const [id, importer] = [args.path.slice(0, args.path.indexOf("|")), args.path.slice(args.path.indexOf("|") + 1)];
        return { contents: shimFor(id, await readFile(importer, "utf8").catch(() => ""), builtins), loader: "js", resolveDir: root };
      });
      // url(/x.png) points at the site's public folder, which the preview cannot reach.
      build.onResolve({ filter: /^\// }, (args) => (args.kind === "url-token" || args.kind === "import-rule" ? { path: args.path, external: true } : undefined));
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.pluginData?.guard) return undefined;
        const { path, errors, external, namespace, sideEffects, suffix } = await build.resolve(args.path, { kind: args.kind, importer: args.importer, resolveDir: args.resolveDir, pluginData: { guard: true } });
        if (errors.length || external || namespace !== "file") return { path, errors, external, namespace, sideEffects, suffix };
        let real: string;
        try {
          real = realpathSync(path);
        } catch {
          return { errors: [{ text: `Could not read "${args.path}"` }] };
        }
        // shortcut: packages linked from outside the checkout (pnpm's global virtual store, npm link) are refused too.
        if (!inside(real, roots)) return { errors: [{ text: `"${args.path}" is outside the project` }] };
        return { path, sideEffects, suffix };
      });
    },
  };
}

// Runs before any module code, so an error while the component's imports load is reported too.
const early = `globalThis.process ??= { env: {}, cwd: () => "/", platform: "browser" };
globalThis.__rigora = { done: false, post: (m) => parent.postMessage({ rigora: true, ...m }, "*") };
globalThis.__rigora.fail = (e) => { if (!__rigora.done) { __rigora.done = true; __rigora.post({ type: "error", message: String((e && e.message) || e).slice(0, 300) }); } };
addEventListener("error", (e) => __rigora.fail(e.error || e.message));
addEventListener("unhandledrejection", (e) => __rigora.fail(e.reason));`;

// Mounts the component with its props in an error boundary, scales it to fit the frame and tells the app how it went.
const bootstrap = (file: string, name: string, props: object, wrap: string[]) => `
import * as React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import * as mod from ${JSON.stringify("./" + file)};
const { post, fail } = globalThis.__rigora;
class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { globalThis.__rigora.done = false; fail(error); }
  render() { return this.state.error ? null : this.props.children; }
}
const C = mod[${JSON.stringify(name)}] ?? mod.default;
const el = document.getElementById("rigora-root");
const fit = () => {
  const w = el.offsetWidth, h = el.offsetHeight;
  if (!w || !h) return false;
  const s = Math.min(1, innerWidth / w, innerHeight / h);
  el.style.transform = "translate(" + Math.max(0, (innerWidth - w * s) / 2) + "px," + Math.max(0, (innerHeight - h * s) / 2) + "px) scale(" + s + ")";
  return true;
};
new ResizeObserver(fit).observe(el);
addEventListener("resize", fit);
// Rendered synchronously, so it also works while the window is hidden (no animation frames there).
try {
  const root = createRoot(el);
  const tree = ${JSON.stringify(wrap)}.reduceRight((child, className) => React.createElement("div", { className }, child), React.createElement(C, ${JSON.stringify(props)}));
  flushSync(() => root.render(React.createElement(Boundary, null, tree)));
} catch (e) { fail(e); }
setTimeout(() => {
  if (globalThis.__rigora.done) return;
  globalThis.__rigora.done = true;
  post(fit() ? { type: "ready" } : { type: "error", message: "rendered nothing" });
}, 100);
`;

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; sandbox allow-scripts";
const page = (js: string, css: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden;background:transparent}#rigora-root{position:absolute;left:0;top:0;width:max-content;max-width:960px;transform-origin:0 0}</style><style>${css.replace(/<\/style/gi, "<\\/style")}</style></head><body><div id="rigora-root"></div><script type="module">${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;

// One local server per sidecar; pages are only reachable with the random token in their path and the exact Host.
const token = randomBytes(16).toString("hex");
const pages = new Map<string, string>(); // path → page
const pageOf = new Map<string, string>(); // root|file#Name → its current path
let port: Promise<number> | undefined;
let host = "";
function serve(): Promise<number> {
  return (port ??= new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const html = req.method === "GET" && req.headers.host === host ? pages.get(req.url ?? "") : undefined;
      if (html === undefined) return void res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": CSP, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(html);
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.unref();
      const p = (server.address() as AddressInfo).port;
      host = `127.0.0.1:${p}`;
      resolve(p);
    });
  }));
}

// A project switch drops every page and build of the previous project.
export function clearPreviews() {
  pages.clear();
  pageOf.clear();
  cache.clear();
  started.clear();
}

// At most `n` at a time: a screen full of cards must not start forty esbuild builds at once.
function lane(n: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}
const building = lane(2);
const compiling = lane(1);
const BUILD_TIMEOUT = 30_000;

// The page CSS: what the pages that use the component and their layouts import (all layouts when no page does).
export async function globalCss(root: string, c: ComponentInfo, structure: Structure): Promise<string[]> {
  const pages = structure.routes.filter((r) => r.kind === "page");
  const using = pages.filter((r) => c.usedIn.includes(r.path));
  const files = using.length ? using.flatMap((r) => [...r.layouts, r.file]) : pages.flatMap((r) => r.layouts);
  const specs = await Promise.all(
    [...new Set(files)].map(async (layout) => {
      const text = await readFile(join(root, layout), "utf8").catch(() => "");
      return [...text.matchAll(/^\s*import\s+["']([^"']+\.css)["']/gm)].map(([, spec]) => (spec.startsWith(".") ? "./" + posix.join(posix.dirname(layout), spec) : spec));
    }),
  );
  return [...new Set(specs.flat())];
}

// Tailwind v4 through its own compiler, with the class names found in the component's source files as candidates.
// shortcut: @plugin and @config are left out (loading them would run project code here); the rest still compiles.
export async function withTailwind(css: string, root: string, sources: string[]): Promise<string> {
  if (!/@tailwind\s+utilities|@theme\b|@apply\b/.test(css)) return css;
  const input = css.replace(/@(plugin|config)\s[^;{]*(;|\{[^}]*\})/g, "");
  const texts = await Promise.all(sources.map((f) => readFile(join(root, f), "utf8").catch(() => "")));
  const candidates = [...new Set(texts.join("\n").split(/[\s"'`{}();,]+/))].filter((t) => t && t.length < 120);
  const refuse = async () => {
    throw new Error("not loaded in a preview");
  };
  try {
    const { compile } = await import("tailwindcss");
    return await compiling(async () => (await compile(input, { base: root, loadStylesheet: refuse, loadModule: refuse })).build(candidates));
  } catch {
    return css;
  }
}

// Successful builds are kept per component with the mtimes of the project files they read; a changed file rebuilds.
// Failures are not kept, so a fixed import or an installed package works on the next try.
// shortcut: in memory only, and files in node_modules are not checked; a restart rebuilds after a dependency update.
const cache = new Map<string, { inputs: [string, number][]; result: PreviewBuild }>();
const mtime = (path: string) => stat(path).then((s) => s.mtimeMs, () => -1);
let builds = 0;
// Renders started in this run. A "pending" status from an earlier run means that render never finished.
const started = new Set<string>();

// The classes of the page around the component, outermost first: the root classNames of the first page that
// uses it and of that page's layouts, so CSS like `.pg-features .card` applies.
export function pageClasses(c: ComponentInfo, structure: Structure, list: ComponentInfo[]): string[] {
  const route = structure.routes.find((r) => r.kind === "page" && r.path === c.usedIn[0]);
  if (!route) return [];
  return [...route.layouts, route.file].flatMap((f) => list.find((x) => x.file === f && x.exported && x.rootClass)?.rootClass ?? []);
}

export async function buildPreview(
  root: string,
  c: ComponentInfo,
  structure: Structure,
  list: ComponentInfo[] = [],
  options: { nodePaths?: string[]; roots?: string[]; force?: boolean } = {},
): Promise<PreviewBuild> {
  const key = `${c.file}#${c.name}`;
  const fixed: Failure | undefined = c.screen ? { ok: false, code: "screen" } : c.async ? { ok: false, code: "async" } : !c.exported ? { ok: false, code: "private" } : undefined;
  if (fixed) return record(root, key, fixed);
  const id = `${root}|${key}`;
  const last = readPreviews(root)[key];
  if (!options.force && !started.has(id) && last && !last.ok && last.code === "pending") return { ok: false, code: "pending" };

  const css = await globalCss(root, c, structure);
  const wrap = pageClasses(c, structure, list);
  const version = `${JSON.stringify(c.example.props)}|${css.join(",")}|${wrap.join(",")}`;
  const hit = cache.get(id);
  const fresh = hit && hit.inputs[0]?.[0] === version && (await Promise.all(hit.inputs.slice(1).map(async ([f, t]) => (await mtime(join(root, f))) === t))).every(Boolean);
  if (hit && fresh) return rendering(root, id, key, hit.result);

  const esbuild = await loadEsbuild();
  let result: PreviewBuild;
  try {
    const opts: BuildOptions & { metafile: true; write: false } = {
      stdin: { contents: css.map((s) => `import ${JSON.stringify(s)};`).join("\n") + bootstrap(c.file, c.name, c.example.props, wrap), resolveDir: root, sourcefile: "rigora-preview.js", loader: "js" },
      absWorkingDir: root,
      outfile: join(cacheDir(), "preview", "preview.js"), // nothing is written: write is false
      write: false,
      bundle: true,
      format: "esm",
      platform: "browser",
      jsx: "automatic",
      conditions: ["style", "module"], // `@import "tailwindcss"` resolves through the package's "style" export
      define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
      banner: { js: early },
      loader: Object.fromEntries([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".otf"].map((e) => [e, "dataurl" as const])),
      metafile: true,
      logLevel: "silent",
      nodePaths: options.nodePaths,
      plugins: [shims(root, options.roots)],
    };
    const out = await building(async () => {
      const ctx = await esbuild.context(opts);
      const timer = setTimeout(() => void ctx.cancel(), BUILD_TIMEOUT);
      try {
        const r = await ctx.rebuild();
        if (!r.outputFiles?.length) throw new Error("build took too long");
        return r;
      } finally {
        clearTimeout(timer);
        await ctx.dispose();
      }
    });
    const inputs = Object.keys(out.metafile.inputs).filter((f) => !f.includes("node_modules") && !f.startsWith("<") && !/^[\w-]+:/.test(f));
    const js = out.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "";
    const styles = await withTailwind(out.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "", root, inputs);
    const path = `/${token}/${createHash("sha256").update(id).digest("hex").slice(0, 16)}-${++builds}`;
    const previous = pageOf.get(id);
    if (previous) pages.delete(previous);
    pages.set(path, page(js, styles));
    pageOf.set(id, path);
    result = { ok: true, url: `http://127.0.0.1:${await serve()}${path}` };
    cache.set(id, { inputs: [[version, 0], ...(await Promise.all(inputs.map(async (f): Promise<[string, number]> => [f, await mtime(join(root, f))])))], result });
  } catch (error) {
    const first = (error as { errors?: { text: string; location?: { file: string } | null }[] }).errors?.[0];
    const detail = first ? `${first.text}${first.location ? ` (${first.location.file})` : ""}` : (error as Error).message;
    return record(root, key, { ok: false, code: "build", detail });
  }
  return rendering(root, id, key, result);
}

// A render starts: "pending" until the frame reports back, so a render that froze the app is not repeated by itself.
function rendering(root: string, id: string, key: string, result: PreviewBuild): PreviewBuild {
  started.add(id);
  record(root, key, { ok: false, code: "pending" });
  return result;
}

// The last outcome per component, for `rigora_list_components`. Writes go one after another.
let writing = Promise.resolve();
// `null` forgets the component (a render that was stopped before it reported).
export function record<T extends PreviewStatus | null>(root: string, key: string, status: T): T {
  const detail = !status || status.ok ? "" : clean(status.detail);
  const saved: PreviewStatus | undefined = !status ? undefined : status.ok ? { ok: true } : { ok: false, code: status.code, ...(detail ? { detail } : {}) };
  writing = writing.then(async () => {
    const { [key]: before, ...rest } = readPreviews(root);
    if (JSON.stringify(before) !== JSON.stringify(saved)) await writeJson(previewsFile(root), saved ? { ...rest, [key]: saved } : rest);
  }).catch(() => {});
  if (!status) return status;
  return (status.ok ? status : { ...status, ...(detail ? { detail } : {}) }) as T;
}

// Error text from a component or a build: one line, no control characters, at most 200 characters.
export const clean = (text: unknown) => (typeof text === "string" ? text : "").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, 200);
