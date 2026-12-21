import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { join } from "node:path";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import type { ComponentInfo, GitOverview } from "@rigora/protocol";
import { createMcpServer, formatCiLog, formatComponents, formatGit, formatIssues, formatMap, formatUsedBy, gapLines } from "./index.ts";

const fixtures = join(import.meta.dirname, "..", "..", "..", "fixtures");
process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-mcp-"));

async function call(args: Record<string, unknown>, name = "rigora_project_info") {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(fixtures, async () => undefined).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  return result as { isError?: boolean; content: { text: string }[] };
}

it("answers rigora_project_info in four lines", async () => {
  const result = await call({ path: "example-shop" });
  expect(result.isError).toBeFalsy();
  expect(result.content[0].text).toBe(
    [
      "example-shop · Next.js + Payload",
      "18 files",
      join(fixtures, "example-shop"),
      "Index: 5 routes · 9 components · 2 collections",
    ].join("\n"),
  );
}, 30_000); // indexes the fixture; slow on Windows runners

it("returns an error for a missing folder", async () => {
  const result = await call({ path: "does-not-exist" });
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toMatch(/^Not a folder/);
});

it("answers rigora_get_structure with the route list", async () => {
  const result = await call({ path: "example-shop" }, "rigora_get_structure");
  expect(result.content[0].text).toBe(
    [
      "3 routes · 9 components · 1 API route · 2 collections · 1 global",
      "page  /                 app/page.tsx",
      "api   /api/orders       GET POST",
      "page  /docs/[...slug]   app/docs/[...slug]/page.tsx",
      "page  /products/[slug]  app/(shop)/products/[slug]/page.tsx",
    ].join("\n"),
  );
});

it("answers rigora_get_structure for one route", async () => {
  const page = await call({ path: "example-shop", route: "/products/[slug]" }, "rigora_get_structure");
  expect(page.content[0].text).toBe(
    [
      "/products/[slug] · page · server · app/(shop)/products/[slug]/page.tsx",
      "Layouts: app/layout.tsx",
      "Components: ProductCard (components/ProductCard.tsx), Nav (components/Nav.tsx)",
      "API: /api/orders (GET POST) → orders",
      "Collections: products",
    ].join("\n"),
  );
  const api = await call({ path: "example-shop", route: "/api/orders" }, "rigora_get_structure");
  expect(api.content[0].text).toBe(["/api/orders · api · GET POST", "Collections: orders", "Fetched by: ProductCard (components/ProductCard.tsx)"].join("\n"));
  const missing = await call({ path: "example-shop", route: "/nope" }, "rigora_get_structure");
  expect(missing.isError).toBe(true);
});

it("answers rigora_get_structure with data paths (plan 0067)", async () => {
  const get = async (args: Record<string, unknown>) => (await call(args, "rigora_get_structure")).content[0].text;
  expect(await get({ path: "example-shop", route: "/products/[slug]", to: "/api/orders" })).toBe("/products/[slug] → ProductCard (client) ⇢ /api/orders");
  expect(await get({ path: "example-shop", route: "/products/[slug]", to: "products", lines: true })).toBe("/products/[slug] → getProduct app/(shop)/products/[slug]/page.tsx:2 → products lib/shop.ts:6");
  expect(await get({ path: "example-shop", route: "/products/[slug]", to: "orders" })).toBe("No path from /products/[slug] to orders.");
  expect(await get({ path: "data-paths", route: "/shop", to: "subscribers" })).toBe("/shop → Subscribe (client) ⇢ subscribe → subscribers");
  expect(await get({ path: "data-paths", route: "/shop", to: "carts" })).toBe("/shop → CartBadge (client) → countCart (runs in the browser) → carts");
  expect(await get({ path: "data-paths", route: "/blog", to: "posts", lines: true })).toBe(
    [
      "/blog → PostList app/blog/page.tsx:1 → getPosts components/PostList.tsx:1 → posts lib/posts.ts:4",
      "/blog → PostLikes (client) app/blog/page.tsx:2 ⇢ /api/posts/[id] components/PostLikes.tsx:4 → getPost app/api/posts/[id]/route.ts:1 → posts lib/posts.ts:8",
    ].join("\n"),
  );
  const many = (await get({ path: "data-paths", route: "/many", to: "products" })).split("\n");
  expect([many.length, many[0], many[6]]).toEqual([7, "/many → getProducts → products", "More paths exist."]);
  expect(await get({ path: "data-paths", route: "/deep", to: "logs" })).toBe(["No path from /deep to logs.", "Not traced: L5 (components/deep/L5.tsx), components/deep/L4.tsx:1"].join("\n"));
});

it("answers rigora_get_structure with where a collection is used and what is not traced", async () => {
  const get = async (args: Record<string, unknown>) => (await call(args, "rigora_get_structure")).content[0].text;
  expect(await get({ path: "data-paths", collection: "posts" })).toBe(
    ["posts · reached from 3 routes", "/api/posts/[id] → getPost → posts", "/api/search → getPosts → posts", "/blog → PostList → getPosts → posts"].join("\n"),
  );
  expect((await get({ path: "data-paths", collection: "posts", lines: true })).split("\n")[3]).toBe("/blog → PostList app/blog/page.tsx:1 → getPosts components/PostList.tsx:1 → posts lib/posts.ts:4");
  expect(await get({ path: "data-paths", collection: "/api/orders" })).toBe(["/api/orders · reached from 1 route", "/shop → OrderButton (client) ⇢ /api/orders"].join("\n"));
  expect(await get({ path: "example-shop", collection: "nope" })).toBe("No page or API route reaches nope.");
  expect((await get({ path: "data-paths", route: "/shop" })).split("\n").slice(5)).toEqual([
    "Not traced: /api/* matches /api/orders, /api/search, components/Lookup.tsx:4",
    "Not traced: url, components/Lookup.tsx:6",
    "Not traced: https://example.com/feed, components/Lookup.tsx:7",
  ]);
  expect((await get({ path: "data-paths", route: "/blog" })).split("\n").at(-1)).toBe("Not traced: getPosts in lib/posts.ts, lib/featured.ts:1");
  expect((await call({ path: "data-paths", to: "posts" }, "rigora_get_structure")).isError).toBe(true);
  expect((await call({ path: "data-paths", route: "/blog", collection: "posts" }, "rigora_get_structure")).isError).toBe(true);
  expect((await call({ path: "data-paths", route: "/nope", to: "posts" }, "rigora_get_structure")).isError).toBe(true);
});

it("answers rigora_get_structure with the map (plan 0067, part B)", async () => {
  const get = async (args: Record<string, unknown>) => (await call(args, "rigora_get_structure")).content[0].text;
  expect(await get({ path: "data-paths", map: true })).toBe(
    [
      "5 sections · 5 API routes · 9 collections",
      "/ (1 page) · no data",
      "/blog (1 page) · API routes: /api/posts/[id] · collections: posts",
      "/deep (1 page) · collections: cycles, metrics",
      "/many (1 page) · collections: products",
      "/shop (1 page) · API routes: /api/[...slug], /api/orders · collections: carts, feedback, orders, subscribers, tags",
      "API routes:",
      "/api/[...slug] → tags",
      "/api/orders → orders; handlers no page calls → products",
      "/api/posts/[id] → posts",
      "/api/search (no page calls it) → posts",
    ].join("\n"),
  );
  expect(await get({ path: "example-shop", map: true })).toBe(
    ["3 sections · 1 API route · 3 collections", "/ (1 page) · no data", "/docs (1 page) · no data", "/products (1 page) · API routes: /api/orders · collections: products", "API routes:", "/api/orders; handlers no page calls → orders"].join("\n"),
  );
  expect((await call({ path: "data-paths", map: true, route: "/shop" }, "rigora_get_structure")).isError).toBe(true);
  expect((await call({ path: "data-paths", map: true, collection: "posts" }, "rigora_get_structure")).isError).toBe(true);
});

it("pages the map's sections and API routes together, 50 at a time", () => {
  const label = (i: number) => `/s${String(i).padStart(2, "0")}`;
  const sections = Array.from({ length: 49 }, (_, i) => ({ key: `sec:${label(i)}`, label: label(i), pages: ["/a", "/b"], edges: [], reaches: { apis: i ? [] : ["/api/x"], collections: i ? [] : ["xs", "ys"] } }));
  const edges = [
    { from: "api:/api/x", to: "api:/api/y", crosses: false },
    { from: "api:/api/x", to: "col:xs", crosses: false },
    { from: "api:/api/y", to: "col:ys", crosses: false },
    { from: "sec:/s00", to: "api:/api/x", crosses: false },
  ];
  const map = { sections: sections.map((s, i) => (i ? s : { ...s, edges })), apis: ["/api/x", "/api/y"], collections: ["xs", "ys"], edges, free: [] };
  const first = formatMap(map).split("\n");
  expect([first.length, first[0], first[1], ...first.slice(-3)]).toEqual([53, "49 sections · 2 API routes · 2 collections", "/s00 (2 pages) · API routes: /api/x · collections: xs, ys", "API routes:", "/api/x → /api/y, xs", "More: cursor 50"]);
  expect(formatMap(map, 50).split("\n").slice(1)).toEqual(["API routes:", "/api/y → ys"]);
});

it("keeps Not traced to five lines", () => {
  const gaps = Array.from({ length: 7 }, (_, i) => ({ kind: "fetch-url" as const, file: "a.ts", line: i + 1, detail: `u${i}` }));
  expect(gapLines(gaps)).toEqual([...[0, 1, 2, 3, 4].map((i) => `Not traced: u${i}, a.ts:${i + 1}`), "and 2 more not traced"]);
  expect(gapLines(gaps.slice(0, 5))).toHaveLength(5);
});

it("answers a path that is only a layout as no route", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rigora-layout-"));
  mkdirSync(join(dir, "app", "admin"), { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "layout-only", dependencies: { next: "15.0.0" } }));
  writeFileSync(join(dir, "app", "layout.tsx"), "export default function Root({ children }) { return <html><body>{children}</body></html>; }\n");
  writeFileSync(join(dir, "app", "page.tsx"), "export default function Home() { return <main />; }\n");
  writeFileSync(join(dir, "app", "admin", "layout.tsx"), "export default function Admin({ children }) { return <div>{children}</div>; }\n");
  const answer = await call({ path: dir, route: "/admin" }, "rigora_get_structure");
  expect([answer.isError, answer.content[0].text]).toEqual([true, "No route /admin. Call without a route for the list."]);
  expect((await call({ path: dir, route: "/" }, "rigora_get_structure")).isError).toBeFalsy();
});

it("pages the routes that reach a collection, 50 at a time", () => {
  const upstream = Array.from({ length: 51 }, (_, i) => ({ route: `/p${i}`, path: { route: `/p${i}`, target: "posts", hops: [{ kind: "collection" as const, to: "posts", name: "posts", file: "f.ts", line: 1, side: "server" as const }] } }));
  const first = formatUsedBy(upstream, "posts").split("\n");
  expect([first.length, first[0], first[1], first.at(-1)]).toEqual([52, "posts · reached from 51 routes", "/p0 → posts", "More: cursor 50"]);
  expect(formatUsedBy(upstream, "posts", 50).split("\n")).toEqual(["posts · reached from 51 routes", "/p50 → posts"]);
});

it("answers rigora_list_components with the list, the duplicates and one component", async () => {
  const list = await call({ path: "example-shop" }, "rigora_list_components");
  const lines = list.content[0].text.split("\n");
  expect(lines[0]).toBe("6 components · 3 screens · 2 near-duplicates");
  expect(lines).toContain("ProductPage    app/(shop)/products/[slug]/page.tsx  screen /products/[slug]");
  expect(lines).toContain("Button         components/Button.tsx  used in 1");
  expect(lines).toContain("CtaButton      components/CtaButton.tsx  used in 0  near-duplicate");
  const dupes = await call({ path: "example-shop", duplicates: true }, "rigora_list_components");
  expect(dupes.content[0].text.split("\n")).toHaveLength(3);
  const one = await call({ path: "example-shop", name: "PrimaryButton" }, "rigora_list_components");
  expect(one.content[0].text).toBe(
    [
      "PrimaryButton · component · components/PrimaryButton.tsx",
      'Props: variant?: "primary"; onClick?: () => void; children: ReactNode',
      "Variants: primary",
      "Used in: no page",
      "Looks like: Button (components/Button.tsx, same props)",
    ].join("\n"),
  );
  const missing = await call({ path: "example-shop", name: "Nope" }, "rigora_list_components");
  expect(missing.isError).toBe(true);
});

it("says per component whether the live preview renders, and why not", () => {
  const base = { props: [], propTypes: [], variants: [], shape: "", exported: true, screen: false, usedIn: [], similar: [], duplicate: false, example: { props: { title: "Fiets" }, from: "usage" as const } };
  const list: ComponentInfo[] = [{ ...base, name: "Card", file: "Card.tsx" }, { ...base, name: "Feed", file: "Feed.tsx", async: true }, { ...base, name: "Nav", file: "Nav.tsx" }, { ...base, name: "Map", file: "Map.tsx" }];
  const previews = { "Card.tsx#Card": { ok: true as const }, "Map.tsx#Map": { ok: false as const, code: "build" as const, detail: 'Could not resolve "leaflet"' } };
  expect(formatComponents(list, undefined, false, 0, previews).split("\n").slice(1)).toEqual([
    "Card  Card.tsx  used in 0  renders",
    "Feed  Feed.tsx  used in 0  no preview, async server component",
    "Nav   Nav.tsx  used in 0",
    "Map   Map.tsx  used in 0  no preview, build failed",
  ]);
  expect(formatComponents(list, "Card", false, 0, previews)).toContain('Preview: renders with {"title":"Fiets"} (props from a use)');
  expect(formatComponents(list, "Map", false, 0, previews)).toContain('Preview: no preview, build failed: Could not resolve "leaflet"');
});

it("formats rigora_git as one line per branch, and a branch with its commits", () => {
  const now = Date.UTC(2026, 11, 11, 17);
  const min = 60_000;
  const o: GitOverview = {
    remote: "github.com/example/shop",
    defaultBranch: "main",
    protected: true,
    github: { state: "ok" },
    branches: [
      { name: "main", head: "3f9c2a1aa", subject: "Release", author: "Me", who: "you", date: now - 2 * 1440 * min, current: true, ahead: 0, behind: 0, ci: "passed" },
      {
        name: "feature/blog",
        head: "c2d9b17aa",
        subject: "Blog filters",
        author: "Me",
        who: "claude",
        date: now - 18 * min,
        current: false,
        ahead: 2,
        behind: 1,
        ci: "failed",
        preview: "https://shop-git-feature-blog.vercel.app",
        pr: { number: 18, title: "Blog overview", url: "https://github.com/example/shop/pull/18", draft: false, base: "main", ci: "failed", ready: false },
      },
    ],
    commits: [{ hash: "c2d9b17aa", parents: [], subject: "Blog filters", body: "", author: "Me", who: "claude", date: now - 18 * min, lane: "feature/blog" }],
  };
  expect(formatGit(o, undefined, now)).toBe(
    [
      "github.com/example/shop · main (protected) · 2 branches · 1 open PR · 1 failing",
      "main  Release (2 d, you)  CI passed",
      "feature/blog  Blog filters (18 min, Claude Code)  CI failed  PR #18  preview https://shop-git-feature-blog.vercel.app",
    ].join("\n"),
  );
  expect(formatGit(o, "feature/blog", now)).toBe(
    ["feature/blog · 2 ahead, 1 behind main · CI failed", "PR #18 Blog overview  https://github.com/example/shop/pull/18", "Preview https://shop-git-feature-blog.vercel.app", "c2d9b17  Blog filters  Claude Code  18 min"].join("\n"),
  );
  expect(() => formatGit(o, "nope")).toThrow('No branch "nope"');
});

it("answers rigora_list_issues with counts and one line per issue", async () => {
  const answer = (await call({ path: "example-shop" }, "rigora_list_issues")).content[0].text;
  expect(answer.split("\n")).toEqual([
    "0 errors · 2 warnings · 0 ignored",
    "Not checked: Known leaks in packages; Build and tests on GitHub (no Git repository); Leaked keys and passwords; Unsafe code patterns; Pages and search engines; Domain and mail (no domain yet); Second look by Claude.",
    "warning  CtaButton looks like Button  components/CtaButton.tsx  → Components",
    "warning  PrimaryButton looks like Button  components/PrimaryButton.tsx  → Components",
  ]);
  expect((await call({ path: "example-shop", ignored: true }, "rigora_list_issues")).content[0].text).toBe("0 errors · 2 warnings · 0 ignored\nNothing ignored.");
});

it("gives a Payload issue its fix on the line below", () => {
  const answer = formatIssues([{ key: "payload:secret:payload.config.ts", source: "payload", severity: "error", title: "Payload-secret staat in de code", place: { file: "payload.config.ts", line: 4 }, area: "database", fix: "Lees secret uit de omgeving." }]);
  expect(answer.split("\n").slice(1)).toEqual(["error    Payload-secret staat in de code  payload.config.ts:4  → Database", "         fix: Lees secret uit de omgeving."]);

  const long = { key: "payload:a", source: "payload", severity: "warning", title: "a", place: {}, area: "database", fix: "x".repeat(300) } as const;
  expect(formatIssues([long]).split("\n")[2]).toHaveLength(9 + 5 + 300); // one issue: the fix in full
  expect(formatIssues([long, { ...long, key: "payload:b" }]).split("\n")[2]).toBe(`         fix: ${"x".repeat(120)}…`);
});

it("answers rigora_packages with one line per recipe and the changes of one", async () => {
  const list = await call({ path: "example-shop" }, "rigora_packages");
  expect(list.content[0].text.split("\n")[0]).toMatch(/^4 recipes · \d installed · npm$/);
  const one = await call({ path: "example-shop", id: "llms-txt" }, "rigora_packages");
  expect(one.content[0].text).toContain("- create public/llms.txt");
  expect((await call({ path: "example-shop", id: "nope" }, "rigora_packages")).isError).toBe(true);
});

it("formats the log of a failed CI run, and says so when there is none", async () => {
  expect(formatCiLog("main", { url: "https://github.com/o/r/actions/runs/7", workflow: "ci", job: "build", lines: ["FAIL a.test.ts", "Error: no"] })).toBe(
    "ci / build failed on main: https://github.com/o/r/actions/runs/7\n\nFAIL a.test.ts\nError: no",
  );
  expect(formatCiLog("main", { url: "u", workflow: "ci", lines: [] })).toBe("ci failed on main: u\nNo failed step in the log (cancelled or timed out); open the run.");
  expect(formatCiLog("main", undefined)).toBe("The latest CI run on main did not fail.");
  const result = await call({ path: "example-shop", ci_log: true }, "rigora_git");
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toContain("ci_log needs a branch");
});
