import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolve } from "node:path";
import { readProject, type Project } from "@rigora/core";
import { ProjectIndex } from "@rigora/index";
import type { IndexSummary } from "@rigora/protocol";
import { z } from "zod";

const frameworkLabel = { nextjs: "Next.js", unknown: "Unknown framework" } as const;

export function formatProjectInfo(p: Project, i: IndexSummary): string {
  const stack = frameworkLabel[p.framework] + (p.payload ? " + Payload" : "");
  return [
    `${p.name} · ${stack}`,
    `${p.fileCount.toLocaleString("en-US")} files`,
    p.path,
    `Index: ${i.routes} routes · ${i.components} components · ${i.collections} collections`,
  ].join("\n");
}

// cwd: the folder a relative or missing path is read from (the user's project, not this repo).
export function createMcpServer(cwd = process.env.INIT_CWD ?? process.cwd()): McpServer {
  const server = new McpServer({ name: "rigora", version: "0.0.0" });

  server.registerTool(
    "rigora_project_info",
    {
      description: "Name, framework, file count and index counts (routes, components, collections) of a project folder. Defaults to the current folder.",
      inputSchema: { path: z.string().optional().describe("Project folder; defaults to the current folder") },
    },
    async ({ path }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        // No watcher here: each call brings the cached index up to date.
        const index = new ProjectIndex(project.path);
        try {
          await index.update();
        } finally {
          index.close();
        }
        return { content: [{ type: "text", text: formatProjectInfo(project, index.summary()) }] };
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
