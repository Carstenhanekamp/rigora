import type { DataPath, MapSection, PathGap } from "@rigora/protocol";

// Plan 0067: a data path on one line, in the same words in the MCP answer and the app. Browser-safe: no Node imports.
//
//   /products/[slug] → ProductCard (client) ⇢ /api/orders → orders
//
// `→` is a hop, `⇢` a hop that crosses from the browser to the server (a fetch or server action made from client
// code). The side is written only where it changes: `(client)` after the hop where the path enters client code,
// `(server)` after a hop that comes back to the server without crossing (a crossing already says so). The path
// starts on the server, as a page does. A hop into Payload from client code says `(runs in the browser)`.
// With `lines`, each hop is followed by the file and line it is written on.
export function formatPath(path: DataPath, options: { lines?: boolean } = {}): string {
  let side = "server";
  let out = path.route;
  for (const hop of path.hops) {
    const marks: string[] = [];
    if (hop.side !== side && !(hop.crosses && hop.side === "server")) marks.push(hop.side);
    if (hop.inBrowser) marks.push("runs in the browser");
    side = hop.side;
    out += `${hop.crosses ? " ⇢ " : " → "}${hop.name}${marks.length ? ` (${marks.join(", ")})` : ""}${options.lines ? ` ${hop.file}:${hop.line}` : ""}`;
  }
  return out;
}

// What Rigora cannot follow on a page, one line each.
export const formatGap = (gap: PathGap) => `Not traced: ${gap.detail}, ${gap.file}:${gap.line}`;

// Plan 0067, part B: a section of the map on one line, in the same words in the MCP answer and the app. Its
// collections include those behind its API routes; crossings are left to the route and path answers.
//
//   /shop (1 page) · API routes: /api/orders · collections: carts, orders
export function formatMapSection(s: MapSection): string {
  const groups = [
    ...(s.reaches.apis.length ? [`API routes: ${s.reaches.apis.join(", ")}`] : []),
    ...(s.reaches.collections.length ? [`collections: ${s.reaches.collections.join(", ")}`] : []),
  ];
  return [`${s.label} (${s.pages.length} page${s.pages.length === 1 ? "" : "s"})`, ...(groups.length ? groups : ["no data"])].join(" · ");
}
