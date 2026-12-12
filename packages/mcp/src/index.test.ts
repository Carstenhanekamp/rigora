import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { createMcpServer } from "./index.ts";

const fixtures = join(import.meta.dirname, "..", "..", "..", "fixtures");
process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-mcp-"));

async function call(args: Record<string, unknown>, name = "rigora_project_info") {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(fixtures).connect(serverSide);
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
});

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
      "Collections: products, orders",
    ].join("\n"),
  );
  const api = await call({ path: "example-shop", route: "/api/orders" }, "rigora_get_structure");
  expect(api.content[0].text).toBe(["/api/orders · api · GET POST", "Collections: orders", "Fetched by: ProductCard (components/ProductCard.tsx)"].join("\n"));
  const missing = await call({ path: "example-shop", route: "/nope" }, "rigora_get_structure");
  expect(missing.isError).toBe(true);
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
