import { createInterface } from "node:readline";
import { startMcpServer } from "@rigora/mcp";
import { handleLine } from "./rpc.ts";

// `rigora mcp` starts the MCP server; without arguments it is the app's sidecar.
if (process.argv[2] === "mcp") {
  startMcpServer();
} else {
  createInterface({ input: process.stdin }).on("line", async (line) => {
    const out = await handleLine(line);
    if (out) process.stdout.write(out + "\n");
  });
}
