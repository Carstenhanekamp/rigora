import type { DataPath, IndexedFile, PathEdge, PathGap, MapSection, PathHop, Route, StructureMap } from "@rigora/protocol";
import { posix } from "node:path";
import { routeOf } from "./parse.ts";
import { aliasesOf, apiFor, payloadRest, resolveImport, type ApiMatch } from "./resolve.ts";

// Plan 0067: how data reaches a page, as a graph of hops. A node is a file or function in one context (server or
// client side, component depth); its hops are worked out once and cached, because pages share layouts, components
// and helpers, and this runs after every save.
//
// Nodes the Structure graph draws use the keys of apps/desktop/src/Structure.tsx: `page:<path>` (the route's
// `${kind}:${path}`), `c:<file>#<Name>` for a direct component, `api:<path>` for an API route and `col:<slug>` for
// a collection. Layouts, helpers, server actions and deeper components are hidden: edges are folded over them.

const MAX_DEPTH = 4; // component levels followed below a page
const MAX_HOPS = 8;
const MAX_PATHS = 6;

type Desc =
  | { kind: "file"; file: string; depth: number; client: boolean; page?: boolean; names?: string[] } // names: the exports imported, else all
  | { kind: "helper"; file: string; name: string; client: boolean }
  | { kind: "action"; file: string; name: string }
  | { kind: "api"; route: Route; method: string } // method "*": every handler of the route
  | { kind: "rest"; route: Route; slug: string } // Payload's REST API for one collection
  | { kind: "collection"; slug: string };

type Step = { hop: PathHop; next: string };
type Gap = PathGap & { target?: string }; // deep-component: the component file, to drop gaps of import cycles
type Out = { steps: Step[]; gaps: Gap[] };
type Data = { requests: { url: string; method: string; line: number }[]; refs: string[]; gaps: number[]; imports: [string, string[]][]; scope?: string };

const unique = <T,>(items: T[]) => [...new Set(items)];

// The map's section of a page (plan 0067, part B): its first static URL segment. Route groups are already left out of
// the path; `@slot` folders and dynamic segments (`[locale]`) are skipped to the next static one, and an intercepting
// folder (`(.)photos`) counts as the segment it intercepts. The home page, and a page without a static segment, is
// the section `/`.
export function sectionOf(path: string): string {
  const first = path
    .split("/")
    .map((s) => s.replace(/^(\(\.{1,3}\))+/, ""))
    .find((s) => s && !s.startsWith("[") && !s.startsWith("@") && !s.startsWith("("));
  return first ? `/${first}` : "/";
}

// A route in the `(payload)` route group: Payload's admin and its REST API.
const inPayloadGroup = (r: Route) => r.file.split("/").includes("(payload)");

export type DataGraph = ReturnType<typeof dataGraph>;

export function dataGraph(list: IndexedFile[], tsconfigText?: string) {
  const files = new Map(list.map((f) => [f.path, f]));
  const aliases = aliasesOf(tsconfigText);
  const memo = <T,>(fn: (key: string) => T) => {
    const cache = new Map<string, T>();
    return (key: string) => {
      if (!cache.has(key)) cache.set(key, fn(key));
      return cache.get(key)!;
    };
  };
  const routes = list.flatMap((f) => routeOf(f) ?? []).sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));
  const handlers = routes.filter((r) => r.kind === "api");
  const layoutFiles = routes.filter((r) => r.kind === "layout").map((r) => r.file);
  const match = memo((url): ApiMatch => (url.startsWith("/") ? apiFor(url, handlers) : undefined));
  const resolve = (from: string, spec: string) => resolveImport(from, spec, files, aliases);

  type Target = { file: string; name: string };
  // The file that defines an exported name, through barrels (`export { x } from`, `export * from`).
  function owner(file: string, name: string, depth: number): Target | undefined {
    const f = files.get(file)!;
    const re = f.reexports ?? [];
    if (depth > 5) return undefined;
    const named = re.find((r) => r.as === name && r.name !== "*");
    if (named) {
      const t = resolve(file, named.from);
      return t ? (owner(t, named.name, depth + 1) ?? { file: t, name: named.name }) : undefined;
    }
    if (f.exports.includes(name)) return { file, name };
    const ns = re.find((r) => r.as === name); // export * as name from
    if (ns) {
      const t = resolve(file, ns.from);
      return t ? { file: t, name: "*" } : undefined;
    }
    for (const r of re.filter((r) => r.as === "*")) {
      const t = resolve(file, r.from);
      const hit = t && owner(t, name, depth + 1);
      if (hit) return hit;
    }
    return undefined;
  }
  // Everything a file offers: itself and what it re-exports (each file once, so re-export cycles end).
  const everything = memo((file: string): Target[] => {
    const seen = new Set([file]);
    const out: Target[] = [];
    const walk = (f: string) => {
      out.push({ file: f, name: "*" });
      for (const r of files.get(f)!.reexports ?? []) {
        const t = resolve(f, r.from);
        if (!t) continue;
        const one = r.name !== "*" ? owner(t, r.name, 1) : undefined;
        if (one) out.push(one);
        else if (!seen.has(t)) seen.add(t), walk(t);
      }
    };
    walk(file);
    return out;
  });
  // The files (and names in them) an import reaches. A name the index cannot place is the whole file.
  const provided = memo((key: string): Target[] => {
    const [from, spec, ...names] = key.split("\0");
    const t = resolve(from, spec);
    if (!t) return [];
    return names.flatMap((name) => (name === "*" ? everything(t) : [owner(t, name, 0) ?? { file: t, name }]));
  });
  const provide = (from: string, spec: string, names: string[]) => provided([from, spec, ...names].join("\0"));

  const importsOf = (f: IndexedFile): [string, string[]][] => unique(f.imports).map((spec) => [spec, f.named[spec] ?? ["*"]]);
  // A file's own imports: what it re-exports is reached through `provide` already.
  const ownImports = (f: IndexedFile) => importsOf(f).filter(([spec]) => !f.reexports?.some((r) => r.from === spec));
  // A config file (a collection, or Payload's buildConfig) holds no data calls of its own: never a helper.
  const isConfig = (f: IndexedFile) => f.collections.length > 0 || !!f.named.payload?.includes("buildConfig");
  // The line of a fetch or collection reference: inside the export when known, else the first in the file.
  const lineOf = (f: IndexedFile, key: string, scope?: string) => (scope && f.where?.[`${scope} ${key}`]) || f.where?.[key] || 1;
  const requestAt = (f: IndexedFile, key: string, scope: string) => {
    const at = key.indexOf(" ");
    return { method: key.slice(0, at), url: key.slice(at + 1), line: lineOf(f, `fetch:${key}`, scope) };
  };
  const wholeData = (f: IndexedFile): Data => ({ requests: f.requests ?? [], refs: f.collectionRefs, gaps: (f.gaps ?? []).map((g) => g.line), imports: ownImports(f) });
  // From a helper, only the imported function counts when we know it; otherwise all of its data.
  const exportData = (f: IndexedFile, name: string): Data => {
    if (name === "*" || !f.exports.includes(name)) return wholeData(f);
    const e = f.byExport[name];
    return { requests: (e?.requests ?? []).map((k) => requestAt(f, k, name)), refs: e?.collectionRefs ?? [], gaps: e?.gaps ?? [], imports: Object.entries(e?.imports ?? {}), scope: name };
  };

  // Files whose import subtree reaches data, found once by walking imports backwards from files with data.
  // The edges are the files that define the names imported, so importing Icon from a barrel that also re-exports a
  // fetching Newsletter does not count as data. Unreadable fetches count: their gaps show under Not traced.
  const withData = (() => {
    const back = new Map<string, string[]>();
    for (const f of list)
      for (const [spec, names] of importsOf(f))
        for (const t of unique(provide(f.path, spec, names).map((x) => x.file))) back.get(t)?.push(f.path) ?? back.set(t, [f.path]);
    const seen = new Set(list.filter((f) => f.collectionRefs.length || f.requests?.length || f.gaps?.length).map((f) => f.path));
    const queue = [...seen];
    for (const path of queue) for (const from of back.get(path) ?? []) if (!seen.has(from)) seen.add(from), queue.push(from);
    return seen;
  })();

  // A helper's own helper with data calls below it: not followed (one helper level, as before), but reported.
  // Functions (file#name, or file#* for a whole file) with data calls in them or below them. Worked out once, like
  // withData: a walk backwards from the functions with data, so the answer never depends on which page asks first.
  const fnKey = (f: IndexedFile, name: string) => `${f.path}#${name === "*" || !f.exports.includes(name) ? "*" : name}`;
  let withDataBelow: Set<string> | undefined;
  function dataBelow(file: string, name: string): boolean {
    if (!withDataBelow) {
      const back = new Map<string, string[]>();
      const seeds: string[] = [];
      for (const f of list) {
        if (isConfig(f) || f.components.length) continue;
        for (const name of ["*", ...f.exports]) {
          const key = fnKey(f, name);
          const d = exportData(f, name);
          if (d.refs.length || d.requests.length) seeds.push(key);
          for (const [spec, names] of d.imports)
            for (const t of provide(f.path, spec, names)) {
              const tf = files.get(t.file)!;
              if (!isConfig(tf) && !tf.components.length) back.get(fnKey(tf, t.name))?.push(key) ?? back.set(fnKey(tf, t.name), [key]);
            }
        }
      }
      withDataBelow = new Set(seeds);
      const queue = [...seeds];
      for (const key of queue) for (const from of back.get(key) ?? []) if (!withDataBelow.has(from)) withDataBelow.add(from), queue.push(from);
    }
    const f = files.get(file)!;
    return !isConfig(f) && !f.components.length && withDataBelow.has(fnKey(f, name));
  }

  const descs = new Map<string, Desc>();
  const node = (d: Desc): string => {
    const id =
      d.kind === "file" ? `F ${d.depth} ${d.client ? "c" : "s"}${d.page ? " p" : ""} ${d.file}${d.names ? `#${d.names.join(",")}` : ""}`
      : d.kind === "helper" ? `H ${d.client ? "c" : "s"} ${d.file}#${d.name}`
      : d.kind === "action" ? `A ${d.file}#${d.name}`
      : d.kind === "api" ? `R ${d.method} ${d.route.path}`
      : d.kind === "rest" ? `P ${d.slug} ${d.route.path}`
      : `C ${d.slug}`;
    if (!descs.has(id)) descs.set(id, d);
    return id;
  };
  // What a node stands for, so a path never passes it twice: a file, or for a helper or action its function (a
  // helper file may fetch an API route whose handler calls another function of the same file).
  const fileOf = (id: string) => {
    const d = descs.get(id)!;
    if (d.kind === "helper" || d.kind === "action") return `${d.file}#${d.name}`;
    return d.kind === "collection" ? `col:${d.slug}` : d.kind === "api" || d.kind === "rest" ? d.route.file : d.file;
  };
  const sideOf = (client: boolean) => (client ? "client" : "server") as PathHop["side"];

  // Fetches, collection references and helpers of one piece of code. `follow`: its helpers are followed (pages,
  // components, API route handlers, server actions); a helper's own helpers become deep-helper gaps.
  function dataSteps(file: string, data: Data, client: boolean, follow: boolean, out: Out): void {
    const f = files.get(file)!;
    const side = sideOf(client);
    const line = (key: string) => lineOf(f, key, data.scope);
    for (const r of data.requests) {
      const m = match(r.url);
      const hop = (name: string): PathHop => ({ kind: "fetch", to: m && "route" in m ? m.route.path : r.url, name, file, line: r.line, side: "server", method: r.method, ...(client ? { crosses: true as const } : {}) });
      if (m && "tied" in m) out.gaps.push({ kind: "fetch-url", file, line: r.line, detail: m.tied.length > 1 ? `${r.url} matches ${m.tied.join(", ")}` : r.url });
      else if (m?.slug) out.steps.push({ hop: hop(`Payload REST: ${m.slug}`), next: node({ kind: "rest", route: m.route, slug: m.slug }) });
      else if (m) out.steps.push({ hop: hop(m.route.path), next: node({ kind: "api", route: m.route, method: r.method }) });
      else if (!/^\/api(\/|$)/.test(r.url)) out.gaps.push({ kind: "fetch-url", file, line: r.line, detail: r.url });
    }
    for (const l of data.gaps) out.gaps.push({ kind: "fetch-url", file, line: l, detail: f.gaps?.find((g) => g.line === l)?.detail ?? "fetch" });
    // A client file that calls Payload itself runs it in the browser (through a helper, the helper hop says so).
    for (const slug of data.refs)
      out.steps.push({
        hop: { kind: "collection", to: slug, name: slug, file, line: line(`collection:${slug}`), side, ...(client && follow ? { inBrowser: true as const } : {}) },
        next: node({ kind: "collection", slug }),
      });
    for (const [spec, names] of data.imports)
      for (const t of provide(file, spec, names)) {
        const tf = files.get(t.file)!;
        if (tf.components.length || isConfig(tf)) continue;
        const at = line(`import:${spec}`);
        if (client && (tf.server || tf.actions?.includes(t.name))) {
          const name = t.name === "*" ? posix.basename(t.file) : t.name;
          out.steps.push({ hop: { kind: "action", to: t.file, name, file, line: at, side: "server", crosses: true }, next: node({ kind: "action", file: t.file, name: t.name }) });
        } else if (!follow) {
          if (t.file !== file && dataBelow(t.file, t.name)) out.gaps.push({ kind: "deep-helper", file, line: at, detail: `${t.name === "*" ? "" : `${t.name} in `}${t.file}` });
        } else {
          const id = node({ kind: "helper", file: t.file, name: t.name, client });
          const inner = expand(id);
          if (!inner.steps.length) out.gaps.push(...inner.gaps);
          else {
            const browser = client && inner.steps.some((s) => s.hop.kind === "collection");
            const name = t.name === "*" ? posix.basename(t.file) : t.name;
            out.steps.push({ hop: { kind: "helper", to: t.file, name, file, line: at, side, ...(browser ? { inBrowser: true as const } : {}) }, next: id });
          }
        }
      }
  }

  const componentName = (f: IndexedFile, names: string[]) => names.find((n) => f.components.some((c) => c.name === n)) ?? f.components.find((c) => c.exported)?.name ?? f.components[0].name;
  const layoutsOf = (page: string) => {
    const dir = posix.dirname(page);
    return layoutFiles.filter((l) => dir === posix.dirname(l) || dir.startsWith(posix.dirname(l) + "/")).sort((a, b) => a.length - b.length);
  };

  // The components an export name stands for: itself, or the default-exported component for "default".
  const componentsOf = (f: IndexedFile, names?: string[]) => {
    if (!names) return f.components;
    return f.components.filter((c) => names.includes(c.name) || (names.includes("default") && c.exported && !f.exports.includes(c.name)));
  };
  // The exports of a component file that an import takes, when every one is a component; else undefined (all of it).
  const componentNames = (f: IndexedFile, names: string[]) => {
    const known = names.every((n) => n !== "*" && componentsOf(f, [n]).length > 0);
    return known ? unique(names) : undefined;
  };
  // What module-level code of a component file does: data no export's own code reaches, so it counts for every
  // component the file gives.
  const moduleData = memo((file: string): Data => {
    const f = files.get(file)!;
    const entries = Object.values(f.byExport);
    const used = (spec: string, name: string) => entries.some((e) => e.imports?.[spec]?.includes(name));
    return {
      requests: (f.requests ?? []).filter((r) => !entries.some((e) => e.requests?.includes(`${r.method} ${r.url}`))),
      refs: f.collectionRefs.filter((slug) => !entries.some((e) => e.collectionRefs.includes(slug))),
      gaps: (f.gaps ?? []).map((g) => g.line).filter((l) => !entries.some((e) => e.gaps?.includes(l))),
      imports: ownImports(f).flatMap(([spec, names]): [string, string[]][] => {
        const rest = names.filter((n) => !used(spec, n));
        return rest.length ? [[spec, rest]] : [];
      }),
    };
  });
  // The code of a file node: the whole file, or the imported components' own code plus the module-level code.
  const partsOf = (d: Extract<Desc, { kind: "file" }>): Data[] => {
    const f = files.get(d.file)!;
    return d.names ? [...d.names.map((n) => exportData(f, n)), moduleData(d.file)] : [wholeData(f)];
  };
  // Component files an import list reaches, with the component export each import takes.
  const componentTargets = (from: string, imports: [string, string[]][]) => {
    const out = new Map<string, { names: string[]; spec: string }>();
    for (const [spec, names] of imports)
      for (const t of provide(from, spec, names)) {
        if (!files.get(t.file)!.components.length) continue;
        const got = out.get(t.file);
        if (got) got.names.push(t.name);
        else out.set(t.file, { names: [t.name], spec });
      }
    // One node per imported component, so a line from one component never lights its neighbour in the same file.
    return [...out].flatMap(([file, { names, spec }]) => {
      const known = componentNames(files.get(file)!, names);
      return (known ? known.map((n) => [n]) : [undefined]).map((one) => ({ file, spec, names: one }));
    });
  };

  function expandFile(d: Extract<Desc, { kind: "file" }>, out: Out): void {
    const f = files.get(d.file)!;
    const client = d.client || f.client;
    const parts = partsOf(d);
    // The file's own data first, then its layouts, then its components: the most direct explanation comes first in
    // paths of equal length and in the route's collections (findability reads the first as a page's CMS collection).
    for (const part of parts) dataSteps(d.file, part, client, true, out);
    if (d.page)
      for (const layout of layoutsOf(d.file)) {
        const lf = files.get(layout)!;
        out.steps.push({
          hop: { kind: "layout", to: layout, name: lf.components.find((c) => c.exported)?.name ?? posix.basename(layout), file: layout, line: 1, side: sideOf(lf.client) },
          next: node({ kind: "file", file: layout, depth: 0, client: lf.client }),
        });
      }
    for (const { file, spec, names } of componentTargets(d.file, parts.flatMap((p) => p.imports))) {
      const at = f.where?.[`import:${spec}`] ?? 1;
      const tf = files.get(file)!;
      const depth = d.depth + 1;
      if (depth > MAX_DEPTH) {
        if (withData.has(file)) out.gaps.push({ kind: "deep-component", file: d.file, line: at, detail: `${componentName(tf, [])} (${file})`, target: file });
        continue;
      }
      if (depth > 1 && !withData.has(file)) continue; // deeper levels only along branches that end in data
      const name = componentsOf(tf, names)[0]?.name ?? componentName(tf, []);
      out.steps.push({ hop: { kind: "import", to: file, name, file: d.file, line: at, side: sideOf(client || tf.client) }, next: node({ kind: "file", file, depth, client: client || tf.client, names }) });
    }
  }

  const expand = memo((id: string): Out => {
    const d = descs.get(id)!;
    const out: Out = { steps: [], gaps: [] };
    if (d.kind === "file") expandFile(d, out);
    else if (d.kind === "helper") dataSteps(d.file, exportData(files.get(d.file)!, d.name), d.client, false, out);
    else if (d.kind === "action") dataSteps(d.file, exportData(files.get(d.file)!, d.name), false, true, out);
    else if (d.kind === "api") {
      // The handler for the fetch's method; when the route has none, its whole file counts.
      const f = files.get(d.route.file)!;
      const data = d.method !== "*" && f.exports.includes(d.method) ? exportData(f, d.method) : wholeData(f);
      dataSteps(d.route.file, data, false, true, out);
    } else if (d.kind === "rest")
      out.steps.push({ hop: { kind: "collection", to: d.slug, name: d.slug, file: d.route.file, line: 1, side: "server" }, next: node({ kind: "collection", slug: d.slug }) });
    // One step per hop: a file importing the same target twice is one hop.
    const seen = new Set<string>();
    out.steps = out.steps.filter((s) => !seen.has(s.next) && !!seen.add(s.next));
    return out;
  });

  const startOf = (route: Route) =>
    route.kind === "api" ? node({ kind: "api", route, method: "*" }) : node({ kind: "file", file: route.file, depth: 0, client: false, page: route.kind === "page" });

  // Every node a route reaches within MAX_HOPS, as pathsBetween searches, so the graph's third column, Where used and
  // the paths agree. Ordered as the screens list them: what the route reaches without an API route before what it
  // reaches through one; within each, through its own data first, then its layouts, then its components.
  const reachable = memo((start: string) => {
    const dist = new Map([[start, 0]]);
    const bfs = [start];
    for (const id of bfs)
      if (dist.get(id)! < MAX_HOPS) for (const s of expand(id).steps) if (!dist.has(s.next)) dist.set(s.next, dist.get(id)! + 1), bfs.push(s.next);
    const group = (k: PathHop["kind"]) => (k === "import" ? 2 : k === "layout" ? 1 : 0);
    const buckets: string[][] = Array.from({ length: 6 }, () => []);
    const rank = new Map([[start, 0]]);
    buckets[0].push(start);
    const order: string[] = [];
    const done = new Set<string>();
    for (const bucket of buckets)
      for (const id of bucket) {
        if (done.has(id)) continue;
        done.add(id), order.push(id);
        for (const s of expand(id).steps) {
          if (!dist.has(s.next)) continue;
          const at = rank.get(id)!;
          const r = (id === start ? group(s.hop.kind) : at % 3) + (at >= 3 || s.hop.kind === "fetch" ? 3 : 0);
          if (r < (rank.get(s.next) ?? 6)) rank.set(s.next, r), buckets[r].push(s.next);
        }
      }
    return order;
  });

  const findRoute = (path: string) => routes.find((r) => r.path === path && r.kind === "page") ?? routes.find((r) => r.path === path && r.kind === "api");

  // The components a page or layout imports directly (decision 0008), through barrels.
  // As `file#Name` keys, only the components imported (all of a file's when the import takes something else too).
  function directComponents(route: Route): string[] {
    const sources = [route.file, ...(route.kind === "page" ? layoutsOf(route.file) : [])];
    const keys = sources.flatMap((s) => componentTargets(s, wholeData(files.get(s)!).imports).flatMap((t) => componentsOf(files.get(t.file)!, t.names).map((c) => `${c.file}#${c.name}`)));
    return unique(keys);
  }

  // Every API route and collection the route's hop graph reaches.
  function reaches(route: Route): { apis: string[]; collections: string[] } {
    const nodes = reachable(startOf(route)).slice(route.kind === "api" ? 1 : 0).map((id) => descs.get(id)!);
    return {
      apis: unique(nodes.flatMap((d) => (d.kind === "api" || d.kind === "rest" ? [d.route.path] : []))),
      collections: unique(nodes.flatMap((d) => (d.kind === "collection" ? [d.slug] : []))),
    };
  }

  // What a component file fetches and reads itself and through its helpers (not through API routes or other components).
  function ownData(file: string, component: string): { apis: string[]; collections: string[] } {
    const apis: string[] = [];
    const collections: string[] = [];
    const walk = (id: string, depth: number) => {
      for (const s of expand(id).steps) {
        if (s.hop.kind === "fetch") apis.push(s.hop.to);
        else if (s.hop.kind === "collection") collections.push(s.hop.to);
        else if ((s.hop.kind === "helper" || s.hop.kind === "action") && depth === 0) walk(s.next, 1);
      }
    };
    // Its own code by its export name; a component that is not exported is read as its whole file.
    const f = files.get(file)!;
    const c = f.components.find((x) => x.name === component);
    const name = f.exports.includes(component) ? component : c?.exported ? "default" : undefined;
    walk(node({ kind: "file", file, depth: MAX_DEPTH, client: false, names: name ? [name] : undefined }), 0); // at the depth limit: no component hops
    return { apis: unique(apis), collections: unique(collections) };
  }

  const isTarget = (target: string) => (id: string) => {
    const d = descs.get(id)!;
    return target.startsWith("/") ? (d.kind === "api" || d.kind === "rest") && d.route.path === target : d.kind === "collection" && d.slug === target;
  };

  // Depth-first, shortest first: paths of 1 hop, then 2, … up to MAX_HOPS, never through a file twice. Only hops
  // that can still reach the target within the length are tried, so a busy page costs little.
  function search(start: string, target: string, limit: number): { paths: PathHop[][]; more: boolean } {
    const hit = isTarget(target);
    const nodes = reachable(start);
    const back = new Map<string, string[]>();
    for (const id of nodes) for (const s of expand(id).steps) back.get(s.next)?.push(id) ?? back.set(s.next, [id]);
    const dist = new Map(nodes.filter(hit).map((id) => [id, 0]));
    const queue = [...dist.keys()];
    for (const id of queue) for (const from of back.get(id) ?? []) if (!dist.has(from)) dist.set(from, dist.get(id)! + 1), queue.push(from);
    const found: PathHop[][] = [];
    if (!dist.has(start)) return { paths: found, more: false };
    let budget = 200_000;
    const path: PathHop[] = [];
    const onPath = new Set([fileOf(start)]);
    const dfs = (id: string, length: number) => {
      if (found.length > limit || budget-- <= 0) return;
      if (path.length === length) return void (hit(id) && found.push([...path]));
      if (hit(id)) return;
      for (const s of expand(id).steps) {
        const d = dist.get(s.next);
        const file = fileOf(s.next);
        if (d === undefined || path.length + 1 + d > length || onPath.has(file)) continue;
        onPath.add(file), path.push(s.hop);
        dfs(s.next, length);
        onPath.delete(file), path.pop();
      }
    };
    for (let length = dist.get(start)!; length <= MAX_HOPS && found.length <= limit && budget > 0; length++) dfs(start, length);
    return { paths: found.slice(0, limit), more: found.length > limit || budget <= 0 };
  }

  function pathsBetween(routePath: string, target: string): { paths: DataPath[]; more: boolean } {
    const route = findRoute(routePath);
    if (!route) return { paths: [], more: false };
    const { paths, more } = search(startOf(route), target, MAX_PATHS);
    return { paths: paths.map((hops) => ({ route: route.path, target, hops })), more };
  }

  // The pages and API routes that reach a collection or API route, with their shortest path each.
  function upstream(target: string): { route: string; path: DataPath }[] {
    return routes
      .filter((r) => (r.kind === "page" || (r.kind === "api" && r.path !== target)) && reaches(r)[target.startsWith("/") ? "apis" : "collections"].includes(target))
      .flatMap((r) => {
        const [hops] = search(startOf(r), target, 1).paths;
        return hops ? [{ route: r.path, path: { route: r.path, target, hops } }] : [];
      });
  }

  // What the index sees on the files a page reaches but cannot follow.
  function gapsOf(routePath: string): PathGap[] {
    const route = findRoute(routePath);
    if (!route) return [];
    const nodes = reachable(startOf(route));
    const reached = new Set(nodes.flatMap((id) => (descs.get(id)!.kind === "file" ? [fileOf(id)] : [])));
    const seen = new Set<string>();
    return nodes
      .flatMap((id) => expand(id).gaps)
      .filter((g) => !(g.target && reached.has(g.target))) // an import cycle, not a deep component
      .map(({ target: _, ...g }) => g)
      .filter((g) => {
        const key = `${g.kind} ${g.file} ${g.line} ${g.detail}`;
        return !seen.has(key) && !!seen.add(key);
      })
      .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  }

  // Folds the hop graph onto drawn nodes: from each source, an edge to every drawn node it reaches through hidden
  // nodes only (within `inReach`), found by walking, not by listing paths. An edge crosses when a hop on the way does.
  function fold(sources: Iterable<string>, drawn: (id: string) => string[], inReach: Set<string>, edges: Map<string, PathEdge>): void {
    for (const source of sources) {
      const from = drawn(source);
      if (!from.length) continue;
      const seen = new Set<string>();
      const queue: [string, boolean][] = [[source, false]];
      for (const [id, crossed] of queue)
        for (const s of expand(id).steps) {
          if (!inReach.has(s.next)) continue;
          const crosses = crossed || !!s.hop.crosses;
          const to = drawn(s.next);
          if (to.length) {
            for (const a of from)
              for (const b of to) {
                const key = `${a}>${b}`;
                const old = edges.get(key);
                edges.set(key, { from: a, to: b, crosses: crosses || !!old?.crosses });
              }
          } else if (!seen.has(`${s.next} ${crosses}`)) seen.add(`${s.next} ${crosses}`), queue.push([s.next, crosses]);
        }
    }
  }

  // The hop graph folded onto the nodes the graph draws: an edge whenever two drawn nodes connect through hidden
  // hops only.
  function graphEdges(routePath: string): PathEdge[] {
    const route = findRoute(routePath);
    if (!route) return [];
    const start = startOf(route);
    const drawn = (id: string): string[] => {
      const d = descs.get(id)!;
      if (id === start) return [`${route.kind}:${route.path}`];
      if (d.kind === "file" && d.depth === 1) return componentsOf(files.get(d.file)!, d.names).map((c) => `c:${c.file}#${c.name}`);
      if (d.kind === "api" || d.kind === "rest") return [`api:${d.route.path}`];
      if (d.kind === "collection") return [`col:${d.slug}`];
      return [];
    };
    const edges = new Map<string, PathEdge>();
    const inReach = new Set(reachable(start)); // within MAX_HOPS, as the third column
    fold(inReach, drawn, inReach, edges);
    return [...edges.values()];
  }

  // Part B: the whole app as sections, API routes and collections, folded from the same hop graphs as the pages, so
  // the map agrees with them. Each section keeps its own lines: an API route's lines are those of the handlers its
  // pages call (a POST does not claim what only the GET reads), within each page's MAX_HOPS. Handlers no page calls
  // add free lines.
  let built: StructureMap | undefined;
  function map(): StructureMap {
    if (built) return built;
    const target = (id: string): string[] => {
      const d = descs.get(id)!;
      return d.kind === "api" || d.kind === "rest" ? [`api:${d.route.path}`] : d.kind === "collection" ? [`col:${d.slug}`] : [];
    };
    const isApi = (id: string) => target(id)[0]?.startsWith("api:") ?? false;
    const sorted = (edges: Map<string, PathEdge>) => [...edges.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    const groups = new Map<string, string[]>();
    for (const r of routes) if (r.kind === "page" && !inPayloadGroup(r)) groups.get(sectionOf(r.path))?.push(r.path) ?? groups.set(sectionOf(r.path), [r.path]);
    const all = new Map<string, PathEdge>();
    const merge = (into: Map<string, PathEdge>, edges: Iterable<PathEdge>) => {
      for (const e of edges) {
        const key = `${e.from}>${e.to}`;
        into.set(key, { ...e, crosses: e.crosses || !!into.get(key)?.crosses });
      }
    };
    const called = new Map<string, Set<string>>(); // route file → the methods pages call on it ("*" for all)
    const sections: MapSection[] = [...groups]
      .map(([label, pages]) => {
        const key = `sec:${label}`;
        const edges = new Map<string, PathEdge>();
        for (const path of pages) {
          const start = startOf(findRoute(path)!);
          const inReach = new Set(reachable(start));
          fold([start], (id) => (id === start ? [key] : target(id)), inReach, edges); // stops at the first API route
          const apis = [...inReach].filter(isApi);
          for (const id of apis) {
            const d = descs.get(id) as { route: Route; method?: string };
            const f = files.get(d.route.file);
            // A method the route does not export reads the whole file, as if every handler were called.
            const m = d.method && f?.exports.includes(d.method) ? d.method : "*";
            called.get(d.route.file)?.add(m) ?? called.set(d.route.file, new Set([m]));
          }
          fold(apis, target, inReach, edges); // API routes drawn wherever they appear: API → API and API → collection
        }
        const list = sorted(edges);
        merge(all, list);
        // Everything at the end of the section's lines.
        const got = new Set([key]);
        const queue = [key];
        for (const k of queue) for (const e of list) if (e.from === k && !got.has(e.to)) got.add(e.to), queue.push(e.to);
        const ends = (prefix: string) => [...got].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)).sort((a, b) => a.localeCompare(b));
        return { key, label, pages, edges: list, reaches: { apis: ends("api:"), collections: ends("col:") } };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
    // Free lines, owned by no section: API routes no page calls show all their handlers; a route some page calls
    // shows the handlers no page calls (example-shop: the page POSTs /api/orders, the GET that reads orders is free).
    const free: StructureMap["free"] = [];
    for (const r of handlers) {
      const got = called.get(r.file);
      if (got?.has("*")) continue;
      const starts = got ? (r.methods ?? []).filter((m) => !got.has(m)).map((method) => node({ kind: "api", route: r, method })) : [startOf(r)];
      for (const start of starts) {
        const inReach = new Set(reachable(start));
        const edges = new Map<string, PathEdge>();
        fold([...inReach].filter(isApi), target, inReach, edges);
        for (const [k, e] of edges) if (e.from === e.to) edges.delete(k); // a handler fetching its own route draws no line
        merge(all, edges.values());
        if (edges.size) free.push({ from: `api:${r.path}`, edges: sorted(edges) });
      }
    }
    const list = sorted(all);
    const keys = (prefix: string) => list.flatMap((e) => [e.from, e.to]).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
    const slugs = [...files.values()].flatMap((f) => f.collections.map((c) => c.slug));
    built = {
      sections,
      apis: unique([...handlers.filter((r) => !inPayloadGroup(r)).map((r) => r.path), ...keys("api:")]).sort((a, b) => a.localeCompare(b)),
      collections: unique([...slugs, ...keys("col:")]).sort((a, b) => a.localeCompare(b)),
      edges: list,
      free,
    };
    return built;
  }

  return {
    files,
    routes,
    layoutsOf,
    directComponents,
    reaches,
    ownData,
    pathsBetween,
    upstream,
    gapsOf,
    graphEdges,
    map,
    findRoute,
  };
}
