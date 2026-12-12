import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { matchesRoute, parseFile, ProjectIndex, routeOf } from "./index.ts";

const fixture = join(import.meta.dirname, "..", "..", "..", "fixtures", "example-shop");
const temps: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), "rigora-index-"));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("ProjectIndex", () => {
  it("reads routes, components and collections of the example shop", async () => {
    const index = new ProjectIndex(fixture, temp());
    await index.update();
    index.close();

    expect(index.routes.map((r) => [r.kind, r.path, r.methods])).toEqual([
      ["layout", "/", undefined],
      ["page", "/", undefined],
      ["api", "/api/orders", ["GET", "POST"]],
      ["page", "/docs/[...slug]", undefined],
      ["page", "/products/[slug]", undefined],
    ]);
    expect(index.components.map((c) => [c.name, c.props])).toEqual([
      ["Button", ["variant", "onClick", "children"]],
      ["DocsPage", []],
      ["Layout", ["children"]],
      ["Nav", []],
      ["Page", []],
      ["ProductCard", ["name", "price"]],
      ["ProductPage", ["params"]],
    ]);
    expect(index.collections).toEqual([
      { slug: "orders", file: "collections/Orders.ts", fields: [{ name: "product", type: "relationship" }, { name: "quantity", type: "number" }] },
      { slug: "products", file: "collections/Products.ts", fields: [{ name: "title", type: "text" }, { name: "price", type: "number" }] },
      { slug: "settings", file: "globals/Settings.ts", fields: [{ name: "shopName", type: "text" }], global: true },
    ]);
    expect(index.summary()).toMatchObject({ files: 13, routes: 5, components: 7, collections: 2 });
  });

  it("parses only changed files when a project is opened again", async () => {
    const project = temp();
    const cache = temp();
    cpSync(fixture, project, { recursive: true });

    const first = new ProjectIndex(project, cache);
    await first.update();
    first.close();
    expect(first.parsed).toBe(13);

    writeFileSync(join(project, "components", "Badge.tsx"), "export const Badge = ({ tone }: { tone: string }) => <span>{tone}</span>;\n");
    const second = new ProjectIndex(project, cache);
    await second.update();
    second.close();
    expect(second.parsed).toBe(1);
    expect(second.summary().components).toBe(8);
  });

  it("skips ignored, hidden and nested-repo folders", async () => {
    const project = temp();
    cpSync(fixture, project, { recursive: true });
    writeFileSync(join(project, ".gitignore"), "generated/\n");
    cpSync(join(project, "components"), join(project, "generated"), { recursive: true });
    cpSync(join(project, "components"), join(project, "node_modules", "lib"), { recursive: true });
    cpSync(join(project, "components"), join(project, ".claude", "worktrees", "copy"), { recursive: true });
    cpSync(join(project, "components"), join(project, "nested"), { recursive: true });
    writeFileSync(join(project, "nested", ".git"), "gitdir: elsewhere\n");

    const index = new ProjectIndex(project, temp());
    await index.update();
    index.close();
    expect(index.summary().files).toBe(13);
  });

  it("updates after a file is saved", async () => {
    const project = temp();
    cpSync(fixture, project, { recursive: true });
    const index = new ProjectIndex(project, temp());
    await index.update();

    const changed = new Promise<void>((resolve, reject) => index.watch(resolve, reject));
    writeFileSync(join(project, "components", "Badge.tsx"), "export function Badge() { return <span />; }\n");
    await changed;
    index.close();
    expect(index.components.map((c) => c.name)).toContain("Badge");
  });
});

describe("structure", () => {
  it("links pages to components, API routes and collections in the example shop", async () => {
    const index = new ProjectIndex(fixture, temp());
    await index.update();
    index.close();
    const { routes, components } = index.structure();
    const route = (path: string, kind = "page") => routes.find((r) => r.path === path && r.kind === kind)!;

    expect(route("/products/[slug]")).toMatchObject({
      client: false,
      layouts: ["app/layout.tsx"],
      components: ["components/ProductCard.tsx#ProductCard", "components/Nav.tsx#Nav"],
      apis: ["/api/orders"],
      collections: ["products", "orders"], // getSettings is not imported
    });
    expect(route("/docs/[...slug]").client).toBe(true);
    expect(route("/api/orders", "api").collections).toEqual(["orders"]);
    const card = components.find((c) => c.name === "ProductCard")!;
    expect(card).toMatchObject({ client: true, usedIn: ["/products/[slug]"], apis: ["/api/orders"] });
    expect(components.find((c) => c.name === "Nav")!.usedIn).toEqual(["/", "/docs/[...slug]", "/products/[slug]"]);
  });

  it("matches fetched URLs to dynamic routes", () => {
    expect(matchesRoute("/api/orders?page=2", "/api/orders")).toBe(true);
    expect(matchesRoute("/api/orders/12", "/api/orders/[id]")).toBe(true);
    expect(matchesRoute("/api/orders", "/api/orders/[id]")).toBe(false);
    expect(matchesRoute("/api/files/a/b", "/api/files/[...path]")).toBe(true);
    expect(matchesRoute("/api/files", "/api/files/[[...path]]")).toBe(true);
    expect(matchesRoute("/api/order", "/api/orders")).toBe(false);
  });
});

describe("parseFile", () => {
  it("reads props from destructuring and named exports", () => {
    const file = parseFile("x.tsx", "function Card({ title, body: text }) { return <p />; }\nexport { Card as Tile };\nconst helper = () => 1;");
    expect(file.exports).toEqual(["Tile"]);
    expect(file.components).toEqual([{ name: "Card", file: "x.tsx", exported: false, props: ["title", "body"] }]);
  });

  it("knows which data each export reaches", () => {
    const file = parseFile("lib/x.ts", `import a, { b as c } from "./a"; import * as ns from "./n";\nexport const getA = () => p.find({ collection: "a" });\nfunction getB() { return p.findGlobal({ slug: "b" }); }\nexport { getB as loadB };\nexport const plain = 1;\nexport const latest = async () => (await getA()).slice(0, 3);`);
    expect(file.named).toEqual({ "./a": ["default", "b"], "./n": ["*"] });
    expect(file.byExport).toEqual({ getA: { fetches: [], collectionRefs: ["a"] }, loadB: { fetches: [], collectionRefs: ["b"] }, latest: { fetches: [], collectionRefs: ["a"] } });
  });

  it("reads fetches, collection references and use client", () => {
    const file = parseFile("x.tsx", `"use client";\nfetch("/api/a"); fetch(\`/api/b\`); fetch("https://x.dev/api/c"); fetch(url);\npayload.find({ collection: "posts" }); payload.findGlobal({ slug: "nav" }); x({ slug: "no" });`);
    expect(file).toMatchObject({ fetches: ["/api/a", "/api/b"], collectionRefs: ["posts", "nav"], client: true });
  });
});

describe("routeOf", () => {
  const route = (path: string, exports: string[] = []) => routeOf({ path, imports: [], exports, components: [], collections: [], fetches: [], collectionRefs: [], client: false, named: {}, byExport: {} });

  it("follows the app router conventions", () => {
    expect(route("src/app/(marketing)/blog/[[...slug]]/page.tsx")).toEqual({ path: "/blog/[[...slug]]", kind: "page", file: "src/app/(marketing)/blog/[[...slug]]/page.tsx" });
    expect(route("app/api/health/route.ts", ["GET", "config"])?.methods).toEqual(["GET"]);
    expect(route("app/_lib/page.tsx")).toBeUndefined();
    expect(route("app/components/Header.tsx")).toBeUndefined();
    expect(route("pages/index.tsx")).toBeUndefined();
  });
});
