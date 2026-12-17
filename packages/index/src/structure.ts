import type { BlockType, Collection, Field, IndexedFile, Structure, StructureComponent, StructureRoute } from "@rigora/protocol";
import { posix } from "node:path";
import { ts } from "ts-morph";
import { routeOf } from "./parse.ts";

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

// Does a fetched URL hit this route path? `[x]` takes one segment, `[...x]` one or more, `[[...x]]` any.
export function matchesRoute(url: string, route: string): boolean {
  const got = url.split(/[?#]/)[0].split("/").filter(Boolean);
  const want = route.split("/").filter(Boolean);
  for (let i = 0; i < want.length; i++) {
    const w = want[i];
    if (w.startsWith("[[...")) return true;
    if (w.startsWith("[...")) return got.length > i;
    if (got[i] === undefined || (!w.startsWith("[") && w !== got[i])) return false;
  }
  return got.length === want.length;
}

// Decision 0008: a page's components are those imported directly by the page and its layouts.
export function buildStructure(list: IndexedFile[], tsconfigText?: string): Structure {
  const files = new Map(list.map((f) => [f.path, f]));
  const aliases = aliasesOf(tsconfigText);
  // Everything below is cached per file: pages share layouts and components, and this runs after every save.
  const memo = <T,>(fn: (key: string) => T) => {
    const cache = new Map<string, T>();
    return (key: string) => {
      if (!cache.has(key)) cache.set(key, fn(key));
      return cache.get(key)!;
    };
  };
  const deps = memo((path) => (files.get(path)?.imports ?? []).flatMap((spec) => resolveImport(path, spec, files, aliases) ?? []));
  const routes = list.flatMap((f) => routeOf(f) ?? []).sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));
  const apiPaths = routes.filter((r) => r.kind === "api").map((r) => r.path);
  // Data comes from the file itself and from helper files it imports that hold no components (lib/, utils/).
  // From a helper, only the imported functions count when we know them; otherwise all of its data.
  const dataOf = memo((path) => {
    const file = files.get(path)!;
    const parts = [{ fetches: file.fetches, collectionRefs: file.collectionRefs }];
    for (const spec of file.imports) {
      const target = resolveImport(path, spec, files, aliases);
      const helper = target ? files.get(target)! : undefined;
      if (!helper || helper.components.length > 0) continue;
      const names = file.named?.[spec] ?? ["*"];
      const precise = names.every((n) => n !== "*" && helper.exports.includes(n));
      if (precise) parts.push(...names.flatMap((n) => helper.byExport?.[n] ?? []));
      else parts.push({ fetches: helper.fetches, collectionRefs: helper.collectionRefs });
    }
    return {
      fetches: unique(parts.flatMap((d) => d.fetches)),
      collectionRefs: unique(parts.flatMap((d) => d.collectionRefs)),
    };
  });
  const apisForUrl = memo((url) => apiPaths.filter((api) => matchesRoute(url, api)));
  const apisOf = (paths: string[]) => unique(paths.flatMap((p) => dataOf(p).fetches).flatMap(apisForUrl));
  const refsOf = (paths: string[]) => unique(paths.flatMap((p) => dataOf(p).collectionRefs));
  const apiFile = new Map(routes.filter((r) => r.kind === "api").map((r) => [r.path, r.file]));
  const layoutFiles = routes.filter((r) => r.kind === "layout").map((r) => r.file);

  const usedIn = new Map<string, string[]>();
  const structureRoutes: StructureRoute[] = routes.map((route) => {
    const own = files.get(route.file)!;
    if (route.kind === "api") return { ...route, client: own.client, layouts: [], components: [], apis: [], collections: refsOf([route.file]) };
    const dir = posix.dirname(route.file);
    const layouts = route.kind === "page" ? layoutFiles.filter((l) => dir === posix.dirname(l) || dir.startsWith(posix.dirname(l) + "/")).sort((a, b) => a.length - b.length) : [];
    const sources = [route.file, ...layouts];
    const componentFiles = unique(sources.flatMap(deps)).filter((dep) => files.get(dep)!.components.length > 0);
    const components = componentFiles.flatMap((dep) => files.get(dep)!.components.map((c) => `${c.file}#${c.name}`));
    if (route.kind === "page") for (const key of components) usedIn.set(key, [...(usedIn.get(key) ?? []), route.path]);
    const apis = apisOf([...sources, ...componentFiles]);
    const apiFiles = apis.map((path) => apiFile.get(path)!);
    const collections = refsOf([...sources, ...componentFiles, ...apiFiles]);
    return { ...route, client: own.client, layouts, components, apis, collections };
  });

  const components: StructureComponent[] = list
    .flatMap((f) => {
      const apis = apisOf([f.path]);
      const collections = refsOf([f.path]);
      return f.components.map((c) => ({ ...c, client: f.client, usedIn: unique(usedIn.get(`${c.file}#${c.name}`) ?? []), apis, collections }));
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { routes: structureRoutes, components, collections: allCollections(list) };
}

// Every collection of the project, its blocks fields filled with Block constants from other files (plan 0061).
export function allCollections(list: IndexedFile[]): Collection[] {
  const types = new Map<string, BlockType>();
  for (const f of list) for (const [name, b] of Object.entries(f.blockTypes ?? {})) if (!types.has(name)) types.set(name, b);
  return list
    .flatMap((f) => f.collections)
    .map((c) => ({ ...c, fields: withBlocks(c.fields, types, 0) }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

// shortcut: a block constant is found by its variable name across the project; two with the same name take the first.
function withBlocks(fields: Field[], types: Map<string, BlockType>, depth: number): Field[] {
  if (depth > 4) return fields;
  return fields.map((f) => {
    const found = (f.blockRefs ?? []).flatMap((r) => (types.has(r) ? [types.get(r)!] : []));
    const blocks = [...(f.blocks ?? []), ...found].map((b) => (b.fields ? { ...b, fields: withBlocks(b.fields, types, depth + 1) } : b));
    const out: Field = { ...f, ...(f.fields ? { fields: withBlocks(f.fields, types, depth + 1) } : {}), ...(blocks.length ? { blocks } : {}) };
    delete out.blockRefs;
    return out;
  });
}

const unique = <T,>(items: T[]) => [...new Set(items)];
