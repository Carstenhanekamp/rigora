import { expect, it } from "vitest";
import type { DataPath, PathHop } from "@rigora/protocol";
import { formatGap, formatMapSection, formatPath } from "./paths.ts";

const hop = (kind: PathHop["kind"], name: string, side: PathHop["side"], extra: Partial<PathHop> = {}): PathHop => ({ kind, to: name, name, file: "f.ts", line: 3, side, ...extra });
const path = (...hops: PathHop[]): DataPath => ({ route: "/p", target: "t", hops });

it("writes a path on one line, with the side only where it changes", () => {
  expect(formatPath(path(hop("import", "Card", "client"), hop("fetch", "/api/orders", "server", { crosses: true }), hop("collection", "orders", "server")))).toBe("/p → Card (client) ⇢ /api/orders → orders");
  expect(formatPath(path(hop("import", "Card", "client"), hop("helper", "count", "client", { inBrowser: true }), hop("collection", "carts", "client")))).toBe("/p → Card (client) → count (runs in the browser) → carts");
  expect(formatPath(path(hop("layout", "Root", "client"), hop("import", "Box", "server")))).toBe("/p → Root (client) → Box (server)");
  expect(formatPath(path(hop("helper", "get", "server"), hop("collection", "posts", "server")), { lines: true })).toBe("/p → get f.ts:3 → posts f.ts:3");
  expect(formatPath(path())).toBe("/p");
});

it("writes a gap with its file and line", () => {
  expect(formatGap({ kind: "fetch-url", file: "c.tsx", line: 6, detail: "url" })).toBe("Not traced: url, c.tsx:6");
});

it("writes a map section on one line, leaving out empty groups", () => {
  const section = (pages: string[], apis: string[], collections: string[]) => ({ key: "sec:/shop", label: "/shop", pages, edges: [], reaches: { apis, collections } });
  expect(formatMapSection(section(["/shop"], ["/api/[...slug]", "/api/orders"], ["carts", "orders"]))).toBe("/shop (1 page) · API routes: /api/[...slug], /api/orders · collections: carts, orders");
  expect(formatMapSection(section(["/shop", "/shop/[id]"], [], ["carts"]))).toBe("/shop (2 pages) · collections: carts");
  expect(formatMapSection(section(["/shop"], ["/api/ping"], []))).toBe("/shop (1 page) · API routes: /api/ping");
  expect(formatMapSection({ ...section(["/"], [], []), key: "sec:/", label: "/" })).toBe("/ (1 page) · no data");
});
