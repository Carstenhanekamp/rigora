import { cachedRun, fetchRemote, ghRun, readCommitFiles, readGitOverview } from "@rigora/adapters";
import { buildIssues, readGitUser, readIgnored, readProject, setIgnored, withIgnored } from "@rigora/core";
import { ProjectIndex } from "@rigora/index";
import type { IndexStatus } from "@rigora/protocol";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

// JSON-RPC 2.0 over stdio, one message per line. Notifications (no id) go out through `notify`.
export type Notify = (method: string, params: unknown) => void;
type Handler = (params: any, notify: Notify) => Promise<unknown>;

let index: ProjectIndex | undefined;
let root: string | undefined;
// GitHub answers are kept a minute unless the user asks for fresh data; local Git is read every time.
const gh = cachedRun(ghRun);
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
    if (params?.fresh) gh.clear();
    return (await readGitOverview(root, gh)) ?? null;
  },
  "issues.get": async () => {
    if (!root || !index) return null;
    const components = index.componentInfo();
    const overview = await readGitOverview(root, gh).catch(() => undefined); // issues from the index still show
    return withIgnored(buildIssues(components, overview), await readIgnored(root));
  },
  "issues.ignore": async (params) => {
    const key = String(params?.key ?? "");
    if (!root || !key) throw new Error("No project or no issue key");
    await setIgnored(root, key, params?.ignored !== false);
    return true;
  },
  // Decisions are the Markdown files in .rigora/memory; the memory slice reads them in full.
  "memory.count": async () => (root ? (await readdir(join(root, ".rigora", "memory")).catch(() => [])).filter((f) => f.endsWith(".md")).length : null),
  "git.files": async (params) => (root ? readCommitFiles(root, String(params?.hash ?? "")) : []),
  "git.fetch": async () => {
    if (!root) return null;
    await fetchRemote(root);
    gh.clear();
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
