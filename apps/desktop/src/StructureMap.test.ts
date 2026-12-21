import type { MapSection, PathEdge, Structure, StructureMap } from "@rigora/protocol";
import { describe, expect, it } from "vitest";
import { kindOf, laneY, mapLight, mapLines, mapPrompt, reachedBy } from "./StructureMap.tsx";

const e = (from: string, to: string, crosses = false): PathEdge => ({ from, to, crosses });
const reach = (edges: PathEdge[]) => {
  const to = [...new Set(edges.map((x) => x.to))];
  return { apis: to.filter((k) => k.startsWith("api:")).map((k) => k.slice(4)), collections: to.filter((k) => k.startsWith("col:")).map((k) => k.slice(4)) };
};
const section = (label: string, pages: string[], edges: PathEdge[]): MapSection => ({ key: `sec:${label}`, label, pages, edges, reaches: reach(edges) });
const mapOf = (sections: MapSection[], free: StructureMap["free"] = []): StructureMap => {
  const edges = [...sections.flatMap((s) => s.edges), ...free.flatMap((g) => g.edges)].filter((x, i, all) => all.findIndex((y) => y.from === x.from && y.to === x.to) === i);
  const keys = edges.flatMap((x) => [x.from, x.to]);
  return {
    sections,
    apis: [...new Set(keys.filter((k) => k.startsWith("api:")).map((k) => k.slice(4)))],
    collections: [...new Set(keys.filter((k) => k.startsWith("col:")).map((k) => k.slice(4)))],
    edges,
    free,
  };
};
const sorted = (s: Set<string>) => [...s].sort();

const map = mapOf([
  section("/", ["/"], []),
  section("/products", ["/products", "/products/[slug]", "/products/new"], [e("sec:/products", "api:/api/products"), e("sec:/products", "col:products"), e("api:/api/products", "col:products")]),
  section("/blog", ["/blog/[slug]"], [e("sec:/blog", "col:posts")]),
]);
const structure = {
  routes: [{ kind: "api", path: "/api/orders", file: "app/api/orders/route.ts", methods: ["GET", "POST"] }],
  components: [],
  collections: [{ slug: "posts", file: "collections/Posts.ts", fields: [] }],
} as unknown as Structure;

describe("map lighting", () => {
  // /a GETs /api/orders, whose GET reads products; /b POSTs it, whose POST writes orders.
  const ab = mapOf([
    section("/a", ["/a"], [e("sec:/a", "api:/api/orders", true), e("api:/api/orders", "col:products")]),
    section("/b", ["/b"], [e("sec:/b", "api:/api/orders", true), e("api:/api/orders", "col:orders")]),
  ]);

  it("lights only a section's own lines, never what another section's handler reaches", () => {
    const lit = mapLight(ab, "sec:/a")!;
    expect(sorted(lit.nodes)).toEqual(["api:/api/orders", "col:products", "sec:/a"]);
    expect(lit.edges.has("api:/api/orders>col:orders")).toBe(false);
  });

  it("lights and lists only the sections whose own lines reach a collection", () => {
    const lit = mapLight(ab, "col:orders")!;
    expect(sorted(lit.nodes)).toEqual(["api:/api/orders", "col:orders", "sec:/b"]);
    expect(sorted(lit.edges)).toEqual(["api:/api/orders>col:orders", "sec:/b>api:/api/orders"]);
    expect(reachedBy(ab, "col:orders").map((s) => s.label)).toEqual(["/b"]);
    expect(reachedBy(ab, "api:/api/orders").map((s) => s.label)).toEqual(["/a", "/b"]);
  });

  it("follows a chain of API routes", () => {
    const chain = mapOf([section("/c", ["/c"], [e("sec:/c", "api:/api/x", true), e("api:/api/x", "api:/api/y"), e("api:/api/y", "col:z")]), section("/d", ["/d"], [e("sec:/d", "api:/api/y")])]);
    expect(sorted(mapLight(chain, "col:z")!.edges)).toEqual(["api:/api/x>api:/api/y", "api:/api/y>col:z", "sec:/c>api:/api/x"]);
    expect(sorted(mapLight(chain, "col:z")!.nodes)).toEqual(["api:/api/x", "api:/api/y", "col:z", "sec:/c"]);
    expect(reachedBy(chain, "col:z").map((s) => s.label)).toEqual(["/c"]); // /d's own lines stop at /api/y
    expect(sorted(mapLight(chain, "sec:/c")!.nodes)).toEqual(["api:/api/x", "api:/api/y", "col:z", "sec:/c"]);
  });

  it("lights an API route no page calls that reads the collection", () => {
    const free = mapOf([section("/a", ["/a"], [e("sec:/a", "col:posts")])], [{ from: "api:/api/cron", edges: [e("api:/api/cron", "col:posts")] }]);
    const lit = mapLight(free, "col:posts")!;
    expect(sorted(lit.nodes)).toEqual(["api:/api/cron", "col:posts", "sec:/a"]);
    expect(reachedBy(free, "col:posts").map((s) => s.label)).toEqual(["/a"]);
  });

  it("walks each handler no page calls on its own", () => {
    // The GET of /api/p (no page calls it) fetches /api/q, whose GET reads r; the DELETE of /api/q (no page calls it)
    // reads qq. Selecting qq must not light /api/p.
    const groups = mapOf(
      [],
      [
        { from: "api:/api/p", edges: [e("api:/api/p", "api:/api/q"), e("api:/api/q", "col:r")] },
        { from: "api:/api/q", edges: [e("api:/api/q", "col:qq")] },
      ],
    );
    expect(sorted(mapLight(groups, "col:qq")!.nodes)).toEqual(["api:/api/q", "col:qq"]);
    expect(sorted(mapLight(groups, "col:r")!.nodes)).toEqual(["api:/api/p", "api:/api/q", "col:r"]);
  });

  it("follows a free line into a line a section owns", () => {
    // The DELETE of /api/k (no page calls it) fetches /api/y2; a page calls the GET of /api/y2, which reads z.
    const owned = mapOf(
      [section("/s", ["/s"], [e("sec:/s", "api:/api/y2"), e("api:/api/y2", "col:z")])],
      [{ from: "api:/api/k", edges: [e("api:/api/k", "api:/api/y2"), e("api:/api/y2", "col:z")] }],
    );
    expect(sorted(mapLight(owned, "col:z")!.nodes)).toEqual(["api:/api/k", "api:/api/y2", "col:z", "sec:/s"]);
    expect(reachedBy(owned, "col:z").map((s) => s.label)).toEqual(["/s"]);
  });

  it("lights nothing without a selection", () => expect(mapLight(map, undefined)).toBeUndefined());

  it("knows which column draws a key", () => {
    expect(kindOf(map, "sec:/blog")).toBe("sec");
    expect(kindOf(map, "api:/api/products")).toBe("api");
    expect(kindOf(map, "col:posts")).toBe("col");
    expect(kindOf(map, "col:/api/products")).toBeUndefined();
    expect(kindOf(map, "sec:/gone")).toBeUndefined();
  });
});

describe("a line across the API routes column", () => {
  it("keeps its height between nodes and moves into the nearest gap on a node", () => {
    expect(laneY(40, [100, 180])).toBe(40);
    expect(laneY(124, [100, 180])).toBe(164); // the middle of a node goes below it
    expect(laneY(104, [100, 180])).toBe(84); // its top half goes above it
  });
});

describe("copy prompt on the map", () => {
  it("has one line per section, in the words of rigora_get_structure", () => {
    expect(mapLines(map)).toEqual(["/ (1 page) · no data", "/products (3 pages) · API routes: /api/products · collections: products", "/blog (1 page) · collections: posts"]);
  });

  it("copies the whole map, a section with its pages, or the sections reaching a node", () => {
    expect(mapPrompt("shop", map, structure).split("\n")).toEqual([
      "Map of shop: its sections, and the API routes and collections they reach.",
      "/ (1 page) · no data",
      "/products (3 pages) · API routes: /api/products · collections: products",
      "/blog (1 page) · collections: posts",
      "Use rigora_get_structure for the rest of the structure. What I want to change:",
    ]);
    expect(mapPrompt("shop", map, structure, "sec:/blog")).toContain("Section /blog in shop.\n/blog (1 page) · collections: posts\nPages:\n/blog/[slug]");
    expect(mapPrompt("shop", map, structure, "col:posts")).toContain("Payload collection posts in shop (collections/Posts.ts).\nReached by:\n/blog (1 page)");
  });

  it("copies the whole map for a selection that is gone after a save, as Details shows none", () => {
    expect(mapPrompt("shop", map, structure, "sec:/gone")).toBe(mapPrompt("shop", map, structure));
    expect(mapPrompt("shop", map, structure, "col:gone")).toBe(mapPrompt("shop", map, structure));
  });
});
