import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Component, IndexedFile } from "@rigora/protocol";
import { buildComponents, matchesRoute, parseFile, ProjectIndex, routeOf } from "./index.ts";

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
  it("fills a blocks field with Block constants from other files (plan 0061)", async () => {
    const root = temp();
    writeFileSync(join(root, "package.json"), "{}");
    writeFileSync(
      join(root, "Pages.ts"),
      `import type { CollectionConfig } from "payload";
import { Hero } from "./Hero";
const Quote = { slug: "quote", fields: [{ name: "text", type: "textarea", required: true }] };
export const Pages: CollectionConfig = { slug: "pages", fields: [{ name: "layout", type: "blocks", maxRows: 5, blocks: [Hero, Quote, Missing, { slug: "cta", labels: { singular: "Knop", plural: "Knoppen" }, fields: [{ name: "label", type: "text" }] }] }] };`,
    );
    writeFileSync(join(root, "Hero.ts"), `import type { Block } from "payload";\nexport const Hero: Block = { slug: "hero", label: "Kop", fields: [{ name: "heading", type: "text" }] };`);
    const index = new ProjectIndex(root, temp());
    await index.update();
    index.close();
    expect(index.structure().collections).toEqual(index.collections); // the screens read structure()
    expect(index.collections[0].fields).toEqual([
      {
        name: "layout",
        type: "blocks",
        maxRows: 5,
        blocks: [
          { slug: "quote", fields: [{ name: "text", type: "textarea", required: true }] },
          { slug: "cta", label: "Knop", fields: [{ name: "label", type: "text" }] },
          { slug: "hero", label: "Kop", fields: [{ name: "heading", type: "text" }] },
        ],
      },
    ]);
  });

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
      ["CtaButton", ["href"]],
      ["DocsPage", []],
      ["Layout", ["children"]],
      ["Nav", []],
      ["Page", []],
      ["PrimaryButton", ["variant", "onClick", "children"]],
      ["ProductCard", ["name", "price"]],
      ["ProductPage", ["params"]],
    ]);
    expect(index.collections).toEqual([
      { slug: "orders", file: "collections/Orders.ts", fields: [{ name: "product", type: "relationship", relationTo: ["products"] }, { name: "quantity", type: "number" }] },
      { slug: "products", file: "collections/Products.ts", fields: [{ name: "title", type: "text", required: true }, { name: "price", type: "number" }] },
      { slug: "settings", file: "globals/Settings.ts", fields: [{ name: "shopName", type: "text" }], global: true },
    ]);
    expect(index.summary()).toMatchObject({ files: 15, routes: 5, pages: 3, api: 1, components: 9, collections: 2 });
  });

  it("parses only changed files when a project is opened again", async () => {
    const project = temp();
    const cache = temp();
    cpSync(fixture, project, { recursive: true });

    const first = new ProjectIndex(project, cache);
    await first.update();
    first.close();
    expect(first.parsed).toBe(15);

    writeFileSync(join(project, "components", "Badge.tsx"), "export const Badge = ({ tone }: { tone: string }) => <span>{tone}</span>;\n");
    const second = new ProjectIndex(project, cache);
    await second.update();
    second.close();
    expect(second.parsed).toBe(1);
    expect(second.summary().components).toBe(10);
  });

  it("checks the Payload config and collection files, read after the index closed", async () => {
    const project = temp();
    cpSync(fixture, project, { recursive: true });
    const index = new ProjectIndex(project, temp());
    await index.update();
    expect(await index.payloadIssues()).toEqual([]); // the example shop is fine

    writeFileSync(join(project, "payload.config.ts"), `import { buildConfig } from "payload";\nexport default buildConfig({ collections: [], secret: process.env.PAYLOAD_SECRET || "change-me" });\n`);
    writeFileSync(join(project, "collections", "Products.ts"), `import type { CollectionConfig } from "payload";\nexport const Products: CollectionConfig = { slug: "products", access: { delete: () => true }, fields: [] };\n`);
    await index.update();
    const issues = index.payloadIssues();
    index.close();
    expect((await issues).map((i) => i.key).sort()).toEqual(["payload:open-write:collections/Products.ts#products", "payload:secret:payload.config.ts"]);
  });

  it("skips ignored, hidden, nested-repo and nested-app folders", async () => {
    const project = temp();
    cpSync(fixture, project, { recursive: true });
    writeFileSync(join(project, ".gitignore"), "generated/\n");
    cpSync(join(project, "components"), join(project, "generated"), { recursive: true });
    cpSync(join(project, "components"), join(project, "node_modules", "lib"), { recursive: true });
    cpSync(join(project, "components"), join(project, ".claude", "worktrees", "copy"), { recursive: true });
    cpSync(join(project, "components"), join(project, "nested"), { recursive: true });
    cpSync(join(project, "components"), join(project, "sandbox"), { recursive: true });
    writeFileSync(join(project, "sandbox", "package.json"), "{}");
    writeFileSync(join(project, "sandbox", "package-lock.json"), "{}");
    // A plugin folder with a package.json but no app of its own stays in.
    cpSync(join(project, "components", "Nav.tsx"), join(project, "plugins", "seo", "SeoBox.tsx"), { recursive: true });
    writeFileSync(join(project, "plugins", "seo", "package.json"), '{"type":"module"}');
    writeFileSync(join(project, "nested", ".git"), "gitdir: elsewhere\n");

    const index = new ProjectIndex(project, temp());
    await index.update();
    index.close();
    expect(index.summary().files).toBe(16); // the fixture plus plugins/seo/SeoBox.tsx;
  });

  it("updates after a file is saved", async () => {
    const project = temp();
    cpSync(fixture, project, { recursive: true });
    const index = new ProjectIndex(project, temp());
    await index.update();

    // macOS can still report the copy above first: wait for the update that has the new file.
    const changed = new Promise<void>((resolve, reject) => index.watch(() => index.components.some((c) => c.name === "Badge") && resolve(), reject));
    // A write right after the watcher starts can be missed on macOS: write again until the update comes.
    const write = () => writeFileSync(join(project, "components", "Badge.tsx"), "export function Badge() { return <span />; }\n");
    write();
    const again = setInterval(write, 500);
    await changed.finally(() => clearInterval(again));
    index.close();
    expect(index.components.map((c) => c.name)).toContain("Badge");
  });
});

describe("components", () => {
  it("knows where each component is used and which ones look alike", async () => {
    const index = new ProjectIndex(fixture, temp());
    await index.update();
    const list = index.componentInfo();
    index.close();
    const get = (name: string) => list.find((c) => c.name === name)!;
    expect(get("Button")).toMatchObject({ usedIn: ["/products/[slug]"], screen: false, duplicate: false, variants: ["primary", "secondary"] });
    expect(get("Nav").usedIn).toHaveLength(3);
    expect(get("PrimaryButton")).toMatchObject({ usedIn: [], duplicate: true, similar: [{ key: "components/Button.tsx#Button", reason: "props" }] });
    expect(get("CtaButton")).toMatchObject({ duplicate: true, similar: [{ key: "components/Button.tsx#Button", reason: "name" }] });
    expect(list.filter((c) => c.screen).map((c) => c.usedIn[0]).sort()).toEqual(["/", "/docs/[...slug]", "/products/[slug]"]);
    // Button's only use passes a function, so its preview props come from its type.
    expect(get("Button").example).toEqual({ props: { variant: "primary", children: "Text" }, from: "type" });
    expect(get("CtaButton").example).toEqual({ props: { href: "href" }, from: "type" });
  });

  it("takes preview props from the first use with only literal props", () => {
    const button = parseFile("components/Button.tsx", "export function Button({ label }: { label: string }) { return <button>{label}</button>; }");
    const page = parseFile("app/page.tsx", 'export default function Page() { return <main><Button label={x} /><Button label="Koop" size={2} wide>Nu</Button></main>; }');
    const [info] = buildComponents([button, page], { routes: [], components: [], collections: [] }).filter((c) => c.name === "Button");
    expect(info.example).toEqual({ props: { label: "Koop", size: 2, wide: true, children: "Nu" }, from: "usage" });
    const list = parseFile("components/List.tsx", 'export function List({ items, tags }: { items: Item[]; tags: Array<string> }) { return <ul className=" list ">{items}</ul>; }');
    const [listInfo] = buildComponents([list], { routes: [], components: [], collections: [] });
    expect(listInfo).toMatchObject({ rootClass: "list", example: { props: { items: [], tags: [] }, from: "type" } });
  });
});

describe("look-alikes", () => {
  const comp = (name: string, extra: Partial<Component> = {}): IndexedFile => ({
    path: `c/${name}.tsx`,
    imports: [],
    exports: [name],
    components: [{ name, file: `c/${name}.tsx`, exported: true, props: [], propTypes: [], variants: [], shape: "", ...extra }],
    collections: [],
    fetches: [],
    collectionRefs: [],
    client: false,
    named: {},
    byExport: {},
    uses: {},
  });
  const empty = { routes: [], components: [], collections: [] };

  it("ignores components without HTML, common shapes and equal use", () => {
    const list = buildComponents(
      [
        comp("Button", { root: "button", props: ["size", "variant"], shape: "button" }),
        comp("Toggle", { props: ["size", "variant"] }), // no HTML tag of its own
        comp("Header", { root: "header", shape: "header" }),
        comp("SiteHeader", { root: "header", shape: "header" }),
        ...Array.from({ length: 20 }, (_, i) => comp(`Icon${i}`, { root: "div", shape: "div>div>div>div>div" })),
      ],
      empty,
    );
    const get = (name: string) => list.find((c) => c.name === name)!;
    expect(get("Toggle").similar).toEqual([]);
    expect(get("SiteHeader")).toMatchObject({ similar: [{ key: "c/Header.tsx#Header", reason: "name" }], duplicate: false });
    expect(get("Icon0").similar).toEqual([]);
  });

  it("stays fast on thousands of components", () => {
    const files = Array.from({ length: 4000 }, (_, i) => comp(`Part${i}`, { root: "div", props: ["a" + (i % 50), "b"], shape: "div>span" }));
    const start = performance.now();
    buildComponents(files, empty);
    expect(performance.now() - start).toBeLessThan(1000);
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
      collections: ["products"], // getSettings is not imported; ProductCard POSTs to /api/orders and only GET reads orders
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
  it("marks read-only and hidden Payload fields and auth collections", () => {
    const file = parseFile(
      "collections/Users.ts",
      'export const Users: CollectionConfig = { slug: "users", auth: true, fields: [{ name: "role", type: "text", admin: { readOnly: true } }, { name: "secret", type: "text", hidden: true }, { name: "note", type: "text", admin: { hidden: true } }, { name: "bio", type: "textarea" }] };',
    );
    expect(file.collections[0]).toMatchObject({ slug: "users", auth: true });
    expect(file.collections[0].fields).toEqual([
      { name: "role", type: "text", readOnly: true },
      { name: "secret", type: "text", hidden: true },
      { name: "note", type: "text", hidden: true },
      { name: "bio", type: "textarea" },
    ]);
    expect(parseFile("c.ts", 'export const C: CollectionConfig = { slug: "c", auth: false, fields: [] };').collections[0].auth).toBeUndefined();
  });
  it("reads props from destructuring and named exports", () => {
    const file = parseFile("x.tsx", "function Card({ title, body: text }) { return <p />; }\nexport { Card as Tile };\nconst helper = () => 1;");
    expect(file.exports).toEqual(["Tile"]);
    expect(file.components).toEqual([{ name: "Card", file: "x.tsx", exported: false, props: ["title", "body"], propTypes: ["title", "body"], variants: [], shape: "p", root: "p" }]);
  });

  it("reads prop types, variants, JSX shape and text", () => {
    const file = parseFile("b.tsx", "type P = { variant?: 'a' | \"b\"; size: number };\nexport function B(p: P) { return <button><span>  Save\n now </span><Icon /></button>; }");
    expect(file.components[0]).toMatchObject({ propTypes: ["variant?: 'a' | \"b\"", "size: number"], variants: ["a", "b"], shape: "button>span", root: "button", text: "Save now" });
  });

  it("reads literal uses of components and async components", () => {
    const file = parseFile("p.tsx", 'export default async function Page() { return <A x="1" y={2} z={false}>Hi</A>; }\nconst B = () => <><C {...p} /><D><E /></D><F t={`s`} /></>;');
    expect(file.uses).toEqual({ A: { x: "1", y: 2, z: false, children: "Hi" }, E: {}, F: { t: "s" } });
    expect(file.components.map((c) => [c.name, c.async])).toEqual([["Page", true], ["B", undefined]]);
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
  const route = (path: string, exports: string[] = []) => routeOf({ path, imports: [], exports, components: [], collections: [], fetches: [], collectionRefs: [], client: false, named: {}, byExport: {}, uses: {} });

  it("follows the app router conventions", () => {
    expect(route("src/app/(marketing)/blog/[[...slug]]/page.tsx")).toEqual({ path: "/blog/[[...slug]]", kind: "page", file: "src/app/(marketing)/blog/[[...slug]]/page.tsx" });
    expect(route("app/api/health/route.ts", ["GET", "config"])?.methods).toEqual(["GET"]);
    expect(route("app/_lib/page.tsx")).toBeUndefined();
    expect(route("app/components/Header.tsx")).toBeUndefined();
    expect(route("pages/index.tsx")).toBeUndefined();
  });
});
