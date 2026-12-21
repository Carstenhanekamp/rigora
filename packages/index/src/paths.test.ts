import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { IndexedFile } from "@rigora/protocol";
import { buildStructure, dataGraph, matchesRoute, parseFile, ProjectIndex, sectionOf } from "./index.ts";
import { apiFor } from "./resolve.ts";

const fixtures = join(import.meta.dirname, "..", "..", "..", "fixtures");
const cache = mkdtempSync(join(tmpdir(), "rigora-paths-"));
const open = async (name: string) => {
  const index = new ProjectIndex(join(fixtures, name), cache);
  await index.update();
  index.close();
  return index;
};
const brief = (hops: { kind: string; name: string }[]) => hops.map((h) => `${h.kind} ${h.name}`);
let shop: ProjectIndex;
let app: ProjectIndex;
beforeAll(async () => {
  [shop, app] = [await open("example-shop"), await open("data-paths")];
});
afterAll(() => rmSync(cache, { recursive: true, force: true }));

describe("parseFile for data paths (plan 0067)", () => {
  it("reads methods, template URLs, lines and unreadable URLs", () => {
    const file = parseFile(
      "c.tsx",
      'import { a } from "./a";\nfetch(`/api/products/${id}?x=${y}`);\nfetch("/api/orders", { method: "post" });\nfetch(`${origin}/api/me`);\nfetch(url); fetch(`${base}`);\nfetch("/api/items/" + id + ".json");\npayload.find({ collection: "posts" });',
    );
    expect(file.requests).toEqual([
      { url: "/api/products/*?x=*", method: "GET", line: 2 },
      { url: "/api/orders", method: "POST", line: 3 },
      { url: "/api/me", method: "GET", line: 4 },
      { url: "/api/items/*", method: "GET", line: 6 },
    ]);
    expect(file.fetches).toEqual(["/api/products/*?x=*", "/api/orders", "/api/me", "/api/items/*"]);
    expect(file.gaps).toEqual([
      { kind: "fetch-url", line: 5, detail: "url" },
      { kind: "fetch-url", line: 5, detail: "`${base}`" },
    ]);
    expect(file.where).toMatchObject({ "import:./a": 1, "fetch:POST /api/orders": 3, "collection:posts": 7 });
  });

  it("reads server actions, re-exports and the imports each export uses", () => {
    expect(parseFile("a.ts", '"use server";\nexport async function save() {}').server).toBe(true);
    const inline = parseFile("b.ts", 'export async function save() { "use server"; }\nexport const keep = async () => { "use server"; };\nexport function plain() {}');
    expect([inline.server, inline.actions]).toEqual([undefined, ["save", "keep"]]);
    const barrel = parseFile("index.ts", 'export { A } from "./A";\nexport { default as B } from "./B";\nexport * from "./C";');
    expect(barrel.imports).toEqual(["./A", "./B", "./C"]);
    expect(barrel.named).toEqual({ "./A": ["A"], "./B": ["default"], "./C": ["*"] });
    expect(barrel.reexports).toEqual([
      { from: "./A", name: "A", as: "A" },
      { from: "./B", name: "default", as: "B" },
      { from: "./C", name: "*", as: "*" },
    ]);
    const route = parseFile("route.ts", 'import { getProduct as get } from "@/lib/shop";\nimport config from "@/payload.config";\nexport async function GET() { return get(config); }\nexport async function POST() { return 1; }');
    expect(route.byExport).toEqual({ GET: { fetches: [], collectionRefs: [], imports: { "@/lib/shop": ["getProduct"], "@/payload.config": ["default"] } } });
  });
});

describe("route matching", () => {
  const r = (path: string, file = `app${path}/route.ts`) => ({ path, kind: "api" as const, file });
  const handlers = [r("/api/orders"), r("/api/search"), r("/api/posts/[id]"), r("/api/posts/featured"), r("/api/[...slug]", "app/(payload)/api/[...slug]/route.ts")];

  it("treats `*` as any one segment and picks the most specific route", () => {
    expect(matchesRoute("/api/posts/*", "/api/posts/featured")).toBe(true);
    expect(matchesRoute("/api/*", "/api/posts/[id]")).toBe(false);
    expect(apiFor("/api/posts/*", handlers)).toEqual({ route: r("/api/posts/[id]") }); // a variable is a param
    expect(apiFor("/api/posts/featured", handlers)).toEqual({ route: r("/api/posts/featured") });
    expect(apiFor("/api/*", handlers)).toEqual({ tied: ["/api/orders", "/api/search"] });
  });

  it("gives Payload's REST catch-all only what no other route takes", () => {
    expect(apiFor("/api/tags/12", handlers)).toMatchObject({ route: { path: "/api/[...slug]" }, slug: "tags" });
    expect(apiFor("/api/globals/nav", handlers)).toMatchObject({ slug: "nav" });
    expect(apiFor("/api/orders", handlers)).toEqual({ route: r("/api/orders") });
  });
});

describe("data paths in the example shop", () => {
  it("gives the hops from /products/[slug] to products with their lines", () => {
    expect(shop.paths({ route: "/products/[slug]", target: "products" })).toEqual({
      paths: [
        {
          route: "/products/[slug]",
          target: "products",
          hops: [
            { kind: "helper", to: "lib/shop.ts", name: "getProduct", file: "app/(shop)/products/[slug]/page.tsx", line: 2, side: "server" },
            { kind: "collection", to: "products", name: "products", file: "lib/shop.ts", line: 6, side: "server" },
          ],
        },
      ],
      more: false,
      gaps: [],
    });
  });

  it("lets a POST claim only what its handler reads", () => {
    expect(shop.paths({ route: "/products/[slug]", target: "orders" }).paths).toEqual([]);
    const [toApi] = shop.paths({ route: "/products/[slug]", target: "/api/orders" }).paths;
    expect(toApi.hops.map((h) => [h.kind, h.name, h.side, h.crosses, h.method])).toEqual([
      ["import", "ProductCard", "client", undefined, undefined],
      ["fetch", "/api/orders", "server", true, "POST"],
    ]);
    expect(shop.graph("/products/[slug]").edges).toEqual([
      { from: "page:/products/[slug]", to: "c:components/ProductCard.tsx#ProductCard", crosses: false },
      { from: "page:/products/[slug]", to: "col:products", crosses: false },
      { from: "page:/products/[slug]", to: "c:components/Nav.tsx#Nav", crosses: false },
      { from: "c:components/ProductCard.tsx#ProductCard", to: "api:/api/orders", crosses: true },
    ]);
  });
});

describe("data paths", () => {
  it("follows barrels, helper barrels and route handlers through their helpers", () => {
    const blog = app.structure().routes.find((r) => r.path === "/blog")!;
    expect(blog.components).toEqual(["components/Footer.tsx#Footer", "components/PostList.tsx#PostList", "components/PostLikes.tsx#PostLikes", "components/Header.tsx#Header"]);
    expect([blog.apis, blog.collections]).toEqual([["/api/posts/[id]"], ["posts"]]);
    const paths = app.paths({ route: "/blog", target: "posts" }).paths.map((p) => brief(p.hops));
    expect(paths).toEqual([
      ["import PostList", "helper getPosts", "collection posts"],
      ["import PostLikes", "fetch /api/posts/[id]", "helper getPost", "collection posts"],
    ]);
    const [, viaApi] = app.paths({ route: "/blog", target: "posts" }).paths;
    expect(viaApi.hops.map((h) => `${h.file}:${h.line}`)).toEqual(["app/blog/page.tsx:2", "components/PostLikes.tsx:4", "app/api/posts/[id]/route.ts:1", "lib/posts.ts:8"]);
    expect(app.structure().components.find((c) => c.name === "Header")!.usedIn).toEqual(["/", "/blog", "/deep", "/many", "/shop"]);
  });

  it("reports a helper of a helper only when it has data below", () => {
    expect(app.paths({ route: "/blog", target: "posts" }).gaps).toEqual([{ kind: "deep-helper", file: "lib/featured.ts", line: 1, detail: "getPosts in lib/posts.ts" }]);
    expect(app.structure().routes.find((r) => r.path === "/api/posts/featured")!.collections).toEqual([]);
  });

  it("knows the sides: crossings, server actions and Payload in the browser", () => {
    const one = (target: string) => app.paths({ route: "/shop", target }).paths.map((p) => p.hops.map((h) => [h.kind, h.name, h.side, `${h.file}:${h.line}`, h.crosses ? "crosses" : h.inBrowser ? "in browser" : ""].join(" ")));
    expect(one("orders")).toEqual([["import OrderButton client app/shop/page.tsx:3 ", "fetch /api/orders server components/OrderButton.tsx:4 crosses", "collection orders server app/api/orders/route.ts:9 "]]);
    expect(one("subscribers")).toEqual([["import Subscribe client app/shop/page.tsx:4 ", "action subscribe server components/Subscribe.tsx:3 crosses", "collection subscribers server app/actions.ts:6 "]]);
    expect(one("feedback")).toEqual([["import Subscribe client app/shop/page.tsx:4 ", "action sendFeedback server components/Subscribe.tsx:4 crosses", "collection feedback server lib/inline.ts:5 "]]);
    expect(one("carts")).toEqual([["import CartBadge client app/shop/page.tsx:1 ", "helper countCart client components/CartBadge.tsx:3 in browser", "collection carts client lib/cart.ts:4 "]]);
    expect(one("tags")[0][1]).toBe("fetch Payload REST: tags server components/Lookup.tsx:5 crosses");
    // The POST reaches orders only, not the products its GET reads.
    expect(app.graph("/shop").reaches).toEqual({ apis: ["/api/[...slug]", "/api/orders"], collections: ["carts", "subscribers", "feedback", "tags", "orders"] }); // through an API route last
  });

  it("lists what it cannot follow as gaps", () => {
    expect(app.paths({ route: "/shop", target: "orders" }).gaps).toEqual([
      { kind: "fetch-url", file: "components/Lookup.tsx", line: 4, detail: "/api/* matches /api/orders, /api/search" },
      { kind: "fetch-url", file: "components/Lookup.tsx", line: 6, detail: "url" },
      { kind: "fetch-url", file: "components/Lookup.tsx", line: 7, detail: "https://example.com/feed" },
    ]);
  });

  it("follows components 4 levels deep along data, survives cycles and reports deeper ones", () => {
    const deep = app.paths({ route: "/deep", target: "metrics" }).paths;
    expect(deep.map((p) => brief(p.hops))).toEqual([["import L1", "import M2", "import M3", "collection metrics"]]);
    expect(brief(app.paths({ route: "/deep", target: "cycles" }).paths[0].hops)).toEqual(["import CycleA", "import CycleB", "collection cycles"]);
    expect(app.paths({ route: "/deep", target: "logs" })).toEqual({
      paths: [],
      more: false,
      gaps: [{ kind: "deep-component", file: "components/deep/L4.tsx", line: 1, detail: "L5 (components/deep/L5.tsx)" }],
    });
    expect(app.structure().routes.find((r) => r.path === "/deep")!.collections).toEqual(["cycles", "metrics"]);
  });

  it("stops after 6 paths, shortest first, the page's own data first", () => {
    const many = app.paths({ route: "/many", target: "products" });
    expect(many.more).toBe(true);
    expect(many.paths.map((p) => brief(p.hops))).toEqual([
      ["helper getProducts", "collection products"],
      ["import P1", "collection products"],
      ["import P2", "collection products"],
      ["import P3", "collection products"],
      ["import P4", "collection products"],
      ["import P5", "helper getProducts", "collection products"],
    ]);
  });

  it("finds every page and API route upstream of a collection or API route", () => {
    expect(app.paths({ collection: "posts" }).upstream.map((u) => [u.route, brief(u.path.hops)])).toEqual([
      ["/api/posts/[id]", ["helper getPost", "collection posts"]],
      ["/api/search", ["helper getPosts", "collection posts"]],
      ["/blog", ["import PostList", "helper getPosts", "collection posts"]],
    ]);
    expect(app.paths({ collection: "/api/orders" }).upstream.map((u) => u.route)).toEqual(["/shop"]);
    expect(app.gaps("/deep")).toEqual(app.paths({ route: "/deep", target: "logs" }).gaps);
  });

  it("folds the hop graph onto the drawn nodes", () => {
    const edges = app.graph("/shop").edges;
    const edge = (from: string, to: string) => edges.find((e) => e.from === from && e.to === to);
    expect(edge("c:components/OrderButton.tsx#OrderButton", "api:/api/orders")).toEqual({ from: "c:components/OrderButton.tsx#OrderButton", to: "api:/api/orders", crosses: true });
    expect(edge("api:/api/orders", "col:orders")?.crosses).toBe(false);
    expect(edge("api:/api/orders", "col:products")).toBeUndefined();
    expect(edge("c:components/Subscribe.tsx#Subscribe", "col:subscribers")?.crosses).toBe(true); // through a hidden server action
    expect(edge("c:components/CartBadge.tsx#CartBadge", "col:carts")?.crosses).toBe(false); // in the browser, no crossing
    expect(edge("page:/shop", "c:components/Header.tsx#Header")).toBeDefined(); // through the hidden layout
    expect(app.graph("/deep").edges.filter((e) => e.from === "c:components/deep/L1.tsx#L1")).toEqual([{ from: "c:components/deep/L1.tsx#L1", to: "col:metrics", crosses: false }]);
    expect(app.graph("/nope")).toEqual({ edges: [], reaches: { apis: [], collections: [] } });
  });

  it("passes two functions of one helper file on one path", () => {
    const graph = dataGraph([
      parseFile("lib/posts.ts", 'export async function loadPosts() { return fetch("/api/posts"); }\nexport async function getPosts() { return payload.find({ collection: "posts" }); }'),
      parseFile("app/api/posts/route.ts", 'import { getPosts } from "../../../lib/posts";\nexport async function GET() { return Response.json(await getPosts()); }'),
      parseFile("components/List.tsx", '"use client";\nimport { loadPosts } from "../lib/posts";\nexport function List() { loadPosts(); return <ul />; }'),
      parseFile("app/blog/page.tsx", 'import { List } from "../../components/List";\nexport default function P() { return <List />; }'),
    ]);
    expect(graph.pathsBetween("/blog", "posts").paths.map((p) => brief(p.hops))).toEqual([["import List", "helper loadPosts", "fetch /api/posts", "helper getPosts", "collection posts"]]);
    expect(graph.reaches(graph.findRoute("/blog")!)).toEqual({ apis: ["/api/posts"], collections: ["posts"] });
    expect(graph.upstream("posts").map((u) => u.route)).toEqual(["/api/posts", "/blog"]);
  });

  it("reaches only what a path of at most 8 hops reaches", () => {
    const chain = ["C1", "C2", "C3", "C4"].map((n, i, all) => parseFile(`components/${n}.tsx`, all[i + 1] ? `import { ${all[i + 1]} } from "./${all[i + 1]}";\nexport function ${n}() { return <${all[i + 1]} />; }` : `import { load } from "../lib/a";\nexport function ${n}() { load(); return <i />; }`));
    const graph = dataGraph([
      ...chain,
      parseFile("lib/a.ts", 'export const load = () => fetch("/api/a");'),
      parseFile("lib/b.ts", 'export const next = () => fetch("/api/b");'),
      parseFile("lib/c.ts", 'export const read = () => payload.find({ collection: "far" });'),
      parseFile("app/api/a/route.ts", 'import { next } from "../../../lib/b";\nexport function GET() { return next(); }'),
      parseFile("app/api/b/route.ts", 'import { read } from "../../../lib/c";\nexport function GET() { return read(); }'),
      parseFile("app/page.tsx", 'import { C1 } from "../components/C1";\nexport default function P() { return <C1 />; }'),
    ]);
    expect(graph.reaches(graph.findRoute("/")!)).toEqual({ apis: ["/api/a", "/api/b"], collections: [] }); // far is 10 hops away
    expect(graph.pathsBetween("/", "/api/b").paths[0].hops).toHaveLength(8);
    expect(graph.pathsBetween("/", "far").paths).toEqual([]);
    expect(graph.upstream("far").map((u) => u.route)).toEqual(["/api/a", "/api/b"]);
    expect(graph.graphEdges("/").some((e) => e.to === "col:far")).toBe(false);
  });

  it("does not take a barrel's other components as data, and follows components with only unreadable fetches", () => {
    const deep = (last: string) =>
      ["A", "B", "C", "D"].map((n, i, a) => parseFile(`components/${n}.tsx`, `import { ${a[i + 1] ?? "E"} } from "./${a[i + 1] ?? "E"}";\nexport function ${n}() { return <${a[i + 1] ?? "E"} />; }`)).concat(parseFile("components/E.tsx", last));
    const barrel = dataGraph([
      parseFile("components/ui/index.ts", 'export * from "./Icon";\nexport * from "./Newsletter";'),
      parseFile("components/ui/Icon.tsx", "export function Icon() { return <i />; }"),
      parseFile("components/ui/Newsletter.tsx", '"use client";\nexport function Newsletter() { fetch("/api/subscribe", { method: "POST" }); return <form />; }'),
      ...deep('import { Icon } from "./ui";\nexport function E() { return <Icon />; }'),
      parseFile("app/page.tsx", 'import { A } from "../components/A";\nexport default function P() { return <A />; }'),
    ]);
    expect(barrel.gapsOf("/")).toEqual([]);
    const unreadable = dataGraph([
      parseFile("components/A.tsx", 'import { B } from "./B";\nexport function A() { return <B />; }'),
      parseFile("components/B.tsx", 'export function B() { fetch(url); return <i />; }'),
      parseFile("app/page.tsx", 'import { A } from "../components/A";\nexport default function P() { return <A />; }'),
    ]);
    expect(unreadable.gapsOf("/")).toEqual([{ kind: "fetch-url", file: "components/B.tsx", line: 1, detail: "url" }]);
  });

  it("lists a page's own data before its layouts and components", () => {
    const s = buildStructure([
      parseFile("lib/posts.ts", 'export async function getPost(s: string) { return payload.find({ collection: "posts", where: { slug: s } }); }'),
      parseFile("components/Related.tsx", 'export async function Related() { await payload.find({ collection: "authors" }); return <div />; }'),
      parseFile("app/blog/[slug]/page.tsx", 'import { getPost } from "../../../lib/posts";\nimport { Related } from "../../../components/Related";\nexport default async function P() { await getPost("x"); return <Related />; }'),
    ]);
    expect(s.routes.find((r) => r.path === "/blog/[slug]")!.collections).toEqual(["posts", "authors"]); // findability takes the first
  });

  it("draws and connects only the components imported from a file, by their own code", () => {
    const files = [
      parseFile("app/api/orders/route.ts", 'export async function POST() { return payload.create({ collection: "orders" }); }'),
      parseFile("app/api/ping/route.ts", "export function GET() { return new Response(); }"),
      parseFile("components/Cards.tsx", '"use client";\nexport function ProductCard() { const order = () => fetch("/api/orders", { method: "POST" }); return <b onClick={order} />; }\nexport function BlogCard() { return <i />; }'),
      parseFile("components/Mod.tsx", 'fetch("/api/ping");\nexport function A() { return <i />; }\nexport function B() { return <u />; }'),
      parseFile("app/page.tsx", 'import { BlogCard, ProductCard } from "../components/Cards";\nimport { A } from "../components/Mod";\nexport default function P() { return <main><ProductCard /><BlogCard /><A /></main>; }'),
    ];
    const graph = dataGraph(files);
    const s = buildStructure(files);
    expect(s.routes.find((r) => r.path === "/")!.components).toEqual(["components/Cards.tsx#BlogCard", "components/Cards.tsx#ProductCard", "components/Mod.tsx#A"]);
    const edges = graph.graphEdges("/").filter((e) => !e.from.startsWith("page:"));
    expect(edges).toHaveLength(3);
    expect(edges).toEqual(expect.arrayContaining([
      { from: "c:components/Cards.tsx#ProductCard", to: "api:/api/orders", crosses: true },
      { from: "api:/api/orders", to: "col:orders", crosses: false },
      { from: "c:components/Mod.tsx#A", to: "api:/api/ping", crosses: false }, // module-level code counts for what is imported
    ]));
    expect(graph.pathsBetween("/", "/api/orders").paths.map((p) => brief(p.hops))).toEqual([["import ProductCard", "fetch /api/orders"]]);
    expect(s.components.find((c) => c.name === "BlogCard")!.apis).toEqual([]);
    expect(s.components.find((c) => c.name === "ProductCard")!.apis).toEqual(["/api/orders"]);
  });

  it("reports deep helpers in a cycle the same, whichever page is asked first", () => {
    const files = [
      parseFile("lib/a.ts", 'import { b } from "./b";\nimport { c } from "./c";\nexport function a() { b(); return c(); }'),
      parseFile("lib/b.ts", 'import { a } from "./a";\nexport function b() { return a(); }'),
      parseFile("lib/c.ts", 'export function c() { return payload.find({ collection: "x" }); }'),
      parseFile("lib/h1.ts", 'import { a } from "./a";\nexport function h1() { return a(); }'),
      parseFile("lib/h2.ts", 'import { b } from "./b";\nexport function h2() { return b(); }'),
      parseFile("app/one/page.tsx", 'import { h1 } from "../../lib/h1";\nexport default function P() { h1(); return null; }'),
      parseFile("app/two/page.tsx", 'import { h2 } from "../../lib/h2";\nexport default function P() { h2(); return null; }'),
    ];
    const ask = (order: string[]) => {
      const graph = dataGraph(files);
      return Object.fromEntries(order.map((r) => [r, graph.gapsOf(r)]));
    };
    const one = ask(["/one", "/two"]);
    expect(ask(["/two", "/one"])).toEqual(one);
    expect(one["/two"]).toEqual([{ kind: "deep-helper", file: "lib/h2.ts", line: 1, detail: "b in lib/b.ts" }]);
    expect(one["/one"]).toEqual([{ kind: "deep-helper", file: "lib/h1.ts", line: 1, detail: "a in lib/a.ts" }]);
  });

  it("stays fast on a barrel whose files import each other", () => {
    const n = 30;
    for (const named of [false, true]) {
      const files = [parseFile("lib/utils/index.ts", Array.from({ length: n }, (_, i) => `export * from "./u${i}";`).join("\n"))];
      for (let i = 0; i < n; i++) {
        const body = named
          ? `${Array.from({ length: n }, (_, j) => (j === i ? "" : `import { f${j} } from "./u${j}";`)).join("\n")}\nexport function f${i}(x: string) { ${Array.from({ length: n }, (_, j) => (j === i ? "" : `f${j}(x);`)).join(" ")} return x; }`
          : `import * as u from "./index";\nexport function f${i}(x: string) { return u.f${(i + 1) % n}(x); }`;
        files.push(parseFile(`lib/utils/u${i}.ts`, body));
      }
      files.push(parseFile("lib/data.ts", 'import { f0 } from "./utils";\nexport async function getX() { f0("a"); return payload.find({ collection: "x" }); }'));
      files.push(parseFile("app/page.tsx", 'import { getX } from "../lib/data";\nexport default async function P() { await getX(); return null; }'));
      const start = performance.now();
      expect(buildStructure(files).routes[0].collections).toEqual(["x"]);
      expect(performance.now() - start).toBeLessThan(500);
    }
  });

  it("stays fast on a project with many pages sharing components", () => {
    const files: IndexedFile[] = [parseFile("lib/data.ts", 'export const get = (c: string) => payload.find({ collection: "items" });')];
    for (let i = 0; i < 300; i++)
      files.push(parseFile(`components/C${i}.tsx`, `import { C${(i + 1) % 300} } from "./C${(i + 1) % 300}";\nimport { C${(i * 7) % 300} } from "./C${(i * 7) % 300}";\nimport { get } from "../lib/data";\nexport function C${i}() { get("x"); return <div><C${(i + 1) % 300} /></div>; }`));
    for (let i = 0; i < 200; i++) files.push(parseFile(`app/p${i}/page.tsx`, `import { C${i} } from "../../components/C${i}";\nimport { C${i + 50} } from "../../components/C${i + 50}";\nexport default function P() { return <C${i} />; }`));
    const start = performance.now();
    const graph = dataGraph(files);
    for (const route of graph.routes) graph.reaches(route), graph.graphEdges(route.path), graph.pathsBetween(route.path, "items"), graph.gapsOf(route.path);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe("the map (plan 0067, part B)", () => {
  const none = { edges: [], reaches: { apis: [], collections: [] } };
  it("groups pages into sections by their first static segment", () => {
    expect(["/", "/products", "/products/[slug]", "/[locale]/blog/[slug]", "/@modal/photos/[id]", "/(.)photos/[id]", "/[locale]", "/[...slug]"].map(sectionOf)).toEqual([
      "/", "/products", "/products", "/blog", "/photos", "/photos", "/", "/",
    ]);
    const page = (path: string, body = "export default function P() { return null; }") => parseFile(path, body);
    const graph = dataGraph([
      page("app/page.tsx"),
      page("app/(shop)/products/page.tsx"),
      page("app/(shop)/products/[slug]/page.tsx"),
      page("app/[locale]/blog/page.tsx"),
      page("app/[locale]/page.tsx"),
      page("app/@modal/photos/[id]/page.tsx"),
      page("app/(payload)/admin/[[...segments]]/page.tsx"),
      parseFile("app/(payload)/api/[...slug]/route.ts", "export const GET = () => null;"),
      parseFile("app/api/ping/route.ts", "export function GET() { return new Response(); }"),
    ]);
    expect(graph.map()).toEqual({
      sections: [
        { key: "sec:/", label: "/", pages: ["/", "/[locale]"], ...none },
        { key: "sec:/blog", label: "/blog", pages: ["/[locale]/blog"], ...none },
        { key: "sec:/photos", label: "/photos", pages: ["/@modal/photos/[id]"], ...none },
        { key: "sec:/products", label: "/products", pages: ["/products", "/products/[slug]"], ...none },
      ],
      apis: ["/api/ping"], // the (payload) REST route only when something reaches it
      collections: [],
      edges: [],
      free: [],
    });
    expect(graph.map()).toBe(graph.map()); // worked out once per index state
  });

  it("keeps each section's own lines: the handlers its pages call", () => {
    const graph = dataGraph([
      parseFile("lib/posts.ts", 'export async function getPosts() { return payload.find({ collection: "posts" }); }'),
      parseFile("app/api/orders/route.ts", 'export async function GET() { return payload.find({ collection: "products" }); }\nexport async function POST() { return payload.create({ collection: "orders" }); }'),
      parseFile("app/api/stats/route.ts", 'export async function GET() { return payload.find({ collection: "stats" }); }'),
      parseFile("components/Order.tsx", '"use client";\nexport function Order() { fetch("/api/orders", { method: "POST" }); return <b />; }'),
      parseFile("app/a/page.tsx", 'import { getPosts } from "../../lib/posts";\nexport default async function P() { await getPosts(); await fetch("/api/orders"); return null; }'),
      parseFile("app/b/page.tsx", 'import { Order } from "../../components/Order";\nexport default function P() { return <Order />; }'),
      parseFile("app/page.tsx", "export default function P() { return null; }"),
    ]);
    const m = graph.map();
    const [, a, b] = m.sections;
    expect(a.edges).toEqual([
      { from: "api:/api/orders", to: "col:products", crosses: false },
      { from: "sec:/a", to: "api:/api/orders", crosses: false },
      { from: "sec:/a", to: "col:posts", crosses: false },
    ]);
    expect(a.reaches).toEqual({ apis: ["/api/orders"], collections: ["posts", "products"] });
    expect(graph.reaches(graph.findRoute("/a")!)).toEqual({ apis: ["/api/orders"], collections: ["posts", "products"] });
    expect(b.edges).toEqual([
      { from: "api:/api/orders", to: "col:orders", crosses: false },
      { from: "sec:/b", to: "api:/api/orders", crosses: true },
    ]);
    expect(b.reaches).toEqual({ apis: ["/api/orders"], collections: ["orders"] });
    expect(m.edges).toEqual([
      { from: "api:/api/orders", to: "col:orders", crosses: false },
      { from: "api:/api/orders", to: "col:products", crosses: false },
      { from: "api:/api/stats", to: "col:stats", crosses: false }, // no page calls it: all its handlers
      { from: "sec:/a", to: "api:/api/orders", crosses: false },
      { from: "sec:/a", to: "col:posts", crosses: false },
      { from: "sec:/b", to: "api:/api/orders", crosses: true },
    ]);
    expect(m.collections).toEqual(["orders", "posts", "products", "stats"]);
  });

  it("draws an API route reached through another API route", () => {
    const graph = dataGraph([
      parseFile("lib/y.ts", 'export const loadY = () => fetch("/api/y");'),
      parseFile("app/api/x/route.ts", 'import { loadY } from "../../../lib/y";\nexport function GET() { return loadY(); }'),
      parseFile("app/api/y/route.ts", 'export function GET() { return payload.find({ collection: "ys" }); }'),
      parseFile("app/api/z/route.ts", 'export function GET() { return fetch("/api/y"); }'),
      parseFile("app/c/page.tsx", 'export default async function P() { await fetch("/api/x"); return null; }'),
    ]);
    const [c] = graph.map().sections;
    expect(c.edges).toEqual([
      { from: "api:/api/x", to: "api:/api/y", crosses: false },
      { from: "api:/api/y", to: "col:ys", crosses: false },
      { from: "sec:/c", to: "api:/api/x", crosses: false }, // a section's line stops at the first API route
    ]);
    expect(c.reaches).toEqual({ apis: ["/api/x", "/api/y"], collections: ["ys"] });
    expect(graph.map().edges.filter((e) => e.from === "api:/api/z")).toEqual([{ from: "api:/api/z", to: "api:/api/y", crosses: false }]); // no page calls /api/z
  });

  it("keeps the lines of handlers no page calls in a group per handler", () => {
    const graph = dataGraph([
      parseFile("app/api/q/route.ts", 'export function GET() { return payload.find({ collection: "r" }); }\nexport function DELETE() { return payload.delete({ collection: "qq" }); }'),
      parseFile("app/api/p/route.ts", 'export function GET() { return fetch("/api/q"); }'),
      parseFile("app/api/w/route.ts", 'export function GET() { return payload.find({ collection: "w1" }); }\nexport function POST() { return payload.create({ collection: "w2" }); }'),
      parseFile("app/s/page.tsx", 'export default async function P() { await fetch("/api/q"); await fetch("/api/w", { method: "PUT" }); return null; }'),
    ]);
    const m = graph.map();
    // The page calls GET /api/q, so its DELETE is free; /api/p is not called at all. A PUT that /api/w does not
    // export counts as calling every handler, so /api/w has no free lines.
    expect(m.free).toEqual([
      { from: "api:/api/p", edges: [{ from: "api:/api/p", to: "api:/api/q", crosses: false }, { from: "api:/api/q", to: "col:r", crosses: false }] },
      { from: "api:/api/q", edges: [{ from: "api:/api/q", to: "col:qq", crosses: false }] },
    ]);
    expect(m.sections[0].reaches).toEqual({ apis: ["/api/q", "/api/w"], collections: ["r", "w1", "w2"] });
  });

  it("agrees with the page graphs on the fixtures", () => {
    const m = app.map();
    expect(m.sections.map((s) => s.key)).toEqual(["sec:/", "sec:/blog", "sec:/deep", "sec:/many", "sec:/shop"]);
    expect(m.apis).toEqual(["/api/[...slug]", "/api/orders", "/api/posts/[id]", "/api/posts/featured", "/api/search"]);
    const shopSection = m.sections.find((s) => s.label === "/shop")!;
    expect(shopSection.edges.map((e) => `${e.from} ${e.to}${e.crosses ? " crosses" : ""}`)).toEqual([
      "api:/api/[...slug] col:tags",
      "api:/api/orders col:orders",
      "sec:/shop api:/api/[...slug] crosses",
      "sec:/shop api:/api/orders crosses",
      "sec:/shop col:carts",
      "sec:/shop col:feedback crosses",
      "sec:/shop col:subscribers crosses",
    ]);
    const sorted = (l: string[]) => [...l].sort((a, b) => a.localeCompare(b));
    for (const r of app.structure().routes.filter((r) => r.kind === "page")) {
      const s = m.sections.find((x) => x.pages.includes(r.path))!;
      expect(s.reaches).toEqual({ apis: sorted(r.apis), collections: sorted(r.collections) }); // one page per section here
    }
    expect(m.edges.filter((e) => e.from.startsWith("api:")).map((e) => `${e.from} ${e.to}`)).toEqual([
      "api:/api/[...slug] col:tags",
      "api:/api/orders col:orders",
      "api:/api/orders col:products", // the GET no page calls: a free line
      "api:/api/posts/[id] col:posts",
      "api:/api/search col:posts",
    ]);
    expect(shop.map()).toEqual({
      sections: [
        { key: "sec:/", label: "/", pages: ["/"], ...none },
        { key: "sec:/docs", label: "/docs", pages: ["/docs/[...slug]"], ...none },
        {
          key: "sec:/products",
          label: "/products",
          pages: ["/products/[slug]"],
          edges: [
            { from: "sec:/products", to: "api:/api/orders", crosses: true },
            { from: "sec:/products", to: "col:products", crosses: false },
          ],
          reaches: { apis: ["/api/orders"], collections: ["products"] },
        },
      ],
      apis: ["/api/orders"],
      collections: ["orders", "products", "settings"],
      edges: [
        { from: "api:/api/orders", to: "col:orders", crosses: false }, // the GET no page calls: free, not the section's
        { from: "sec:/products", to: "api:/api/orders", crosses: true },
        { from: "sec:/products", to: "col:products", crosses: false },
      ],
      free: [{ from: "api:/api/orders", edges: [{ from: "api:/api/orders", to: "col:orders", crosses: false }] }],
    });
  });
});
