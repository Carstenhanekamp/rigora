import { createInterface } from "node:readline";
import { startMcpServer } from "@rigora/mcp";
import { handleLine } from "./rpc.ts";

// `rigora mcp` starts the MCP server; without arguments it is the app's sidecar.
if (process.argv[2] === "mcp") {
  startMcpServer();
} else {
  const write = (msg: string) => process.stdout.write(msg + "\n");
  const notify = (method: string, params: unknown) => write(JSON.stringify({ jsonrpc: "2.0", method, params }));
  createInterface({ input: process.stdin })
    .on("line", async (line) => {
      const out = await handleLine(line, notify);
      if (out) write(out);
    })
    // The watcher keeps the process alive; stop when the app closes our stdin.
    .on("close", () => process.exit(0));
}
