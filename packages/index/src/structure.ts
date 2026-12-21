import type { BlockType, Collection, Field, IndexedFile, Structure, StructureComponent, StructureRoute } from "@rigora/protocol";
import { dataGraph } from "./paths.ts";

export { aliasesOf, matchesRoute, resolveImport } from "./resolve.ts";

// Decision 0008: a page's components are those imported directly by the page and its layouts (through barrels).
// Plan 0067: its API routes and collections are what its hop graph reaches, so the graph, the MCP answer and
// Where used agree.
export function buildStructure(list: IndexedFile[], tsconfigText?: string): Structure {
  const graph = dataGraph(list, tsconfigText);
  const usedIn = new Map<string, string[]>();
  const structureRoutes: StructureRoute[] = graph.routes.map((route) => {
    const own = graph.files.get(route.file)!;
    const { apis, collections } = graph.reaches(route);
    if (route.kind === "api") return { ...route, client: own.client, layouts: [], components: [], apis: [], collections };
    const layouts = route.kind === "page" ? graph.layoutsOf(route.file) : [];
    const components = graph.directComponents(route);
    if (route.kind === "page") for (const key of components) usedIn.set(key, [...(usedIn.get(key) ?? []), route.path]);
    return { ...route, client: own.client, layouts, components, apis, collections };
  });

  const components: StructureComponent[] = list
    .flatMap((f) => {
      if (!f.components.length) return [];
      return f.components.map((c) => ({ ...c, client: f.client, usedIn: unique(usedIn.get(`${c.file}#${c.name}`) ?? []), ...graph.ownData(f.path, c.name) }));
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
