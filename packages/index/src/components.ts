import type { ComponentInfo, IndexedFile, SimilarComponent, Structure } from "@rigora/protocol";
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

  const all = list.flatMap((f) => f.components).sort((a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name));
  const infos = all.map((c): ComponentInfo => {
    const page = pageOf.get(c.file);
    const screen = page !== undefined && c.exported;
    return { ...c, screen, usedIn: screen ? [page] : (usedIn.get(c.file) ?? []), similar: [], duplicate: false };
  });

  const parts = infos.filter((c) => !c.screen);
  // Props every wrapper has say nothing about what a component is for.
  const generic = new Set(["className", "children", "style", "id", "ref", "key", "asChild"]);
  const propsKey = (c: ComponentInfo) => {
    const own = c.props.filter((p) => !generic.has(p));
    return own.length >= 2 ? own.sort().join(",") : "";
  };
  const endsWith = (a: string, b: string) => a !== b && a.endsWith(b) && b.length >= 4;
  for (const a of parts)
    for (const b of parts) {
      if (a === b) continue;
      const reason: SimilarComponent["reason"] | undefined =
        propsKey(a) && propsKey(a) === propsKey(b) && a.root === b.root
          ? "props"
          : a.shape.split(">").length >= 3 && a.shape === b.shape
            ? "shape"
            : a.root && a.root === b.root && (endsWith(a.name, b.name) || endsWith(b.name, a.name))
              ? "name"
              : undefined;
      if (reason && !a.similar.some((s) => s.key === key(b))) a.similar.push({ key: key(b), reason });
    }
  // The most used one in a group is the original; the others are probably copies.
  const byKey = new Map(infos.map((c) => [key(c), c]));
  const rank = (c: ComponentInfo) => [c.usedIn.length, -key(c).length] as const;
  for (const c of parts)
    c.duplicate = c.similar.some(({ key: k }) => {
      const [u, l] = rank(byKey.get(k)!);
      const [mu, ml] = rank(c);
      return u > mu || (u === mu && l > ml);
    });
  return infos;
}
