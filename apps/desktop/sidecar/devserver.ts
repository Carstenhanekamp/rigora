import { candidatePorts, devScript, frameBlocked, packageManager, pagePath, projectProbe, stopMessage, urlInOutput } from "@rigora/adapters";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { delimiter } from "node:path";
import { isSea } from "node:sea";

// Echte pagina (plan 0018, step 6, decision 0020): the project's own dev script, started only on the user's click.
// Rigora runs it under a guard (this binary in `devguard` mode) that stops the whole tree when the sidecar is gone,
// so a server Rigora started never outlives the app, even when the app kills the sidecar without warning.

type Notify = (method: string, params: unknown) => void;
type Server = { ready: Promise<string>; guard?: ChildProcess; exited?: boolean; stopped?: boolean };

const servers = new Map<string, Server>(); // per project folder
let generation = 0; // raised by a project switch or Annuleren: a start that began before is dropped
const win = process.platform === "win32";

const answers = (url: string, ms: number) => fetch(url, { signal: AbortSignal.timeout(ms) }).then(() => true, () => false);
// Capped: at most three pages are read for a link, 20 s each.
const getText = (url: string) => fetch(url, { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.text() : ""));

// Unix: the guard leads its own process group, so one signal reaches the package manager and the server under it;
// the guard itself follows up with SIGKILL. Windows: taskkill /T /F ends the tree at once.
function killTree(pid: number | undefined) {
  if (!pid) return;
  try {
    if (win) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    else process.kill(-pid, "SIGTERM");
  } catch {} // already gone
}

// A dev server of this project that runs at url: it serves the same bytes for every probe file from public/.
async function isOurs(url: string, probe: { path: string; body: Buffer }[]): Promise<boolean> {
  if (!probe.length) return false;
  for (const p of probe) {
    const body = await fetch(url + p.path, { signal: AbortSignal.timeout(5_000) }).then((r) => (r.ok ? r.arrayBuffer() : undefined), () => undefined);
    if (!body || !p.body.equals(Buffer.from(body))) return false;
  }
  return true;
}

// A dev server of this project that already runs (started in a terminal).
async function running(root: string, command: string): Promise<string | undefined> {
  const probe = await projectProbe(root);
  for (const port of probe.length ? candidatePorts(command) : []) {
    const url = `http://localhost:${port}`;
    if (await isOurs(url, probe)) return url;
  }
  return undefined;
}

function start(root: string, script: string, notify: Notify): Server {
  const self = isSea() ? [] : [...process.execArgv, process.argv[1]]; // the SEA binary is its own script
  // shortcut: a GUI app on macOS lacks the shell's PATH; Homebrew is added, nvm/fnm installs are not found yet.
  const PATH = [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin"].filter(Boolean).join(delimiter);
  const guard = spawn(process.execPath, [...self, "devguard", String(process.pid), packageManager(root), script], {
    cwd: root,
    detached: !win,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PATH, FORCE_COLOR: "0", BROWSER: "none" },
  });
  const server: Server = { guard, ready: Promise.resolve("") };
  let out = "";
  const read = (chunk: Buffer) => (out = (out + chunk).slice(-20_000));
  guard.stdout!.on("data", read);
  guard.stderr!.on("data", read);
  guard.on("exit", () => {
    server.exited = true;
    if (servers.get(root) === server) servers.delete(root);
    if (!server.stopped) notify("devserver.stopped", { root, message: stopMessage(out) });
  });
  server.ready = (async () => {
    const until = Date.now() + 120_000;
    while (Date.now() < until) {
      if (server.exited) throw new Error(server.stopped ? "Gestopt." : stopMessage(out));
      const url = urlInOutput(out);
      if (url && (await answers(url, 60_000))) return url; // the first request also compiles the page
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("De dev-server antwoordt niet binnen twee minuten.");
  })();
  return server;
}

async function serverFor(root: string, notify: Notify): Promise<string> {
  const gen = generation;
  const known = servers.get(root);
  if (known?.guard && !known.exited) {
    const url = await known.ready.catch(() => "");
    if (url) return url; // ours and its process lives: slow answers are not a reason to stop it
  } else if (known && !known.guard) {
    const url = await known.ready;
    if (await isOurs(url, await projectProbe(root))) return url; // not ours: still this project?
  }
  servers.delete(root);
  const script = await devScript(root);
  if (!script) throw new Error("Dit project heeft geen dev-script in package.json.");
  const url = await running(root, script.command);
  if (gen !== generation) throw new Error("Geannuleerd.");
  if (url) {
    servers.set(root, { ready: Promise.resolve(url) }); // not ours: never stopped by Rigora
    return url;
  }
  const server = start(root, script.name, notify);
  servers.set(root, server);
  try {
    return await server.ready;
  } catch (error) {
    stopDevServer(root);
    throw error;
  }
}

// Two clicks in a row share one start.
const opening = new Map<string, Promise<string>>();
function serverOnce(root: string, notify: Notify) {
  let pending = opening.get(root);
  if (!pending) opening.set(root, (pending = serverFor(root, notify).finally(() => opening.delete(root))));
  return pending;
}

// The live address of a page route; a dynamic route gets the first matching link on the running site.
// framed: false when the page forbids frames (X-Frame-Options, frame-ancestors), so the panel shows the address instead.
export async function openPage(root: string, route: string, notify: Notify): Promise<{ url: string; root: string; framed: boolean }> {
  if (!route.startsWith("/")) throw new Error(`Geen route: ${route}`);
  const base = await serverOnce(root, notify);
  const path = await pagePath(base, route, getText);
  if (!path) throw new Error(`Geen link naar ${route} gevonden op de site.`);
  const url = base + path; // base has no trailing slash and path starts with one: always on the local server
  const headers = await fetch(url, { signal: AbortSignal.timeout(20_000) }).then((r) => r.headers, () => undefined);
  return { url, root, framed: !headers || !frameBlocked(headers) };
}

export function stopDevServer(root: string) {
  const server = servers.get(root);
  servers.delete(root);
  if (!server?.guard) return;
  server.stopped = true;
  killTree(server.guard.pid);
}

// Annuleren: also drops a start that is still looking for a running server.
export function cancelDevServer(root: string) {
  generation++;
  stopDevServer(root);
}

// Another project opened: stop the servers Rigora started for the others.
export function stopDevServers(keep?: string) {
  generation++;
  [...servers.keys()].filter((r) => r !== keep).forEach(stopDevServer);
}

// `rigora devguard <sidecar pid> <pm> <script>`: runs the script and stops it within a second once the sidecar is gone.
export function runGuard(parent: number, pm: string, script: string) {
  if (!/^[\w:-]+$/.test(script) || !["pnpm", "npm", "yarn", "bun"].includes(pm)) process.exit(2);
  // Windows: pnpm and npm are .cmd shims that need a shell; pm and script are checked above, so nothing is injected.
  const child = spawn(pm, ["run", script], { stdio: "inherit", shell: win, windowsHide: true });
  let stopping = false;
  // Unix: SIGTERM to the whole group (this guard ignores it), SIGKILL to what is left three seconds later.
  const stop = () => {
    if (stopping) return;
    stopping = true;
    if (win) {
      killTree(child.pid);
      process.exit(0);
    }
    process.kill(-process.pid, "SIGTERM");
    setTimeout(() => process.kill(-process.pid, "SIGKILL"), 3_000);
  };
  process.on("SIGTERM", stop);
  child.on("error", (error) => {
    console.error(error.message);
    process.exit(1);
  });
  child.on("exit", (code) => stopping || process.exit(code ?? 1));
  setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch {
      stop();
    }
  }, 1_000);
}
