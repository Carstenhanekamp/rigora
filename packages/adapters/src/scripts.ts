import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { delimiter, join } from "node:path";

// Werkwijzen (plan 0012): the project's own check scripts, run with its package manager on a click.

export const CHECK_SCRIPTS = ["lint", "typecheck", "type-check", "check-types", "tsc"];
export const TEST_SCRIPTS = ["test", "test:unit", "e2e", "test:e2e"];

export async function scriptsOf(root: string): Promise<string[]> {
  const pkg = await readFile(join(root, "package.json"), "utf8").then(JSON.parse, () => ({}));
  return Object.keys(pkg?.scripts ?? {}).filter((s) => /^[\w:-]+$/.test(s));
}

export const packageManager = (root: string) =>
  existsSync(join(root, "pnpm-lock.yaml")) ? "pnpm" : existsSync(join(root, "yarn.lock")) ? "yarn" : existsSync(join(root, "bun.lockb")) || existsSync(join(root, "bun.lock")) ? "bun" : "npm";

export type ScriptResult = { script: string; ok: boolean; place?: string; tail: string; ms: number };
export type RunScript = (pm: string, script: string, cwd: string, signal?: AbortSignal) => Promise<{ code: number; output: string }>;

// The whole tree: a package manager starts tsc, vitest and Next. Unix: its own process group; Windows: taskkill /T.
export const killTree = (pid: number | undefined, signal: "SIGTERM" | "SIGKILL" = "SIGTERM") => {
  if (!pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  else
    try {
      process.kill(-pid, signal);
    } catch {}
};

// One command of the package manager. Stops after 10 minutes or with the signal, children included.
// shortcut: a GUI app on macOS lacks the shell's PATH; Homebrew is added, nvm/fnm installs are not found yet (as in devserver.ts).
export const runPackage = (pm: string, args: string[], cwd: string, signal?: AbortSignal): Promise<{ code: number; output: string }> =>
  new Promise((resolve) => {
    const PATH = [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin"].filter(Boolean).join(delimiter);
    // Windows: pnpm and npm are .cmd shims that need a shell; callers pass fixed or checked arguments, so nothing is injected.
    const child = spawn(pm, args, { cwd, env: { ...process.env, PATH, CI: "1", FORCE_COLOR: "0" }, shell: process.platform === "win32", detached: process.platform !== "win32", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const add = (chunk: string) => void (output = (output + chunk).slice(-1024 * 1024));
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", add);
    const end = (code: number, more = "") => {
      for (const t of timers) clearTimeout(t);
      signal?.removeEventListener("abort", stop);
      if (process.platform !== "win32") killTree(child.pid, "SIGKILL"); // what is left of the group: a server in the background, a deaf child
      child.stdout.destroy(); // a child that left the process group may still hold the pipe
      child.stderr.destroy();
      resolve({ code, output: output + more });
    };
    // Asks first, then forces, and never waits for what does not go.
    const stop = () => {
      killTree(child.pid);
      timers.push(setTimeout(() => (killTree(child.pid, "SIGKILL"), end(1, "\nStopped")), 3000));
    };
    const timers = [setTimeout(stop, 10 * 60_000)];
    if (signal?.aborted) stop();
    signal?.addEventListener("abort", stop, { once: true });
    child.on("error", (e: NodeJS.ErrnoException) => end(127, e.code === "ENOENT" ? `${pm} not found` : e.message));
    child.on("close", (code) => end(code ?? 1));
    // Ended, but a process it left behind holds the output: do not wait for that one.
    child.on("exit", (code) => timers.push(setTimeout(() => end(code ?? 1), 2000)));
  });

const liveRun: RunScript = (pm, script, cwd, signal) => runPackage(pm, ["run", script], cwd, signal);

// Install what the lockfile says, without changing it. berry: Yarn 2 and newer.
export const installOf = (pm: string, berry: boolean, npmLock: boolean): string =>
  ({ pnpm: "pnpm install --frozen-lockfile", bun: "bun install --frozen-lockfile", yarn: berry ? "yarn install --immutable" : "yarn install --frozen-lockfile" })[pm] ?? (npmLock ? "npm ci" : "npm install");

// Why a package manager stopped, in one line. Its last line is often only where the log is.
export function failReason(output: string): string {
  const lines = output
    .replace(/\u001b\[[0-9;]*m/g, "")
    .split("\n")
    .map((l) => ({ npm: /^npm (error|ERR!)/.test(l), text: l.replace(/^npm (error|ERR!) ?/, "").trim() }))
    .filter(({ text }) => text && !/^(A complete log of this run|code |path |command |errno |syscall |Node\.js v)/.test(text));
  const found = lines.find(({ text }) => /^\w*Error: |\bERR_[A-Z_]+/.test(text)) ?? lines.find((l) => l.npm) ?? lines.at(-1);
  return found?.text.slice(0, 200) ?? "";
}

// The first file:line in the output, as TypeScript, ESLint and test runners print it.
export function placeOf(output: string): string | undefined {
  const m = /(?:^|[\s(])((?:\.{0,2}\/)?[\w@.-]+(?:\/[\w@.[\]()-]+)*\.(?:tsx?|jsx?|mjs|cjs|vue|svelte|astro))[(:](\d+)/m.exec(output);
  return m ? `${m[1].replace(/^\.\//, "")}:${m[2]}` : undefined;
}

export async function runScript(root: string, script: string, run: RunScript = liveRun, signal?: AbortSignal): Promise<ScriptResult> {
  if (!/^[\w:-]+$/.test(script)) throw new Error(`Unknown script: ${script}`);
  const start = Date.now();
  const { code, output } = await run(packageManager(root), script, root, signal);
  const clean = output.replace(/\u001b\[[0-9;]*m/g, "").trim();
  const ok = code === 0;
  return { script, ok, ...(ok ? {} : { place: placeOf(clean) }), tail: clean.split("\n").slice(-15).join("\n").slice(-2000), ms: Date.now() - start };
}
