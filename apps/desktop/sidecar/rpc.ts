import { fetchRemote, readCommitFiles, readGitOverview } from "@rigora/adapters";
import { readGitUser, readProject } from "@rigora/core";
import { ProjectIndex } from "@rigora/index";
import type { IndexStatus } from "@rigora/protocol";

// JSON-RPC 2.0 over stdio, one message per line. Notifications (no id) go out through `notify`.
export type Notify = (method: string, params: unknown) => void;
type Handler = (params: any, notify: Notify) => Promise<unknown>;

let index: ProjectIndex | undefined;
let root: string | undefined;
// GitHub answers are slow (several gh calls); keep them a minute unless the user asks for fresh data.
let git: { root: string; at: number; data: Promise<unknown> } | undefined;
const GIT_TTL = 60_000;
let opens = 0;
let status: IndexStatus = { state: "indexing" };

// Builds the index of the open project in the background, then keeps it current with the watcher.
function startIndex(path: string, notify: Notify) {
  closeIndex();
  const send = (s: IndexStatus) => {
    if (index !== current) return; // a newer project was opened
    status = s;
    notify("index.changed", s);
  };
  const ready = () => send({ state: "ready", summary: current!.summary() });
  const failed = (error: Error) => send({ state: "error", message: error.message });
  let current: ProjectIndex | undefined;
  try {
    current = index = new ProjectIndex(path);
  } catch (error) {
    current = index = undefined;
    return failed(error as Error);
  }
  send({ state: "indexing" });
  current.update().then(() => {
    ready();
    current!.watch(ready, failed);
  }, failed);
}

export function closeIndex() {
  index?.close();
  index = undefined;
}

const methods: Record<string, Handler> = {
  "project.open": async (params, notify) => {
    const ticket = ++opens;
    const project = await readProject(String(params?.path ?? ""));
    if (ticket === opens) {
      root = project.path;
      startIndex(project.path, notify);
    } // else a newer open won the race
    return project;
  },
  "index.status": async () => status,
  "structure.get": async () => index?.structure() ?? null,
  "components.get": async () => index?.componentInfo() ?? null,
  "git.get": async (params) => {
    if (!root) return null;
    if (params?.fresh || !git || git.root !== root || Date.now() - git.at > GIT_TTL) {
      git = { root, at: Date.now(), data: readGitOverview(root) };
      git.data.catch(() => (git = undefined)); // do not keep a failure
    }
    return (await git.data) ?? null;
  },
  "git.files": async (params) => (root ? readCommitFiles(root, String(params?.hash ?? "")) : []),
  "git.fetch": async () => {
    if (!root) return null;
    await fetchRemote(root);
    git = undefined;
    return true;
  },
  "user.get": async () => ({ name: await readGitUser() }),
};

export async function handleLine(line: string, notify: Notify = () => {}): Promise<string | undefined> {
  let id: unknown = null;
  try {
    const msg = JSON.parse(line);
    id = msg.id ?? null;
    const method = methods[msg.method];
    if (!method) return reply(id, { error: { code: -32601, message: `Unknown method: ${msg.method}` } });
    const result = await method(msg.params, notify);
    return msg.id === undefined ? undefined : reply(id, { result });
  } catch (error) {
    const parseError = error instanceof SyntaxError;
    return reply(id, { error: { code: parseError ? -32700 : -32000, message: (error as Error).message } });
  }
}

function reply(id: unknown, body: object): string {
  return JSON.stringify({ jsonrpc: "2.0", id, ...body });
}
