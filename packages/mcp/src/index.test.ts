import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { createMcpServer } from "./index.ts";

const fixtures = join(import.meta.dirname, "..", "..", "..", "fixtures");
process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-mcp-"));

async function call(args: Record<string, string>) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(fixtures).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  const result = await client.callTool({ name: "rigora_project_info", arguments: args });
  await client.close();
  return result as { isError?: boolean; content: { text: string }[] };
}

it("answers rigora_project_info in four lines", async () => {
  const result = await call({ path: "example-shop" });
  expect(result.isError).toBeFalsy();
  expect(result.content[0].text).toBe(
    [
      "example-shop · Next.js + Payload",
      "12 files",
      join(fixtures, "example-shop"),
      "Index: 5 routes · 6 components · 2 collections",
    ].join("\n"),
  );
});

it("returns an error for a missing folder", async () => {
  const result = await call({ path: "does-not-exist" });
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toMatch(/^Not a folder/);
});
