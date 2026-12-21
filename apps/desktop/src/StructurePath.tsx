import type { DataPath, PathEdge, PathGap, PathHop, Structure, StructureRoute } from "@rigora/protocol";
import { ErrorLine } from "@rigora/ui";
import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { call } from "./sidecar.ts";

// Plan 0067: data paths on Structure. The graph's real lines, a lit path with its hops, Not traced and Where used.

export type GraphData = { edges: PathEdge[]; reaches: { apis: string[]; collections: string[] }; gaps: PathGap[] };
export type PathsData = { paths: DataPath[]; more: boolean; gaps: PathGap[] };
export type Upstream = { upstream: { route: string; path: DataPath }[] };
export type Loaded<T> = { state: "loading" } | { state: "ready"; data: T } | { state: "error"; message: string };

const mono = "font-(family-name:--font-mono) text-(length:--text-sm)";

// A collection or API route node is a path's target; the route itself is not.
const targetOf = (key: string) => (key.startsWith("col:") || key.startsWith("api:") ? key.slice(4) : undefined);

// One answer per key. A new answer for the same key (after an index update) replaces the old one only when it is
// in, so the screen never blinks; a new key starts as loading.
export function useLoad<T>(key: string | undefined, fetch: () => Promise<T | null>, version: unknown): Loaded<T> | undefined {
  const [load, setLoad] = useState<{ key: string; load: Loaded<T> }>();
  useEffect(() => {
    if (!key) return;
    let live = true;
    fetch().then(
      (data) => live && data && setLoad({ key, load: { state: "ready", data } }),
      (e) => live && setLoad({ key, load: { state: "error", message: (e as Error).message } }),
    );
    return () => void (live = false);
  }, [key, version]);
  return !key ? undefined : load?.key === key ? load.load : { state: "loading" };
}

// The graph of a route: its edges, what it reaches and its gaps. `version` (the structure) asks again after every
// index update.
export const useGraph = (structure: Structure | undefined, route: StructureRoute | undefined) =>
  useLoad<GraphData>(structure && route && `${route.kind}:${route.path}`, () => call("structure.graph", { route: route!.path }), structure);

// The paths from the route to the selected collection or API route, and where that node is used.
export function usePaths(structure: Structure | undefined, route: StructureRoute | undefined, current: string | undefined) {
  const target = route && current && current !== `${route.kind}:${route.path}` ? targetOf(current) : undefined;
  const lit = useLoad<PathsData>(structure && route && target && `${route.path}>${target}`, () => call("structure.paths", { route: route!.path, target }), structure);
  const used = useLoad<Upstream>(structure && target, () => call("structure.paths", { collection: target }), structure);
  return { lit, used, target };
}

// Layout of the three fixed columns (decision 0008), shared by the page graph and the map.
export const COLS = { X: [12, 226, 440], W: 170, WIDTH: 630, H: 48, PITCH: 80, TOP: 51 } as const;

// One node of the graph or the map. `ring`: on a lit path or chain.
export function NodeButton({ label, sub, mono, strong, selected, ring, style, node, onPress }: { label: string; sub: string; mono?: boolean; strong?: boolean; selected: boolean; ring: boolean; style: CSSProperties; node?: string; onPress: () => void }) {
  return (
    <button
      data-node={node}
      onClick={onPress}
      aria-pressed={selected}
      className={`absolute box-border overflow-hidden rounded-[9px] bg-bg px-[11px] py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${strong ? "border-[1.5px] border-fg" : "border border-line"} ${ring ? "shadow-[0_0_0_1.5px_var(--text-2)]" : ""}`}
      style={{ width: COLS.W, height: COLS.H, ...style }}
    >
      <div className={`truncate ${mono ? "font-(family-name:--font-mono) " : ""}${selected || strong ? "font-semibold" : "font-medium"}`}>{label}</div>
      <div className="truncate text-(length:--text-xs) text-fg-2">{sub}</div>
    </button>
  );
}

// A line of the graph or the map: lit lines dark, the rest grey; dashed where the browser calls the server.
export const edgeStroke = (dark: boolean, crosses: boolean) => ({
  stroke: dark ? "var(--text)" : "var(--text-3)",
  strokeOpacity: dark ? 1 : 0.6,
  strokeDasharray: crosses ? "5 4" : undefined,
});

// Every line on some route from the page to the target: `from` is reachable from the page and the target from `to`.
// Worked out on the graph's own edges, so the lines are complete even when the hop list stops at 6 paths.
export function lightTo(edges: PathEdge[], start: string, target: string): { nodes: Set<string>; edges: Set<string> } {
  const walk = (from: string, next: (e: PathEdge) => [string, string]) => {
    const seen = new Set([from]);
    const queue = [from];
    for (const id of queue)
      for (const e of edges) {
        const [a, b] = next(e);
        if (a === id && !seen.has(b)) seen.add(b), queue.push(b);
      }
    return seen;
  };
  const ahead = walk(start, (e) => [e.from, e.to]);
  const behind = walk(target, (e) => [e.to, e.from]);
  const lit = edges.filter((e) => ahead.has(e.from) && behind.has(e.to));
  return { nodes: new Set([...lit.flatMap((e) => [e.from, e.to]), target]), edges: new Set(lit.map((e) => `${e.from}>${e.to}`)) };
}

function Section({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <div className="border-t border-line pt-3">
      <div className="mb-1.5 font-semibold">{head}</div>
      {children}
    </div>
  );
}

const Skeleton = () => (
  <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-2 py-1">
    <span className="h-2.5 w-3/4 animate-pulse rounded bg-surface-hover" />
    <span className="h-2.5 w-1/2 animate-pulse rounded bg-surface-hover" />
  </div>
);

function Line({ file, line, onOpen }: { file: string; line: number; onOpen: (file: string, line: number) => void }) {
  return (
    <button
      onClick={() => onOpen(file, line)}
      aria-label={`Open ${file} at line ${line} in the editor`}
      title="Open in editor"
      className={`${mono} block text-left [overflow-wrap:anywhere] text-fg-2 outline-none hover:text-fg hover:underline focus-visible:text-fg focus-visible:underline`}
    >
      {file.split("/").map((segment, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <>
              /<wbr />
            </>
          )}
          {segment}
        </Fragment>
      ))}
      :{line}
    </button>
  );
}

const sideOf = (hop: PathHop) => [hop.crosses ? "browser to server" : hop.side, hop.inBrowser && "runs in the browser"].filter(Boolean).join(" · ");

// One path, hop by hop: where it goes, on which side it runs, and the line it is written on. `⇢` marks the crossing
// from the browser to the server, so it never depends on colour.
function Hops({ path, onOpen }: { path: DataPath; onOpen: (file: string, line: number) => void }) {
  return (
    <ol className="m-0 list-none p-0">
      <li className={`${mono} font-semibold break-all`}>{path.route}</li>
      {path.hops.map((hop, i) => (
        <li key={i} className="mt-1.5 grid grid-cols-[16px_minmax(0,1fr)]">
          <span aria-label={hop.crosses ? "crosses to the server" : undefined} className={hop.crosses ? "text-(length:--text-md) leading-[1.2] font-semibold" : `${mono} text-fg-2`}>
            {hop.crosses ? "⇢" : "→"}
          </span>
          <span className={`${mono} break-all font-medium`}>
            {hop.kind === "fetch" && hop.method ? `${hop.method} ` : ""}
            {hop.name}
          </span>
          <span className="col-start-2 text-(length:--text-sm) text-fg-2">{sideOf(hop)}</span>
          <span className="col-start-2">
            <Line file={hop.file} line={hop.line} onOpen={onOpen} />
          </span>
        </li>
      ))}
    </ol>
  );
}

const gapKind = { "fetch-url": "URL not read", "deep-helper": "helper of a helper", "deep-component": "component too deep" } as const;

function Gaps({ gaps, onOpen }: { gaps: PathGap[]; onOpen: (file: string, line: number) => void }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {gaps.map((g, i) => (
        <li key={i}>
          <div className={`${mono} break-all`}>{g.detail}</div>
          <div className="text-(length:--text-sm) text-fg-2">{gapKind[g.kind]}</div>
          <Line file={g.file} line={g.line} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}

// Details of a page: what the index sees but cannot follow, only when there is any.
export function NotTraced({ graph, onOpen }: { graph: Loaded<GraphData> | undefined; onOpen: (file: string, line: number) => void }) {
  if (graph?.state === "error") return <ErrorLine className="border-t border-line pt-3">{graph.message}</ErrorLine>;
  if (graph?.state !== "ready" || !graph.data.gaps.length) return null;
  return (
    <Section head="Not traced">
      <Gaps gaps={graph.data.gaps} onOpen={onOpen} />
    </Section>
  );
}

// Details of a collection or API route on a page's graph: every path from the page to it.
export function LitPaths({ route, target, lit, onOpen }: { route: string; target: string; lit: Loaded<PathsData>; onOpen: (file: string, line: number) => void }) {
  if (lit.state === "error") return <ErrorLine className="border-t border-line pt-3">{lit.message}</ErrorLine>;
  if (lit.state === "loading")
    return (
      <Section head="Path">
        <Skeleton />
      </Section>
    );
  const { paths, more, gaps } = lit.data;
  if (!paths.length)
    return (
      <Section head={<span className="break-all">{`No path from ${route} to ${target}`}</span>}>
        {gaps.length > 0 && <Gaps gaps={gaps} onOpen={onOpen} />}
      </Section>
    );
  return (
    <Section head={paths.length === 1 ? "Path" : `${paths.length} paths`}>
      <div className="flex flex-col gap-3">
        {paths.map((p, i) => (
          <div key={i} className={i ? "border-t border-dashed border-line pt-3" : ""}>
            <Hops path={p} onOpen={onOpen} />
          </div>
        ))}
        {more && <div className="text-(length:--text-sm) text-fg-2">More paths exist.</div>}
      </div>
    </Section>
  );
}

// Details of a collection or API route: the pages (and API routes) that reach it. Choosing one opens it with the path lit.
export function WhereUsed({ used, current, onChoose }: { used: Loaded<Upstream>; current: string; onChoose: (route: string) => void }) {
  if (used.state === "error") return <ErrorLine className="border-t border-line pt-3">{used.message}</ErrorLine>;
  return (
    <Section head="Where used">
      {used.state === "loading" ? (
        <Skeleton />
      ) : !used.data.upstream.length ? (
        <div className={mono}>none</div>
      ) : (
        <ul className="m-0 list-none p-0">
          {used.data.upstream.map((u) => (
            <li key={u.route}>
              <button
                onClick={() => onChoose(u.route)}
                aria-current={u.route === current ? "true" : undefined}
                className={`${mono} -mx-1.5 block w-[calc(100%+12px)] rounded-(--radius-sm) px-1.5 py-0.5 text-left leading-[1.7] break-all outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent-4 ${u.route === current ? "font-semibold" : ""}`}
              >
                {u.route}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
