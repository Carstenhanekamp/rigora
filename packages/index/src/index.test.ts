import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseFile, ProjectIndex, routeOf } from "./index.ts";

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
      ["Page", []],
      ["ProductCard", ["name", "price"]],
      ["ProductPage", ["params"]],
    ]);
    expect(index.collections).toEqual([
      { slug: "orders", file: "collections/Orders.ts", fields: [{ name: "product", type: "relationship" }, { name: "quantity", type: "number" }] },
      { slug: "products", file: "collections/Products.ts", fields: [{ name: "title", type: "text" }, { name: "price", type: "number" }] },
    ]);
    expect(index.summary()).toMatchObject({ files: 10, routes: 5, components: 6, collections: 2 });
  });

  it("parses only changed files when a project is opened again", async () => {
    const project = temp();
    const cache = temp();
    cpSync(fixture, project, { recursive: true });

    const first = new ProjectIndex(project, cache);
    await first.update();
    first.close();
    expect(first.parsed).toBe(10);

    writeFileSync(join(project, "components", "Badge.tsx"), "export const Badge = ({ tone }: { tone: string }) => <span>{tone}</span>;\n");
    const second = new ProjectIndex(project, cache);
    await second.update();
    second.close();
    expect(second.parsed).toBe(1);
    expect(second.summary().components).toBe(7);
  });

  it("skips ignored files and folders", async () => {
    const project = temp();
    cpSync(fixture, project, { recursive: true });
    writeFileSync(join(project, ".gitignore"), "generated/\n");
    cpSync(join(project, "components"), join(project, "generated"), { recursive: true });
    cpSync(join(project, "components"), join(project, "node_modules", "lib"), { recursive: true });

    const index = new ProjectIndex(project, temp());
    await index.update();
    index.close();
    expect(index.summary().files).toBe(10);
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

describe("parseFile", () => {
  it("reads props from destructuring and named exports", () => {
    const file = parseFile("x.tsx", "function Card({ title, body: text }) { return <p />; }\nexport { Card as Tile };\nconst helper = () => 1;");
    expect(file.exports).toEqual(["Tile"]);
    expect(file.components).toEqual([{ name: "Card", file: "x.tsx", exported: false, props: ["title", "body"] }]);
  });
});

describe("routeOf", () => {
  const route = (path: string, exports: string[] = []) => routeOf({ path, imports: [], exports, components: [], collections: [] });

  it("follows the app router conventions", () => {
    expect(route("src/app/(marketing)/blog/[[...slug]]/page.tsx")).toEqual({ path: "/blog/[[...slug]]", kind: "page", file: "src/app/(marketing)/blog/[[...slug]]/page.tsx" });
    expect(route("app/api/health/route.ts", ["GET", "config"])?.methods).toEqual(["GET"]);
    expect(route("app/_lib/page.tsx")).toBeUndefined();
    expect(route("app/components/Header.tsx")).toBeUndefined();
    expect(route("pages/index.tsx")).toBeUndefined();
  });
});
