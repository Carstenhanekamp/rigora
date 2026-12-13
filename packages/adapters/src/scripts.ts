import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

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
export type RunScript = (pm: string, script: string, cwd: string) => Promise<{ code: number; output: string }>;

// shortcut: the timeout kills the package manager, not its children (tsc, vitest); kill the process tree if orphans show up.
const liveRun: RunScript = (pm, script, cwd) =>
  new Promise((resolve) =>
    // Windows: pnpm and npm are .cmd shims that need a shell; the script name is checked above, so nothing is injected.
    execFile(pm, ["run", script], { cwd, timeout: 10 * 60_000, maxBuffer: 64 * 1024 * 1024, shell: process.platform === "win32", env: { ...process.env, CI: "1", FORCE_COLOR: "0" } }, (error, stdout, stderr) =>
      resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, output: `${stdout}\n${stderr}` }),
    ),
  );

// The first file:line in the output, as TypeScript, ESLint and test runners print it.
export function placeOf(output: string): string | undefined {
  const m = /(?:^|[\s(])((?:\.{0,2}\/)?[\w@.-]+(?:\/[\w@.[\]()-]+)*\.(?:tsx?|jsx?|mjs|cjs|vue|svelte|astro))[(:](\d+)/m.exec(output);
  return m ? `${m[1].replace(/^\.\//, "")}:${m[2]}` : undefined;
}

export async function runScript(root: string, script: string, run: RunScript = liveRun): Promise<ScriptResult> {
  if (!/^[\w:-]+$/.test(script)) throw new Error(`Onbekend script: ${script}`);
  const start = Date.now();
  const { code, output } = await run(packageManager(root), script, root);
  const clean = output.replace(/\u001b\[[0-9;]*m/g, "").trim();
  const ok = code === 0;
  return { script, ok, ...(ok ? {} : { place: placeOf(clean) }), tail: clean.split("\n").slice(-15).join("\n").slice(-2000), ms: Date.now() - start };
}
