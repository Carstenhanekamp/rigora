import { writeJson } from "@rigora/core";
import { cacheDir, previewsFile, readPreviews } from "@rigora/index";
import type { ComponentInfo, PreviewStatus, Structure } from "@rigora/protocol";
import type { Plugin } from "esbuild";
import { createHash, randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { builtinModules } from "node:module";
import { dirname, join, posix } from "node:path";
import { shimFor } from "./shims.ts";

// Plan 0018 / decision 0019: each component is bundled here with esbuild (the component's code never runs in this
// process) and served from 127.0.0.1 to a sandboxed iframe whose CSP blocks every network request.

export type PreviewBuild = { ok: true; url: string } | Exclude<PreviewStatus, { ok: true }>;
type Failure = Exclude<PreviewStatus, { ok: true }>;

async function loadEsbuild() {
  // The packaged sidecar is one file; esbuild's binary ships next to it (scripts/build-sidecar.mjs). Set before esbuild loads.
  if (!process.env.ESBUILD_BINARY_PATH && (await import("node:sea").then((sea) => sea.isSea()).catch(() => false)))
    process.env.ESBUILD_BINARY_PATH = join(dirname(process.execPath), process.platform === "win32" ? "esbuild.exe" : "esbuild");
  return import("esbuild");
}

export function shims(root: string): Plugin {
  return {
    name: "rigora-shims",
    setup(build) {
      // One stand-in per importing file, because it exports exactly the names that file imports.
      build.onResolve({ filter: /^[^./]/ }, (args) =>
        shimFor(args.path, "", builtinModules) === undefined ? undefined : { path: `${args.path}|${args.importer}`, namespace: "rigora-shim" },
      );
      build.onLoad({ filter: /.*/, namespace: "rigora-shim" }, async (args) => {
        const [id, importer] = [args.path.slice(0, args.path.indexOf("|")), args.path.slice(args.path.indexOf("|") + 1)];
        return { contents: shimFor(id, await readFile(importer, "utf8").catch(() => ""), builtinModules), loader: "js", resolveDir: root };
      });
      // url(/x.png) points at the site's public folder, which the preview cannot reach.
      build.onResolve({ filter: /^\// }, (args) => (args.kind === "url-token" || args.kind === "import-rule" ? { path: args.path, external: true } : undefined));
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
const bootstrap = (file: string, name: string, props: object) => `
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
  flushSync(() => root.render(React.createElement(Boundary, null, React.createElement(C, ${JSON.stringify(props)}))));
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

// One local server per sidecar; pages are only reachable with the random token in their path.
const token = randomBytes(16).toString("hex");
const pages = new Map<string, string>();
let port: Promise<number> | undefined;
function serve(): Promise<number> {
  return (port ??= new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const html = req.method === "GET" ? pages.get(req.url ?? "") : undefined;
      if (html === undefined) return void res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": CSP, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(html);
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.unref();
      resolve((server.address() as AddressInfo).port);
    });
  }));
}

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
// shortcut: @plugin and @config are not loaded (that would run project code here); such CSS stays as it is.
async function withTailwind(css: string, root: string, sources: string[]): Promise<string> {
  if (!/@tailwind\s+utilities|@theme\b|@apply\b/.test(css)) return css;
  const texts = await Promise.all(sources.map((f) => readFile(join(root, f), "utf8").catch(() => "")));
  const candidates = [...new Set(texts.join("\n").split(/[\s"'`{}();,]+/))].filter((t) => t && t.length < 120);
  const refuse = async () => {
    throw new Error("not loaded in a preview");
  };
  try {
    const { compile } = await import("tailwindcss");
    return (await compile(css, { base: root, loadStylesheet: refuse, loadModule: refuse })).build(candidates);
  } catch {
    return css;
  }
}

// Builds are kept per component with the mtimes of the project files they read; a changed file rebuilds.
// shortcut: in memory only, and files in node_modules are not checked; a restart rebuilds after a dependency update.
const cache = new Map<string, { inputs: [string, number][]; result: PreviewBuild }>();
const mtime = (path: string) => stat(path).then((s) => s.mtimeMs, () => -1);
let builds = 0;

export async function buildPreview(root: string, c: ComponentInfo, structure: Structure, options: { nodePaths?: string[] } = {}): Promise<PreviewBuild> {
  const key = `${c.file}#${c.name}`;
  const fixed: Failure | undefined = c.screen ? { ok: false, code: "screen" } : c.async ? { ok: false, code: "async" } : !c.exported ? { ok: false, code: "private" } : undefined;
  if (fixed) return record(root, key, fixed);

  const css = await globalCss(root, c, structure);
  const id = `${key}|${JSON.stringify(c.example.props)}|${css.join(",")}`;
  const hit = cache.get(id);
  if (hit && (await Promise.all(hit.inputs.map(async ([f, t]) => (await mtime(join(root, f))) === t))).every(Boolean)) return hit.result;

  const esbuild = await loadEsbuild();
  let result: PreviewBuild;
  let inputs: string[] = [c.file];
  try {
    const out = await esbuild.build({
      stdin: { contents: css.map((s) => `import ${JSON.stringify(s)};`).join("\n") + bootstrap(c.file, c.name, c.example.props), resolveDir: root, sourcefile: "rigora-preview.js", loader: "js" },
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
      plugins: [shims(root)],
    });
    inputs = Object.keys(out.metafile.inputs).filter((f) => !f.includes("node_modules") && !f.startsWith("<") && !/^[\w-]+:/.test(f));
    const js = out.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "";
    const styles = await withTailwind(out.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "", root, inputs);
    const path = `/${token}/${createHash("sha256").update(id).digest("hex").slice(0, 16)}-${++builds}`;
    pages.set(path, page(js, styles));
    result = { ok: true, url: `http://127.0.0.1:${await serve()}${path}` };
  } catch (error) {
    const first = (error as { errors?: { text: string; location?: { file: string } | null }[] }).errors?.[0];
    const detail = first ? `${first.text}${first.location ? ` (${first.location.file})` : ""}` : (error as Error).message;
    result = { ok: false, code: "build", detail: detail.slice(0, 200) };
  }
  cache.set(id, { inputs: await Promise.all(inputs.map(async (f): Promise<[string, number]> => [f, await mtime(join(root, f))])), result });
  return result.ok ? result : record(root, key, result);
}

// The last outcome per component, for `rigora_list_components`. Writes go one after another.
let writing = Promise.resolve();
export function record<T extends PreviewStatus>(root: string, key: string, status: T): T {
  const saved: PreviewStatus = status.ok ? { ok: true } : { ok: false, code: status.code, ...(status.detail ? { detail: status.detail.slice(0, 200) } : {}) };
  writing = writing.then(async () => {
    const all = readPreviews(root);
    if (JSON.stringify(all[key]) !== JSON.stringify(saved)) await writeJson(previewsFile(root), { ...all, [key]: saved });
  }).catch(() => {});
  return status;
}
