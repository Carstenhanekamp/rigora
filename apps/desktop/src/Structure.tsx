import type { IndexStatus, Project, Structure, StructureComponent, StructureRoute } from "@rigora/protocol";
import { Button, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { useEffect, useState } from "react";
import { openFile } from "./editor.ts";
import { call } from "./sidecar.ts";

type Load = { state: "loading" } | { state: "ready"; structure: Structure } | { state: "error"; message: string };
type View = "graph" | "list";

const count = (n: number, one: string, many: string) => `${n.toLocaleString("nl-NL")} ${n === 1 ? one : many}`;
const routeKey = (r: StructureRoute) => `${r.kind}:${r.path}`;
const counts = (s: Structure, pages: number, apis: number) => {
  const globals = s.collections.filter((c) => c.global).length;
  return [
    count(pages, "route", "routes"),
    count(s.components.length, "component", "componenten"),
    count(apis, "API-route", "API-routes"),
    count(s.collections.length - globals, "Payload-collection", "Payload-collections"),
    ...(globals ? [count(globals, "Payload-global", "Payload-globals")] : []),
  ].join(" · ");
};
const listed = (s: Structure) => s.routes.filter((r) => r.kind !== "layout");
// Alleen gewijzigd: the route's own file, a layout around it or a component it imports changed.
export const touched = (r: StructureRoute, changed: Set<string>) => [r.file, ...r.layouts, ...r.components.map((k) => k.split("#")[0])].some((f) => changed.has(f));

// Structuur board: routes, a graph of one route, and details of the selected node.
export function StructurePage({ project, index, focus }: { project: Project; index: IndexStatus | undefined; focus?: { route: string; component: string } }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [view, setView] = useState<View>("graph");
  const [route, setRoute] = useState(focus && `page:${focus.route}`);
  const [node, setNode] = useState(focus && `c:${focus.component}`);
  const [copied, setCopied] = useState<"top" | "details">();
  const [changed, setChanged] = useState<Set<string>>(); // set while Alleen gewijzigd is on
  const toggleChanged = () =>
    changed ? setChanged(undefined) : call<string[]>("structure.changed").then((files) => setChanged(new Set(files)), (e) => setLoad({ state: "error", message: (e as Error).message }));

  async function fetchStructure() {
    try {
      const structure = await call<Structure | null>("structure.get");
      if (!structure) return;
      setLoad({ state: "ready", structure });
      // Componenten counts use through any chain of imports, the graph only direct ones: open a page that shows the component.
      const direct = focus && structure.components.find((c) => `${c.file}#${c.name}` === focus.component)?.usedIn;
      if (focus && direct?.length && !direct.includes(focus.route)) setRoute((r) => (r === `page:${focus.route}` ? `page:${direct[0]}` : r));
      // Reached only through another component: the graph has no node for it, so show the page itself.
      if (focus && !direct?.length) setNode((n) => (n === `c:${focus.component}` ? undefined : n));
    } catch (error) {
      setLoad({ state: "error", message: (error as Error).message });
    }
  }

  // Again after every index update, so a saved file shows up by itself.
  useEffect(() => {
    if (index?.state === "ready") (fetchStructure(), changed && call<string[]>("structure.changed").then((files) => setChanged(new Set(files)), console.error));
    if (index?.state === "error") setLoad({ state: "error", message: index.message });
  }, [index]);

  const structure = load.state === "ready" ? load.structure : undefined;
  const all = structure ? listed(structure) : [];
  const routes = changed ? all.filter((r) => touched(r, changed)) : all;
  const selected = routes.find((r) => routeKey(r) === route) ?? routes.find((r) => r.path === "/" && r.kind === "page") ?? routes[0];
  // A node that no longer exists (renamed or deleted after a save) falls back to the route.
  const exists = (key: string) =>
    key.startsWith("c:")
      ? !!structure?.components.some((c) => `c:${c.file}#${c.name}` === key)
      : key.startsWith("api:")
        ? !!structure?.routes.some((r) => r.kind === "api" && `api:${r.path}` === key)
        : true;
  const current = node && exists(node) ? node : selected && routeKey(selected);
  const pages = all.filter((r) => r.kind === "page").length;

  const ask = (where: "top" | "details") =>
    navigator.clipboard.writeText(promptFor(project.name, describe(structure!, selected!, current!))).then(() => (setCopied(where), setTimeout(() => setCopied(undefined), 1500)), console.error);

  const select = (r: StructureRoute) => {
    setRoute(routeKey(r));
    setNode(undefined);
  };

  return (
    <>
      <TopBar
        crumbs={[project.name, "Structuur"]}
        detail={structure && counts(structure, pages, all.length - pages)}
      >
        {routes.length > 0 && (
          <Segmented
            label="Weergave"
            value={view}
            onChange={setView}
            options={[
              { id: "graph", label: "Graaf" },
              { id: "list", label: "Lijst" },
            ]}
          />
        )}
        {all.length > 0 && (
          <Button aria-pressed={!!changed} className={changed ? "bg-surface" : ""} onPress={toggleChanged}>
            Alleen gewijzigd
          </Button>
        )}
        {selected && (
          <Button variant="primary" onPress={() => ask("top")}>
            {copied === "top" ? "Gekopieerd" : "Kopieer opdracht"}
          </Button>
        )}
      </TopBar>

      {!selected ? (
        <Panel title="Structuur">
          {load.state === "loading" && <PanelSkeleton />}
          {load.state === "error" && (
            <PanelState error title="Structuur kon niet worden gelezen" text={load.message}>
              <Button onPress={fetchStructure}>Opnieuw</Button>
            </PanelState>
          )}
          {load.state === "ready" &&
            (changed && all.length ? (
              <PanelState title="Geen gewijzigde routes" text="Op deze branch en in je werkmap is geen route, layout of component veranderd.">
                <Button onPress={toggleChanged}>Alle routes</Button>
              </PanelState>
            ) : (
              <PanelState title="Geen routes gevonden" text="Rigora leest de Next.js app router in app/ of src/app/." />
            ))}
        </Panel>
      ) : view === "list" ? (
        <RouteTable routes={routes} onSelect={(r) => (select(r), setView("graph"))} />
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          <RouteTree routes={routes} selected={selected} onSelect={select} />
          <Graph structure={structure!} route={selected} selected={current} onSelect={setNode} />
          <Details structure={structure!} route={selected} selected={current} projectPath={project.path} copied={copied === "details"} onAsk={() => ask("details")} />
        </div>
      )}
    </>
  );
}

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono) text-(length:--text-sm)";

function RouteTree({ routes, selected, onSelect }: { routes: StructureRoute[]; selected: StructureRoute; onSelect: (r: StructureRoute) => void }) {
  const root = routes[0].file.startsWith("src/app/") ? "src/app/" : "app/";
  const item = (r: StructureRoute, label: string, indent: number) => (
    <button
      key={routeKey(r)}
      aria-current={r === selected ? "true" : undefined}
      onClick={() => onSelect(r)}
      title={r.path}
      style={{ paddingLeft: indent }}
      className={`block w-full truncate rounded-(--radius-sm) py-1 pr-2 text-left outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent-4 ${r === selected ? "bg-surface-hover font-semibold" : ""}`}
    >
      {label}
    </button>
  );
  // Nested under the pages above it, as on the board; segments without a page of their own stay in the label.
  const pagePaths = routes.filter((r) => r.kind === "page" && r.path !== "/").map((r) => r.path);
  const tree = (r: StructureRoute) => {
    const parents = pagePaths.filter((p) => r.path.startsWith(p + "/"));
    const nearest = parents.reduce((a, b) => (b.length > a.length ? b : a), "");
    return item(r, r.path.slice(nearest.length) || "/", 22 + parents.length * 14);
  };
  return (
    <nav aria-label="Routes" className={`${card} ${mono} w-52 shrink-0 overflow-y-auto px-2 py-3`}>
      <div className="px-2 pb-2 font-(family-name:--font-sans) text-fg-2">Routes</div>
      <div className="px-2 py-1 text-fg-2">{root}</div>
      {routes.filter((r) => r.kind === "page").map(tree)}
      {routes.some((r) => r.kind === "api") && <div className="px-2 pt-2.5 pb-1 text-fg-2">{root}api/</div>}
      {routes.filter((r) => r.kind === "api").map((r) => item(r, r.path.replace(/^\/api/, "") || "/", 22))}
    </nav>
  );
}

function RouteTable({ routes, onSelect }: { routes: StructureRoute[]; onSelect: (r: StructureRoute) => void }) {
  return (
    <section aria-label="Routes" className={`${card} overflow-auto`}>
      <table className="w-full border-collapse text-left">
        <thead className="text-(length:--text-sm) text-fg-2">
          <tr className="h-9 border-b border-line [&>th]:px-3.5 [&>th]:font-medium">
            <th>Pad</th>
            <th>Soort</th>
            <th>Bestand</th>
            <th>Methoden</th>
          </tr>
        </thead>
        <tbody>
          {routes.map((r) => (
            <tr key={routeKey(r)} onClick={() => onSelect(r)} className="h-9 border-b border-line last:border-0 hover:bg-surface [&>td]:px-3.5">
              <td className={mono}>
                <button onClick={() => onSelect(r)} className="outline-none focus-visible:underline">
                  {r.path}
                </button>
              </td>
              <td>{r.kind === "api" ? "API-route" : r.client ? "Pagina · client" : "Pagina · server"}</td>
              <td className={`${mono} text-fg-2`}>{r.file}</td>
              <td className={mono}>{(r.methods ?? []).join(" ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

type GraphNode = {
  key: string;
  col: 0 | 1 | 2;
  label: string;
  sub: string;
  mono?: boolean;
  strong?: boolean;
};

// Decision 0008: three fixed columns. Page view: page → components → API routes and collections.
// API view: the components that fetch it → the route → its collections.
function graphOf(s: Structure, r: StructureRoute): { nodes: GraphNode[]; edges: [string, string][]; heads: string[] } {
  const comp = (key: string) => s.components.find((c) => `${c.file}#${c.name}` === key);
  const usedIn = (c?: StructureComponent) => (!c?.usedIn.length ? "in geen pagina" : `gebruikt in ${count(c.usedIn.length, "pagina", "pagina's")}`);
  const compNode = (key: string): GraphNode => ({
    key: `c:${key}`,
    col: 1,
    label: comp(key)?.name ?? key,
    sub: usedIn(comp(key)),
  });
  const api = (path: string) => s.routes.find((x) => x.kind === "api" && x.path === path);
  const colNode = (slug: string): GraphNode => {
    const c = s.collections.find((x) => x.slug === slug);
    const kind = c?.global ? "global" : "collection";
    return { key: `col:${slug}`, col: 2, label: `Payload · ${slug}`, sub: c ? `${kind} · ${count(c.fields.length, "veld", "velden")}` : kind };
  };
  const self: GraphNode = {
    key: routeKey(r),
    col: 0,
    label: r.path,
    mono: true,
    strong: true,
    sub: r.kind === "api" ? (r.methods ?? []).join(" · ") : `${r.file.split("/").at(-1)} · ${r.client ? "client" : "server"}`,
  };

  if (r.kind === "api") {
    const callers = s.components.filter((c) => c.apis.includes(r.path)).map((c) => `${c.file}#${c.name}`);
    return {
      heads: ["Aangeroepen door", "API-route", "Collections"],
      nodes: [...callers.map((k): GraphNode => ({ ...compNode(k), col: 0 })), { ...self, col: 1 }, ...r.collections.map(colNode)],
      edges: [...callers.map((k): [string, string] => [`c:${k}`, self.key]), ...r.collections.map((slug): [string, string] => [self.key, `col:${slug}`])],
    };
  }
  const edges: [string, string][] = r.components.map((k) => [self.key, `c:${k}`]);
  for (const path of r.apis) {
    const from = r.components.filter((k) => comp(k)?.apis.includes(path));
    for (const k of from.length ? from.map((k) => `c:${k}`) : [self.key]) edges.push([k, `api:${path}`]);
  }
  for (const slug of r.collections) {
    const viaApi = r.apis.filter((p) => api(p)?.collections.includes(slug)).map((p) => `api:${p}`);
    const viaComp = r.components.filter((k) => comp(k)?.collections.includes(slug)).map((k) => `c:${k}`);
    for (const k of viaApi.length ? viaApi : viaComp.length ? viaComp : [self.key]) edges.push([k, `col:${slug}`]);
  }
  return {
    heads: ["Pagina", "Componenten", "Data en API"],
    nodes: [
      self,
      ...r.components.map(compNode),
      ...r.apis.map((path): GraphNode => ({
        key: `api:${path}`,
        col: 2,
        label: path,
        mono: true,
        sub: (api(path)?.methods ?? []).join(" · "),
      })),
      ...r.collections.map(colNode),
    ],
    edges,
  };
}

const X = [12, 226, 440];
const W = [170, 170, 170];
const WIDTH = 630;
const H = 48;
const PITCH = 80;
const TOP = 51;

function Graph({ structure, route, selected, onSelect }: { structure: Structure; route: StructureRoute; selected: string; onSelect: (key: string) => void }) {
  const { nodes, edges, heads } = graphOf(structure, route);
  const rows = Math.max(1, ...[0, 1, 2].map((col) => nodes.filter((n) => n.col === col).length));
  const pos = new Map<string, { x: number; y: number; w: number }>();
  for (const col of [0, 1, 2] as const) {
    const inCol = nodes.filter((n) => n.col === col);
    const offset = ((rows - inCol.length) * PITCH) / 2; // shorter columns sit in the middle
    inCol.forEach((n, i) => pos.set(n.key, { x: X[col], y: TOP + offset + i * PITCH, w: W[col] }));
  }
  const height = TOP + rows * PITCH;
  const line = ([a, b]: [string, string]) => {
    const s = pos.get(a)!;
    const t = pos.get(b)!;
    const [sx, sy, ty] = [s.x + s.w, s.y + H / 2, t.y + H / 2];
    if (s.x === t.x) return `M${sx} ${sy}h14V${ty}h-14`; // API route → collection, same column
    return `M${sx} ${sy}H${t.x - 22}V${ty}H${t.x}`;
  };
  // A selected component also rings what it feeds: its API routes and the collections behind them.
  const chain = new Set([selected]);
  if (selected.startsWith("c:")) for (const [a, b] of edges) if (chain.has(a)) chain.add(b); // edges run left to right, so one pass follows the chain
  const dark = (e: [string, string]) => e.includes(selected) || (chain.has(e[0]) && chain.has(e[1]));

  return (
    <section
      aria-label={`Graaf van ${route.path}`}
      className="min-w-0 flex-1 overflow-auto rounded-(--radius-md) border border-line bg-surface"
      style={{
        backgroundImage: "radial-gradient(var(--line) 1px, transparent 1px)",
        backgroundSize: "16px 16px",
      }}
    >
      <div className="relative mx-auto" style={{ width: WIDTH, height }}>
        {heads.map((h, i) => (
          <div key={h} className="absolute top-3.5 text-(length:--text-sm) font-medium text-fg-2" style={{ left: X[i] }}>
            {h}
          </div>
        ))}
        <svg aria-hidden="true" width={WIDTH} height={height} className="absolute inset-0" fill="none" strokeWidth="1.5">
          {[...edges]
            .sort((a, b) => Number(dark(a)) - Number(dark(b)))
            .map((e) => (
              <path key={e.join(">")} d={line(e)} stroke={dark(e) ? "var(--text)" : "var(--text-3)"} strokeOpacity={dark(e) ? 1 : 0.6} />
            ))}
        </svg>
        {nodes.map((n) => {
          const p = pos.get(n.key)!;
          return (
            <button
              key={n.key}
              onClick={() => onSelect(n.key)}
              aria-pressed={n.key === selected}
              className={`absolute box-border overflow-hidden rounded-[9px] bg-bg px-[11px] py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${n.strong ? "border-[1.5px] border-fg" : "border border-line"} ${chain.has(n.key) ? "shadow-[0_0_0_1.5px_var(--text-2)]" : ""}`}
              style={{ left: p.x, top: p.y, width: p.w, height: H }}
            >
              <div className={`truncate ${n.mono ? "font-(family-name:--font-mono) " : ""}${n.key === selected || n.strong ? "font-semibold" : "font-medium"}`}>
                {n.label}
              </div>
              <div className="truncate text-(length:--text-xs) text-fg-2">{n.sub}</div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

const promptFor = (project: string, { kicker, title, file, sections }: ReturnType<typeof describe>) =>
  [
    `${kicker} ${title} in ${project}${file ? ` (${file})` : ""}.`,
    ...sections.map(([head, body]) => `${head}: ${body.replaceAll("\n", ", ")}.`),
    "Gebruik rigora_get_structure voor de rest van de structuur. Wat ik wil veranderen:",
  ].join("\n");

function describe(s: Structure, route: StructureRoute, selected: string) {
  let kicker: string;
  let title: string;
  let file: string | undefined;
  let sections: [string, string][];
  const list = (items: string[]) => (items.length ? items.join("\n") : "geen");

  if (selected.startsWith("c:")) {
    const c = s.components.find((x) => `c:${x.file}#${x.name}` === selected)!;
    kicker = "Component";
    title = c.name;
    file = c.file;
    sections = [
      ["Props", list(c.props)],
      ["Gebruikt in", list(c.usedIn)],
      ["Haalt data uit", list([...c.apis.map((p) => withCollections(s, p)), ...c.collections])],
    ];
  } else if (selected.startsWith("col:")) {
    const slug = selected.slice(4);
    const c = s.collections.find((x) => x.slug === slug);
    kicker = c?.global ? "Payload-global" : "Payload-collection";
    title = slug;
    file = c?.file;
    sections = [["Velden", c ? list(c.fields.map((f) => `${f.name}: ${f.type}`)) : "niet gevonden in de code"]];
  } else {
    const r = selected.startsWith("api:") ? s.routes.find((x) => x.kind === "api" && `api:${x.path}` === selected)! : route;
    kicker = r.kind === "api" ? "API-route" : "Pagina";
    title = r.path;
    file = r.file;
    sections =
      r.kind === "api"
        ? [
            ["Methoden", list(r.methods ?? [])],
            ["Collections", list(r.collections)],
            ["Aangeroepen door", list(s.components.filter((c) => c.apis.includes(r.path)).map((c) => c.name))],
          ]
        : [
            ["Layouts", list(r.layouts)],
            ["Componenten", list(r.components.map((k) => k.split("#")[1]))],
            ["Data en API", list([...r.apis.map((p) => withCollections(s, p)), ...r.collections.filter((slug) => !viaApi(s, r.apis, slug))])],
          ];
  }
  return { kicker, title, file, sections };
}

function Details({ structure, route, selected, projectPath, copied, onAsk }: { structure: Structure; route: StructureRoute; selected: string; projectPath: string; copied: boolean; onAsk: () => void }) {
  const { kicker, title, file, sections } = describe(structure, route, selected);
  return (
    <aside aria-label="Details" className={`${card} flex w-64 shrink-0 flex-col gap-3.5 overflow-y-auto p-4`}>
      <div>
        <div className="text-(length:--text-sm) font-medium text-fg-2">{kicker}</div>
        <h2 className="m-0 mt-0.5 truncate text-(length:--text-md) font-semibold">{title}</h2>
        {file && <div className={`${mono} break-all text-fg-2`}>{file}</div>}
      </div>
      {sections.map(([head, body]) => (
        <div key={head} className="border-t border-line pt-3">
          <div className="mb-1.5 font-semibold">{head}</div>
          <div className={`${mono} whitespace-pre-line leading-[1.7]`}>{body}</div>
        </div>
      ))}
      <div className="mt-auto flex flex-wrap gap-2">
        {file && <Button onPress={() => openFile(projectPath, file).catch(console.error)}>Open in editor</Button>}
        <Button variant="primary" onPress={onAsk}>
          {copied ? "Gekopieerd" : "Kopieer opdracht"}
        </Button>
      </div>
    </aside>
  );
}

// Collections that are already shown behind one of these API routes.
const viaApi = (s: Structure, apis: string[], slug: string) => apis.some((p) => s.routes.find((x) => x.kind === "api" && x.path === p)?.collections.includes(slug));

const withCollections = (s: Structure, path: string) => {
  const api = s.routes.find((x) => x.kind === "api" && x.path === path);
  return api?.collections.length ? `${path} → ${api.collections.join(", ")}` : path;
};

