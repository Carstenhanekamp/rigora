import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolve } from "node:path";
import { readProject, type Project } from "@rigora/core";
import { z } from "zod";

const frameworkLabel = { nextjs: "Next.js", unknown: "Unknown framework" } as const;

export function formatProjectInfo(p: Project): string {
  const stack = frameworkLabel[p.framework] + (p.payload ? " + Payload" : "");
  return [`${p.name} · ${stack}`, `${p.fileCount.toLocaleString("en-US")} files`, p.path].join("\n");
}

// cwd: the folder a relative or missing path is read from (the user's project, not this repo).
export function createMcpServer(cwd = process.env.INIT_CWD ?? process.cwd()): McpServer {
  const server = new McpServer({ name: "rigora", version: "0.0.0" });

  server.registerTool(
    "rigora_project_info",
    {
      description: "Name, framework and file count of a project folder. Defaults to the current folder.",
      inputSchema: { path: z.string().optional().describe("Project folder; defaults to the current folder") },
    },
    async ({ path }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        return { content: [{ type: "text", text: formatProjectInfo(project) }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: (error as Error).message }] };
      }
    },
  );

  return server;
}

export async function startMcpServer(): Promise<void> {
  await createMcpServer().connect(new StdioServerTransport());
}
