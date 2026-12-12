import { join } from "node:path";
import { expect, it } from "vitest";
import { handleLine } from "./rpc.ts";

const fixture = join(import.meta.dirname, "..", "..", "..", "fixtures", "example-shop");

it("opens a project", async () => {
  const out = JSON.parse((await handleLine(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "project.open", params: { path: fixture } })))!);
  expect(out).toMatchObject({ id: 1, result: { name: "example-shop", framework: "nextjs" } });
});

it("reports unknown methods, bad JSON and failures", async () => {
  const unknown = JSON.parse((await handleLine('{"jsonrpc":"2.0","id":2,"method":"nope"}'))!);
  expect(unknown.error.code).toBe(-32601);
  const bad = JSON.parse((await handleLine("{oops"))!);
  expect(bad.error.code).toBe(-32700);
  const failed = JSON.parse((await handleLine('{"jsonrpc":"2.0","id":3,"method":"project.open","params":{"path":"/nope"}}'))!);
  expect(failed).toMatchObject({ id: 3, error: { code: -32000 } });
});
