// Search palette (⌘K, plan 0035): one list over screens, recent projects and what the open project already loaded.
export type PaletteGroup = "Schermen" | "Projecten" | "Routes" | "Componenten" | "Issues";

export interface PaletteItem {
  id: string; // unique, with a prefix per group: "screen:git", "route:/blog"
  group: PaletteGroup;
  label: string;
  detail?: string; // a path or file, also searched
}

const ORDER: PaletteGroup[] = ["Schermen", "Projecten", "Routes", "Componenten", "Issues"];

// Every word must appear in the label or detail. Label starts > label contains > detail only;
// groups keep their order and each shows at most `perGroup` items. An empty query shows the first ones.
export function filterPalette(items: PaletteItem[], query: string, perGroup = 6): PaletteItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const scored = items.flatMap((item, i) => {
    const label = item.label.toLowerCase();
    const text = `${label} ${item.detail?.toLowerCase() ?? ""}`;
    if (!words.every((w) => text.includes(w))) return [];
    const q = words.join(" ");
    const rank = !q || label.startsWith(q) ? 0 : words.every((w) => label.includes(w)) ? 1 : 2;
    return [{ item, rank, i }];
  });
  scored.sort((a, b) => ORDER.indexOf(a.item.group) - ORDER.indexOf(b.item.group) || a.rank - b.rank || a.i - b.i);
  const shown = new Map<PaletteGroup, number>();
  return scored
    .filter(({ item }) => {
      const n = shown.get(item.group) ?? 0;
      shown.set(item.group, n + 1);
      return n < perGroup;
    })
    .map(({ item }) => item);
}

interface Sources {
  screens: { id: string; label: string }[];
  projects: { path: string; name: string }[];
  components?: { name: string; file: string; screen: boolean; usedIn: string[] }[];
  issues?: { key: string; title: string; ignored?: boolean; place: { file?: string; url?: string; branch?: string } }[];
}

// Only data the app already holds: routes are the pages its components are used on.
// shortcut: routes without a component of their own are missing; read structure.get when that matters.
export function paletteItems({ screens, projects, components = [], issues = [] }: Sources): PaletteItem[] {
  const routes = [...new Set(components.flatMap((c) => c.usedIn))].sort();
  return [
    ...screens.map((s): PaletteItem => ({ id: `screen:${s.id}`, group: "Schermen", label: s.label })),
    ...projects.map((p): PaletteItem => ({ id: `project:${p.path}`, group: "Projecten", label: p.name, detail: p.path })),
    ...routes.map((r): PaletteItem => ({ id: `route:${r}`, group: "Routes", label: r })),
    ...components.filter((c) => !c.screen).map((c): PaletteItem => ({ id: `component:${c.file}#${c.name}`, group: "Componenten", label: c.name, detail: c.file })),
    ...issues.filter((i) => !i.ignored).map((i): PaletteItem => ({ id: `issue:${i.key}`, group: "Issues", label: i.title, detail: i.place.file ?? i.place.url ?? i.place.branch })),
  ];
}
