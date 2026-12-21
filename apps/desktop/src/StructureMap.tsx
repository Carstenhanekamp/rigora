import { formatMapSection } from "@rigora/core/paths";
import type { MapSection, PathEdge, Structure, StructureMap } from "@rigora/protocol";
import { Button, Panel, PanelSkeleton, PanelState } from "@rigora/ui";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { COLS, edgeStroke, NodeButton, type Loaded } from "./StructurePath.tsx";

// Plan 0067, part B: the map of a whole app. Sections · API routes · Collections in three fixed columns, the lines
// between them, and Details of the selected node. Sections never open in place: their pages open the Graph.

const { X, W, WIDTH, H, PITCH, TOP } = COLS;
const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const mono = "font-(family-name:--font-mono) text-(length:--text-sm)";
const key = (e: PathEdge) => `${e.from}>${e.to}`;

function walk(edges: PathEdge[], from: string, next: (e: PathEdge) => [string, string]) {
  const seen = new Set([from]);
  const queue = [from];
  for (const id of queue)
    for (const e of edges) {
      const [a, b] = next(e);
      if (a === id && !seen.has(b)) seen.add(b), queue.push(b);
    }
  return seen;
}

type Lit = { nodes: Set<string>; edges: Set<string> };

// Walks backwards from `target` within one set of lines: the lines and nodes on the way.
function back(edges: PathEdge[], target: string): Lit {
  const behind = walk(edges, target, (e) => [e.to, e.from]);
  const on = edges.filter((e) => behind.has(e.to) && behind.has(e.from));
  return { nodes: behind, edges: new Set(on.map(key)) };
}

// A selected section lights its own lines. A selected API route or collection lights, per section, the lines of that
// section that lead to it, and the same within each group of free lines (one handler no page calls). Lines are never chained across
// sections: a GET one page calls and a POST another page calls stay apart, even on the same API route.
export function mapLight(map: StructureMap, selected: string | undefined): Lit | undefined {
  if (!selected) return undefined;
  const section = map.sections.find((s) => s.key === selected);
  if (section) return { nodes: new Set([section.key, ...section.edges.flatMap((e) => [e.from, e.to])]), edges: new Set(section.edges.map(key)) };
  const lit: Lit = { nodes: new Set([selected]), edges: new Set() };
  const add = (x: Lit) => (x.nodes.forEach((n) => lit.nodes.add(n)), x.edges.forEach((e) => lit.edges.add(e)));
  for (const s of map.sections) {
    const x = back(s.edges, selected);
    if (x.nodes.has(s.key)) add(x);
  }
  for (const g of map.free) {
    const x = back(g.edges, selected);
    if (x.nodes.has(g.from)) add(x);
  }
  return lit;
}

// The sections whose own lines reach an API route or collection, in map order.
export const reachedBy = (map: StructureMap, target: string): MapSection[] => map.sections.filter((s) => back(s.edges, target).nodes.has(s.key));

// What an API route reaches directly, from all its handlers: API routes first, then collections, in map order.
const reachesOf = (map: StructureMap, from: string) => {
  const to = new Set(map.edges.filter((e) => e.from === from).map((e) => e.to));
  return [...map.apis.filter((p) => to.has(`api:${p}`)), ...map.collections.filter((c) => to.has(`col:${c}`))];
};

// One line per section, in the words of rigora_get_structure with `map: true`.
export const mapLines = (map: StructureMap) => map.sections.map(formatMapSection);

// The prompt of the map: every section, or for a selected node the lines that concern it. A selection the map no
// longer draws (gone after a save) counts as none, as in Details.
export function mapPrompt(project: string, map: StructureMap, structure: Structure, selected?: string) {
  const end = "Use rigora_get_structure for the rest of the structure. What I want to change:";
  const kind = kindOf(map, selected);
  const section = kind === "sec" && map.sections.find((s) => s.key === selected);
  if (section) return [`Section ${section.label} in ${project}.`, formatMapSection(section), `Pages:\n${section.pages.join("\n")}`, end].join("\n");
  if (kind === "api" || kind === "col") {
    const { kicker, title, file } = about(structure, selected!);
    const by = reachedBy(map, selected!);
    return [`${kicker} ${title} in ${project}${file ? ` (${file})` : ""}.`, `Reached by:\n${by.length ? by.map(formatMapSection).join("\n") : "none"}`, end].join("\n");
  }
  return [`Map of ${project}: its sections, and the API routes and collections they reach.`, ...mapLines(map), end].join("\n");
}

function about(s: Structure, node: string): { kicker: string; title: string; file?: string; sub: string } {
  if (node.startsWith("api:")) {
    const r = s.routes.find((x) => x.kind === "api" && x.path === node.slice(4));
    return { kicker: "API route", title: node.slice(4), file: r?.file, sub: (r?.methods ?? []).join(" · ") };
  }
  const slug = node.slice(4);
  const c = s.collections.find((x) => x.slug === slug);
  const kind = c?.global ? "global" : "collection";
  return { kicker: c?.global ? "Payload global" : "Payload collection", title: slug, file: c?.file, sub: c ? `${kind} · ${count(c.fields.length, "field", "fields")}` : kind };
}

// A line that crosses the API routes column (section → collection) passes between two API route nodes, never
// through one, so it cannot be read as going through that API route.
export function laneY(ty: number, nodeTops: number[]) {
  const gap = (PITCH - H) / 2;
  const hit = nodeTops.find((y) => ty >= y - gap / 2 && ty <= y + H + gap / 2);
  if (hit === undefined) return ty;
  return ty - hit < H / 2 ? hit - gap : hit + H + gap;
}

// Which column a node key is drawn in, if the map draws it.
export const kindOf = (map: StructureMap, node: string | undefined): "sec" | "api" | "col" | undefined => {
  if (!node) return undefined;
  const [kind, rest] = [node.slice(0, 4), node.slice(4)];
  if (kind === "sec:" && map.sections.some((s) => s.key === node)) return "sec";
  if (kind === "api:" && map.apis.includes(rest)) return "api";
  if (kind === "col:" && map.collections.includes(rest)) return "col";
  return undefined;
};

type Node = { key: string; col: 0 | 1 | 2; label: string; sub: string; mono?: boolean };

const nodesOf = (s: Structure, map: StructureMap): Node[] => [
  ...map.sections.map((x): Node => ({ key: x.key, col: 0, label: x.label, sub: count(x.pages.length, "page", "pages"), mono: true })),
  ...map.apis.map((p): Node => ({ key: `api:${p}`, col: 1, label: p, sub: about(s, `api:${p}`).sub, mono: true })),
  ...map.collections.map((c): Node => ({ key: `col:${c}`, col: 2, label: `Payload · ${c}`, sub: about(s, `col:${c}`).sub })),
];

const heads = ["Sections", "API routes", "Collections"];
const card = "rounded-(--radius-md) border border-line bg-bg";

// The three columns. Each column scrolls on its own when it has more nodes than fit; the lines are drawn from the
// scrolled positions, so they stay on their nodes (a line to a node out of view runs off the edge). The scrollbars
// of Sections and Collections sit on their outer side, where no line runs; the lines are drawn above the API
// routes column, so its scrollbar never covers them.
function Canvas({ structure, map, selected, onSelect }: { structure: Structure; map: StructureMap; selected?: string; onSelect: (key: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [scroll, setScroll] = useState([0, 0, 0]);
  const columns = useRef<(HTMLDivElement | null)[]>([]);
  const bars = useRef<(HTMLDivElement | null)[]>([]);
  useLayoutEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    setHeight(el.clientHeight);
    return () => observer.disconnect();
  }, []);
  // A node chosen in Details comes into view in its column.
  // Only that column scrolls (scrollIntoView could also move the canvas or the page).
  useEffect(() => {
    const node = selected && box.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(selected)}"]`);
    const column = node && node.closest<HTMLElement>('[role="group"]');
    if (!node || !column) return;
    const [top, bottom] = [node.offsetTop, node.offsetTop + node.offsetHeight];
    if (top < column.scrollTop) column.scrollTop = top - 8;
    else if (bottom > column.scrollTop + column.clientHeight) column.scrollTop = bottom - column.clientHeight + 8;
  }, [selected]);

  const nodes = nodesOf(structure, map);
  const cols = [0, 1, 2].map((c) => nodes.filter((n) => n.col === c));
  const view = Math.max(0, height - TOP);
  const span = Math.min(Math.max(1, ...cols.map((c) => c.length)) * PITCH, view);
  // As on the page graph: shorter columns sit in the middle of the rows shown; a column that does not fit starts at the top.
  const offset = cols.map((c) => Math.max(0, Math.round((span - c.length * PITCH) / 2)));
  const pos = new Map<string, { col: number; y: number }>();
  cols.forEach((c, col) => c.forEach((n, i) => pos.set(n.key, { col, y: TOP + offset[col] + i * PITCH - scroll[col] })));
  const apiTops = cols[1].map((n) => pos.get(n.key)!.y);

  const line = ({ from, to }: PathEdge) => {
    const s = pos.get(from);
    const t = pos.get(to);
    if (!s || !t) return undefined;
    const [sx, sy, ty, tx] = [X[s.col] + W, s.y + H / 2, t.y + H / 2, X[t.col]];
    if (s.col === t.col) return `M${sx} ${sy}h11V${ty}h-11`; // API route → API route, beside the column
    if (t.col - s.col === 2) {
      const lane = laneY(ty, apiTops);
      return `M${sx} ${sy}H${X[1] - 22}V${lane}H${tx - 22}V${ty}H${tx}`;
    }
    return `M${sx} ${sy}H${tx - 22}V${ty}H${tx}`;
  };
  const lit = mapLight(map, selected);
  const dark = (e: PathEdge) => !!lit?.edges.has(key(e));

  return (
    <section
      aria-label="Map of the app"
      ref={box}
      className="relative min-w-0 flex-1 overflow-hidden rounded-(--radius-md) border border-line bg-surface"
      style={{ backgroundImage: "radial-gradient(var(--line) 1px, transparent 1px)", backgroundSize: "16px 16px" }}
    >
      <div className="relative mx-auto h-full" style={{ width: WIDTH }}>
        {heads.map((h, i) => (
          <div key={h} className="absolute top-3.5 text-(length:--text-sm) font-medium text-fg-2" style={{ left: X[i] }}>
            {h}
          </div>
        ))}
        {height > 0 &&
          cols.map((c, col) => (
            <div
              key={col}
              role="group"
              aria-label={heads[col]}
              ref={(el) => void (columns.current[col] = el)}
              onScroll={(e) => {
                const top = e.currentTarget.scrollTop;
                setScroll((s) => s.map((v, i) => (i === col ? top : v)));
                if (bars.current[col]) bars.current[col].scrollTop = top;
              }}
              className={`absolute overflow-x-hidden overflow-y-auto ${col === 1 ? "[scrollbar-width:thin]" : "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden"}`}
              style={{ left: X[col] - 4, top: TOP, width: col === 1 ? W + 18 : W + 8, height: view }}
            >
              <div className="relative" style={{ height: offset[col] + c.length * PITCH }}>
                {c.map((n, i) => (
                    <NodeButton
                      key={n.key}
                      node={n.key}
                      label={n.label}
                      sub={n.sub}
                      mono={n.mono}
                      selected={n.key === selected}
                      ring={n.key === selected || !!lit?.nodes.has(n.key)}
                      style={{ left: 4, top: offset[col] + i * PITCH }}
                      onPress={() => onSelect(n.key)}
                    />
                ))}
              </div>
            </div>
          ))}
        {height > 0 &&
          [0, 2].map(
            (col) =>
              offset[col] + cols[col].length * PITCH > view && (
                <div
                  key={col}
                  aria-hidden="true"
                  ref={(el) => void (bars.current[col] = el)}
                  onScroll={(e) => columns.current[col] && (columns.current[col].scrollTop = e.currentTarget.scrollTop)}
                  className="absolute overflow-y-auto [scrollbar-width:thin]"
                  style={{ left: col === 0 ? X[0] - 16 : X[2] + W + 4, top: TOP, width: 12, height: view }}
                >
                  <div style={{ width: 1, height: offset[col] + cols[col].length * PITCH }} />
                </div>
              ),
          )}
        {height > 0 && (
          <svg aria-hidden="true" width={WIDTH} height={view} viewBox={`0 ${TOP} ${WIDTH} ${view}`} className="pointer-events-none absolute left-0" style={{ top: TOP }} fill="none" strokeWidth="1.5">
            {[...map.edges]
              .sort((a, b) => Number(dark(a)) - Number(dark(b)))
              .map((e) => {
                const d = line(e);
                return d && <path key={key(e)} d={d} {...edgeStroke(dark(e), e.crosses)} />;
              })}
          </svg>
        )}
      </div>
    </section>
  );
}

function Section({ head, children }: { head: string; children: ReactNode }) {
  return (
    <div className="border-t border-line pt-3">
      <div className="mb-1.5 font-semibold">{head}</div>
      {children}
    </div>
  );
}

function Links({ items, onChoose }: { items: { key: string; label: string }[]; onChoose: (key: string) => void }) {
  if (!items.length) return <div className={mono}>none</div>;
  return (
    <ul className="m-0 list-none p-0">
      {items.map((x) => (
        <li key={x.key}>
          <button
            onClick={() => onChoose(x.key)}
            className={`${mono} -mx-1.5 block w-[calc(100%+12px)] rounded-(--radius-sm) px-1.5 py-0.5 text-left leading-[1.7] break-all outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent-4`}
          >
            {x.label}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Details({ structure, map, selected, copied, onSelect, onOpenPage, onOpen, onAsk }: { structure: Structure; map: StructureMap; selected?: string; copied: boolean; onSelect: (key: string) => void; onOpenPage: (route: string) => void; onOpen: (file: string) => void; onAsk: () => void }) {
  const section = selected && map.sections.find((s) => s.key === selected);
  const node = selected && !section && kindOf(map, selected) ? about(structure, selected) : undefined;
  const text = (items: string[]) => <div className={`${mono} whitespace-pre-line leading-[1.7]`}>{items.length ? items.join("\n") : "none"}</div>;
  const head = section ? { kicker: "Section", title: section.label, file: undefined } : node;
  return (
    <aside aria-label="Details" className={`${card} flex w-64 shrink-0 flex-col gap-3.5 overflow-y-auto p-4`}>
      {!head ? (
        <div className="text-fg-2">Choose a section, API route or collection in the map.</div>
      ) : (
        <>
          <div>
            <div className="text-(length:--text-sm) font-medium text-fg-2">{head.kicker}</div>
            <h2 className="m-0 mt-0.5 truncate text-(length:--text-md) font-semibold">{head.title}</h2>
            {head.file && <div className={`${mono} break-all text-fg-2`}>{head.file}</div>}
          </div>
          {section ? (
            <>
              <Section head={section.pages.length === 1 ? "Page" : count(section.pages.length, "page", "pages")}>
                <Links items={section.pages.map((p) => ({ key: p, label: p }))} onChoose={onOpenPage} />
              </Section>
              <Section head="Reaches">{text([...section.reaches.apis, ...section.reaches.collections])}</Section>
            </>
          ) : (
            <>
              {selected!.startsWith("api:") && <Section head="Reaches">{text(reachesOf(map, selected!))}</Section>}
              <Section head="Reached by">
                <Links items={reachedBy(map, selected!).map((s) => ({ key: s.key, label: s.label }))} onChoose={onSelect} />
              </Section>
            </>
          )}
        </>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        {head?.file && <Button onPress={() => onOpen(head.file!)}>Open in editor</Button>}
        <Button variant="primary" onPress={onAsk}>
          {copied ? "Copied" : "Copy prompt"}
        </Button>
      </div>
    </aside>
  );
}

// The Map view: loading, empty and error as the graph, else the canvas and Details.
export function MapView({ structure, map, selected, copied, onSelect, onOpenPage, onOpen, onAsk, onRetry }: { structure: Structure; map: Loaded<StructureMap> | undefined; selected?: string; copied: boolean; onSelect: (key: string) => void; onOpenPage: (route: string) => void; onOpen: (file: string) => void; onAsk: () => void; onRetry: () => void }) {
  if (!map || map.state === "loading")
    return (
      <Panel title="Map">
        <PanelSkeleton />
      </Panel>
    );
  if (map.state === "error")
    return (
      <Panel title="Map">
        <PanelState error title="Could not read the map" text={map.message}>
          <Button onPress={onRetry}>Try again</Button>
        </PanelState>
      </Panel>
    );
  if (!map.data.sections.length && !map.data.apis.length)
    return (
      <Panel title="Map">
        <PanelState title="No pages yet" text="The map groups the pages in app/ or src/app/ by their first URL segment." />
      </Panel>
    );
  const drawn = kindOf(map.data, selected) ? selected : undefined; // a node gone after a save: nothing selected
  return (
    <div className="flex min-h-0 flex-1 gap-3">
      <Canvas structure={structure} map={map.data} selected={drawn} onSelect={onSelect} />
      <Details structure={structure} map={map.data} selected={drawn} copied={copied} onSelect={onSelect} onOpenPage={onOpenPage} onOpen={onOpen} onAsk={onAsk} />
    </div>
  );
}
