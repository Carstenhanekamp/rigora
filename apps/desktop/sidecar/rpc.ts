import { readGitUser, readProject } from "@rigora/core";

// JSON-RPC 2.0 over stdio, one message per line.
type Handler = (params: any) => Promise<unknown>;

const methods: Record<string, Handler> = {
  "project.open": (params) => readProject(String(params?.path ?? "")),
  "user.get": async () => ({ name: await readGitUser() }),
};

export async function handleLine(line: string): Promise<string | undefined> {
  let id: unknown = null;
  try {
    const msg = JSON.parse(line);
    id = msg.id ?? null;
    const method = methods[msg.method];
    if (!method) return reply(id, { error: { code: -32601, message: `Unknown method: ${msg.method}` } });
    const result = await method(msg.params);
    return msg.id === undefined ? undefined : reply(id, { result });
  } catch (error) {
    const parseError = error instanceof SyntaxError;
    return reply(id, { error: { code: parseError ? -32700 : -32000, message: (error as Error).message } });
  }
}

function reply(id: unknown, body: object): string {
  return JSON.stringify({ jsonrpc: "2.0", id, ...body });
}
