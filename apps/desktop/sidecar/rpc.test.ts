import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { readPreviews } from "@rigora/index";
import { closeIndex, handleLine } from "./rpc.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-rpc-"));
afterAll(closeIndex);

const fixture = join(import.meta.dirname, "..", "..", "..", "fixtures", "example-shop");

it("answers structure questions with null before a project is open", async () => {
  for (const [method, params] of [["structure.get", {}], ["structure.graph", { route: "/" }], ["structure.paths", { collection: "products" }], ["structure.map", {}]] as const)
    expect(JSON.parse((await handleLine(JSON.stringify({ jsonrpc: "2.0", id: 2, method, params })))!).result).toBeNull();
});

it("opens a project and reports the index", async () => {
  const sent: unknown[] = [];
  const ready = new Promise<void>((resolve) =>
    handleLine(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "project.open", params: { path: fixture } }), (method, params: any) => {
      sent.push([method, params.state]);
      if (params.state === "ready") resolve();
    }).then((out) => expect(JSON.parse(out!)).toMatchObject({ id: 1, result: { name: "example-shop", framework: "nextjs" } })),
  );
  await ready;
  expect(sent).toEqual([["index.changed", "indexing"], ["index.changed", "ready"]]);
  const status = JSON.parse((await handleLine('{"jsonrpc":"2.0","id":4,"method":"index.status"}'))!);
  expect(status.result).toMatchObject({ state: "ready", summary: { files: 15, routes: 5 } });
  const structure = JSON.parse((await handleLine('{"jsonrpc":"2.0","id":5,"method":"structure.get"}'))!);
  expect(structure.result.routes.find((r: any) => r.path === "/api/orders").collections).toEqual(["orders"]);
  // Plan 0067: the graph's edges, a lit path and where a collection is used.
  const rpc = async (method: string, params: object) => JSON.parse((await handleLine(JSON.stringify({ jsonrpc: "2.0", id: 9, method, params })))!).result;
  const graph = await rpc("structure.graph", { route: "/products/[slug]" });
  expect(graph.reaches).toEqual({ apis: ["/api/orders"], collections: ["products"] });
  expect(graph.edges).toContainEqual({ from: "c:components/ProductCard.tsx#ProductCard", to: "api:/api/orders", crosses: true });
  expect(graph.gaps).toEqual([]);
  const paths = await rpc("structure.paths", { route: "/products/[slug]", target: "products" });
  expect(paths.paths[0].hops.map((h: any) => h.name)).toEqual(["getProduct", "products"]);
  expect(paths).toMatchObject({ more: false, gaps: [] });
  expect((await rpc("structure.paths", { collection: "products" })).upstream.map((u: any) => u.route)).toEqual(["/products/[slug]"]);
  // Part B: the map, one section per first URL segment.
  const map = await rpc("structure.map", {});
  expect(map.sections.map((s: any) => s.key)).toContain("sec:/products");
  expect(map.sections.find((s: any) => s.key === "sec:/products").pages).toEqual(["/products/[slug]"]);
  expect(map.edges).toContainEqual({ from: "sec:/products", to: "api:/api/orders", crosses: true });

  // Opnieuw indexeren: the same project, indexed again.
  sent.length = 0;
  await new Promise<void>((resolve) => void handleLine('{"jsonrpc":"2.0","id":7,"method":"index.refresh"}', (method, params: any) => (sent.push([method, params.state]), params.state === "ready" && resolve())));
  expect(sent).toEqual([["index.changed", "indexing"], ["index.changed", "ready"]]);
  const again = JSON.parse((await handleLine('{"jsonrpc":"2.0","id":8,"method":"index.status"}'))!).result.summary;
  expect(again).toMatchObject({ files: 15 });
  expect(again.indexedAt).toBeGreaterThanOrEqual(status.result.summary.indexedAt);
  expect(again.changedAt).toBeGreaterThan(0);
  expect(again.changedAt).toBe(status.result.summary.changedAt); // looking again is not a change
});

it("builds previews only for components in the index", async () => {
  const rpc = async (method: string, params: object) => JSON.parse((await handleLine(JSON.stringify({ jsonrpc: "2.0", id: 6, method, params })))!);
  expect((await rpc("preview.build", { file: "package.json", name: "x" })).error.message).toContain("No component");
  // The fixture has no node_modules, so React cannot be found: the card keeps its sketch with the reason.
  const button = (await rpc("preview.build", { file: "components/Button.tsx", name: "Button" })).result;
  expect(button).toMatchObject({ ok: false, code: "build", detail: expect.stringContaining('Could not resolve "react') });
  expect((await rpc("preview.build", { file: "app/page.tsx", name: "Page" })).result).toEqual({ ok: false, code: "screen" });
  // Whatever the frame sends is reduced to a known status with a short, clean detail.
  expect((await rpc("preview.result", { file: "components/Nav.tsx", name: "Nav", status: { ok: false, code: "evil", detail: "boom\u0000\n" + "x".repeat(500) } })).result).toBe(true);
  // written in the background: wait for it rather than a fixed time (Windows may retry the rename)
  await vi.waitFor(() => expect(readPreviews(fixture)["components/Nav.tsx#Nav"]).toMatchObject({ ok: false, code: "render" }));
  const saved = readPreviews(fixture)["components/Nav.tsx#Nav"];
  expect(saved.ok === false && saved.detail).toBe(("boom " + "x".repeat(500)).slice(0, 200));
  await rpc("preview.result", { file: "components/Nav.tsx", name: "Nav", status: { cancel: true } });
  await vi.waitFor(() => expect(readPreviews(fixture)["components/Nav.tsx#Nav"]).toBeUndefined());
});

it("reports unknown methods, bad JSON and failures", async () => {
  const unknown = JSON.parse((await handleLine('{"jsonrpc":"2.0","id":2,"method":"nope"}'))!);
  expect(unknown.error.code).toBe(-32601);
  const bad = JSON.parse((await handleLine("{oops"))!);
  expect(bad.error.code).toBe(-32700);
  const failed = JSON.parse((await handleLine('{"jsonrpc":"2.0","id":3,"method":"project.open","params":{"path":"/nope"}}'))!);
  expect(failed).toMatchObject({ id: 3, error: { code: -32000 } });
});

it("saves memory only over the text the edit started from", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-rpc-mem-"));
  mkdirSync(join(root, ".rigora", "plans"), { recursive: true });
  const plan = join(root, ".rigora", "plans", "0001-blog.md");
  writeFileSync(plan, "---\nstep: build\n---\n# Blog\n");
  const rpc = async (method: string, params: object) => JSON.parse((await handleLine(JSON.stringify({ jsonrpc: "2.0", id: 9, method, params }), () => {}))!);
  await rpc("project.open", { path: root });
  const id = ".rigora/plans/0001-blog.md";
  const base = (await rpc("memory.read", { id })).result;
  writeFileSync(plan, "---\nstep: check\n---\n# Blog\n"); // Claude Code moves the plan on meanwhile
  expect((await rpc("memory.save", { id, base, text: base + "\nMine\n" })).error.message).toContain("changed in the meantime");
  expect(readFileSync(plan, "utf8")).toContain("step: check");
  const now = (await rpc("memory.read", { id })).result;
  expect((await rpc("memory.save", { id, base: now, text: now + "Mine\n" })).result.items[0].id).toBe(id);
  expect((await rpc("memory.read", { id: "../../etc/passwd" })).error.message).toContain("No memory item");
});

it("tests an API key before the UI stores it", async () => {
  const out = JSON.parse((await handleLine(JSON.stringify({ jsonrpc: "2.0", id: 9, method: "keys.test", params: { service: "nope", key: "k" } })))!);
  expect(out.error.message).toBe("Unknown service");
});

it("reads a page's focus keyword, also before the page is crawled", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-rpc-kw-"));
  mkdirSync(join(root, ".rigora"));
  writeFileSync(join(root, ".rigora", "config.json"), JSON.stringify({ findability: { sites: ["https://example.com"] } }));
  const rpc = async (method: string, params: object) => JSON.parse((await handleLine(JSON.stringify({ jsonrpc: "2.0", id: 10, method, params }), () => {}))!);
  await rpc("project.open", { path: root });
  expect((await rpc("findability.keywordOf", { path: "/blog/a" })).result).toEqual({ site: "https://example.com", keyword: "" });
  await rpc("findability.keyword", { path: "/blog/a", keyword: " facturen  sturen " });
  expect((await rpc("findability.keywordOf", { path: "/blog/a" })).result).toEqual({ site: "https://example.com", keyword: "facturen sturen" });
  expect((await rpc("findability.keywordOf", { path: "/blog/b" })).result.keyword).toBe("");
});

it("opening a project writes nothing into it", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-rpc-profile-"));
  await handleLine(JSON.stringify({ jsonrpc: "2.0", id: 9, method: "project.open", params: { path: root } }), () => {});
  expect(existsSync(join(root, ".rigora"))).toBe(false);
  closeIndex();
});
