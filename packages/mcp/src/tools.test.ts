import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createMcpServer, readCalls } from "./index.ts";
import { connectClient } from "./clients.ts";
import { activeTools, readMcpConfig, setTool, TOOLS, writeMcpConfig } from "./tools.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-mcp-"));

describe("profiles", () => {
  it("defaults to Bouwen with every tool, and keeps only real choices", async () => {
    const root = mkdtempSync(join(tmpdir(), "rigora-profile-"));
    const config = await readMcpConfig(root);
    expect(config).toEqual({ profile: "build", overrides: {} });
    expect([...activeTools(config, undefined)]).toEqual(TOOLS.map((t) => t.name));

    const off = setTool(config, "rigora_git", false);
    expect(off.overrides).toEqual({ build: { rigora_git: false } });
    expect(setTool(off, "rigora_git", true).overrides).toEqual({ build: {} }); // back to the default
    expect(() => setTool(config, "nope", true)).toThrow("Unknown tool");

    mkdirSync(join(root, ".rigora"));
    writeFileSync(join(root, ".rigora", "config.json"), '{"other":1}');
    await writeMcpConfig(root, { ...off, profile: "design" });
    expect(JSON.parse(readFileSync(join(root, ".rigora", "config.json"), "utf8"))).toEqual({ other: 1, mcp: { profile: "design", overrides: { build: { rigora_git: false } } } });
    const design = await readMcpConfig(root);
    expect(activeTools(design, undefined).has("rigora_git")).toBe(false);
    expect(activeTools(design, "ship").has("rigora_git")).toBe(true); // RIGORA_PROFILE wins
  });

  it("registers only the active tools and notes each call", async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer(join(import.meta.dirname, "..", "..", "..", "fixtures"), async () => undefined, new Set(["rigora_project_info"])).connect(serverSide);
    const client = new Client({ name: "test-client", version: "0.0.0" });
    await client.connect(clientSide);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["rigora_project_info"]);
    await client.callTool({ name: "rigora_project_info", arguments: { path: "example-shop" } });
    await client.close();
    await new Promise((r) => setTimeout(r, 50)); // the note is written in the background
    expect((await readCalls())["test-client"]).toMatchObject({ tool: "rigora_project_info" });
  });

  it("adds Rigora to Cursor's own config and leaves a broken one alone", async () => {
    const home = mkdtempSync(join(tmpdir(), "rigora-home-"));
    const saved = [process.env.HOME, process.env.USERPROFILE];
    process.env.HOME = process.env.USERPROFILE = home;
    try {
      mkdirSync(join(home, ".cursor"));
      const file = join(home, ".cursor", "mcp.json");
      writeFileSync(file, JSON.stringify({ mcpServers: { other: { url: "https://example.com" } } }));
      await connectClient("cursor", home);
      const json = JSON.parse(readFileSync(file, "utf8"));
      expect(Object.keys(json.mcpServers)).toEqual(["other", "rigora"]);
      expect(json.mcpServers.rigora.args.slice(-2)).toEqual(["mcp", "${workspaceFolder}"]);

      writeFileSync(file, "{ broken");
      await expect(connectClient("cursor", home)).rejects.toThrow("kan niet worden gelezen");
      expect(readFileSync(file, "utf8")).toBe("{ broken");
    } finally {
      [process.env.HOME, process.env.USERPROFILE] = saved;
    }
  });
});
