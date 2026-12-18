import { Command, type Child } from "@tauri-apps/plugin-shell";

// JSON-RPC client for the Node sidecar (apps/desktop/sidecar), one message per line.
type Pending = { resolve: (value: any) => void; reject: (error: Error) => void };

let child: Promise<Child> | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();
const listeners = new Map<string, Set<(params: any) => void>>();

// Notifications from the sidecar, such as `index.changed`. Returns the unsubscribe function.
export function on<T>(method: string, listener: (params: T) => void): () => void {
  if (!listeners.has(method)) listeners.set(method, new Set());
  listeners.get(method)!.add(listener);
  return () => listeners.get(method)!.delete(listener);
}

function failAll(message: string) {
  for (const p of pending.values()) p.reject(new Error(message));
  pending.clear();
  child = undefined;
}

function start(): Promise<Child> {
  const command = Command.sidecar("binaries/rigora");
  command.stdout.on("data", (line: string) => {
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id === undefined) return listeners.get(msg.method)?.forEach((listener) => listener(msg.params));
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  });
  command.stderr.on("data", (line: string) => console.error("sidecar:", line));
  command.on("close", () => failAll("The background process stopped."));
  command.on("error", (error: string) => failAll(error));
  const spawned = command.spawn();
  spawned.catch(() => (child = undefined));
  return spawned;
}

export async function call<T>(method: string, params?: object): Promise<T> {
  child ??= start();
  const process = await child;
  const id = nextId++;
  const result = new Promise<T>((resolve, reject) => pending.set(id, { resolve, reject }));
  await process.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return result;
}
