import type { Component, ComponentInfo, IndexedFile, PreviewProps, SimilarComponent, Structure } from "@rigora/protocol";
import { aliasesOf, resolveImport } from "./structure.ts";

const key = (c: { file: string; name: string }) => `${c.file}#${c.name}`;

// Every component with the screens that reach it and the components it looks like.
export function buildComponents(list: IndexedFile[], structure: Structure, tsconfigText?: string): ComponentInfo[] {
  const files = new Map(list.map((f) => [f.path, f]));
  const aliases = aliasesOf(tsconfigText);
  const depCache = new Map<string, string[]>();
  const deps = (path: string) => {
    let out = depCache.get(path);
    if (!out) depCache.set(path, (out = (files.get(path)?.imports ?? []).flatMap((spec) => resolveImport(path, spec, files, aliases) ?? [])));
    return out;
  };

  // shortcut: usage is per file, so every component in a reached file counts as used; fine while files hold one component each.
  const usedIn = new Map<string, string[]>();
  const pages = structure.routes.filter((r) => r.kind === "page");
  for (const page of pages) {
    const seen = new Set([page.file, ...page.layouts]);
    const queue = [...seen];
    for (const path of queue) for (const dep of deps(path)) if (!seen.has(dep)) seen.add(dep), queue.push(dep);
    seen.delete(page.file);
    for (const path of seen) usedIn.set(path, [...(usedIn.get(path) ?? []), page.path]);
  }
  const pageOf = new Map(pages.map((p) => [p.file, p.path]));

  // Plan 0018: preview props from the first use with only literal props, by tag name.
  // shortcut: matched by name, not through the import; a component imported under another name falls back to its type.
  const uses = new Map<string, PreviewProps>();
  for (const f of [...list].sort((a, b) => a.path.localeCompare(b.path))) for (const [tag, props] of Object.entries(f.uses)) if (!uses.has(tag)) uses.set(tag, props);

  const all = list.flatMap((f) => f.components).sort((a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name));
  const infos = all.map((c): ComponentInfo => {
    const page = pageOf.get(c.file);
    const screen = page !== undefined && c.exported;
    const used = uses.get(c.name);
    const example = used ? { props: used, from: "usage" as const } : { props: typeProps(c), from: "type" as const };
    return { ...c, screen, usedIn: screen ? [page] : (usedIn.get(c.file) ?? []), similar: [], duplicate: false, example };
  });

  const parts = infos.filter((c) => !c.screen);
  // Props every wrapper has say nothing about what a component is for.
  const generic = new Set(["className", "children", "style", "id", "ref", "key", "asChild"]);
  const propsKey = (c: ComponentInfo) => {
    const own = c.props.filter((p) => !generic.has(p));
    return own.length >= 2 ? own.sort().join(",") : "";
  };
  const link = (a: ComponentInfo, b: ComponentInfo, reason: SimilarComponent["reason"]) => {
    if (a !== b && !a.similar.some((s) => s.key === key(b))) a.similar.push({ key: key(b), reason });
  };

  // Grouped instead of compared pair by pair: this runs after every save.
  // A group with more than MAX members is a common pattern (icons, wrappers), not a copy.
  const MAX = 12;
  const groups = new Map<string, ComponentInfo[]>();
  const add = (k: string, c: ComponentInfo) => groups.set(k, [...(groups.get(k) ?? []), c]);
  for (const c of parts) {
    const props = propsKey(c);
    if (c.root && props) add(`props|${c.root}|${props}`, c);
    if (c.root && c.root !== "svg" && c.shape.split(">").length >= 5) add(`shape|${c.shape}`, c);
  }
  for (const [k, list] of groups)
    if (list.length <= MAX) for (const a of list) for (const b of list) link(a, b, k.startsWith("props") ? "props" : "shape");

  // Same outer tag, and one name is a word-ending of the other: Button and PrimaryButton.
  const byName = new Map<string, ComponentInfo[]>();
  for (const c of parts) if (c.root) byName.set(`${c.root}|${c.name}`, [...(byName.get(`${c.root}|${c.name}`) ?? []), c]);
  for (const a of parts) {
    if (!a.root || a.root === "svg") continue; // ArrowIcon and Icon are a family, not copies
    for (const i of [...a.name.matchAll(/(?<=.)[A-Z]/g)].map((m) => m.index!)) {
      const tail = a.name.slice(i);
      if (tail.length < 4) continue;
      for (const b of byName.get(`${a.root}|${tail}`) ?? []) link(a, b, "name"), link(b, a, "name");
    }
  }

  // The more used one is the original; the other is probably a copy. Equal use marks neither.
  const byKey = new Map(infos.map((c) => [key(c), c]));
  for (const c of parts) c.duplicate = c.similar.some(({ key: k }) => byKey.get(k)!.usedIn.length > c.usedIn.length);
  return infos;
}

// Without a use: strings get the prop name, a string union its first value, arrays [], required booleans false, `children` a word.
export function typeProps(c: Component): PreviewProps {
  const out: PreviewProps = {};
  for (const t of c.propTypes) {
    const [, name, optional, type = ""] = /^(\w+)(\??)(?:: (.*))?$/.exec(t) ?? [];
    if (!name) continue;
    const first = /^["']([^"']*)["']/.exec(type)?.[1];
    if (name === "children") out.children = "Tekst";
    else if (type === "string") out[name] = name;
    else if (first !== undefined) out[name] = first;
    else if (/\[\]$|^(readonly\s+)?(Readonly)?Array</.test(type)) out[name] = [];
    else if (type === "boolean" && !optional) out[name] = false;
    else if (type === "number" && !optional) out[name] = 0;
  }
  if (c.props.includes("children") && !("children" in out)) out.children = "Tekst";
  return out;
}
