import { createInterface } from "node:readline";
import { killAllTasks, startMcpServer } from "@rigora/mcp";
import { runGuard } from "./devserver.ts";
import { handleLine } from "./rpc.ts";

// `rigora mcp` starts the MCP server; without arguments it is the app's sidecar.
if (process.argv[2] === "mcp") {
  startMcpServer();
} else if (process.argv[2] === "devguard") {
  runGuard(Number(process.argv[3]), process.argv[4], process.argv[5]); // plan 0018: a dev server started from the app
} else {
  const write = (msg: string) => process.stdout.write(msg + "\n");
  const notify = (method: string, params: unknown) => write(JSON.stringify({ jsonrpc: "2.0", method, params }));
  createInterface({ input: process.stdin })
    .on("line", async (line) => {
      const out = await handleLine(line, notify);
      if (out) write(out);
    })
    // The watcher keeps the process alive; stop when the app closes our stdin.
    .on("close", () => (killAllTasks(), process.exit(0))); // a Claude Code run started for Naar Claude stops with the app
}
