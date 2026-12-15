import { findBin, readGit } from "@rigora/adapters";
import { cacheDir } from "@rigora/index";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { rigoraCommand } from "./clients.ts";
import { taskPrompt } from "./taskPrompt.ts";
import { readTasks, reportTask } from "./tasks.ts";

// Naar Claude starts Claude Code (plan 0033, decision 0035): `claude -p` in its own worktree, with a fixed list of allowed tools.

export const branchOf = (id: string) => `rigora/${id}`;
const worktreeOf = (root: string, id: string) => join(cacheDir(), "worktrees", `${createHash("sha256").update(root).digest("hex").slice(0, 16)}-${id}`);

// Nobody is there to answer a question, so everything outside this list is refused. It guards against mistakes, not against a
// hostile prompt: Claude may edit a script and then run it through `npm run` (decision 0035).
export const allowedTools = (branch: string) => [
  "mcp__rigora",
  ...["status", "diff", "log", "show", "add", "commit"].map((c) => `Bash(git ${c}:*)`),
  `Bash(git push -u origin ${branch})`,
  `Bash(git push origin ${branch})`,
  "Bash(gh pr create:*)",
  ...["npm ci", "npm install", "pnpm install", "pnpm install --frozen-lockfile", "yarn", "yarn install", "yarn install --frozen-lockfile", "bun install"].map((c) => `Bash(${c})`),
  ...["npm test", "npm run", "pnpm test", "pnpm run", "pnpm typecheck", "pnpm lint", "yarn test", "yarn run", "bun test", "bun run"].map((c) => `Bash(${c}:*)`),
];

export function claudeArgs(root: string, branch: string): string[] {
  const [command, ...args] = rigoraCommand();
  const mcp = JSON.stringify({ mcpServers: { rigora: { command, args: [...args, "mcp", root] } } });
  return ["-p", "--permission-mode", "acceptEdits", "--strict-mcp-config", "--mcp-config", mcp, "--allowedTools", ...allowedTools(branch)];
}

export const runPrompt = (task: { id: string; prompt: string }) => {
  const branch = branchOf(task.id);
  return `${taskPrompt(task)}\n\nRigora heeft je zelf gestart; er kijkt niemand mee, dus vraag niets en kies zelf. Je werkt in een eigen worktree op branch ${branch}. Commit je werk, push met \`git push -u origin ${branch}\` en open een pull request met \`gh pr create\`. Merge niet. Lukt pushen of de PR niet, meld dan done met branch ${branch} zonder pr.`;
};

export type Spawn = (bin: string, args: string[], cwd: string, input: string) => { done: Promise<{ code: number | null; output: string }>; kill: () => void };

const liveSpawn: Spawn = (bin, args, cwd, input) => {
  const child = spawn(bin, args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, stdio: ["pipe", "pipe", "pipe"] });
  let output = "";
  const keep = (b: Buffer) => (output = (output + b.toString()).slice(-4000));
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  child.stdin.end(input); // -p reads the prompt from stdin: no length or quoting limits of the command line
  const timer = setTimeout(() => child.kill(), 60 * 60_000);
  const done = new Promise<{ code: number | null; output: string }>((resolve) => {
    child.on("error", (e) => (clearTimeout(timer), resolve({ code: -1, output: e.message })));
    child.on("close", (code) => (clearTimeout(timer), resolve({ code, output })));
  });
  return { done, kill: () => child.kill() };
};

const git = (cwd: string, args: string[]) => promisify(execFile)("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
const lastLine = (s: string) => s.trim().split("\n").pop()?.trim().slice(0, 200) ?? "";

const queues = new Map<string, Promise<unknown>>(); // one run per project at a time
const scheduled = new Set<string>();
const running = new Map<string, () => void>();

// Queues a task for Claude. Returns false when Claude Code or Git is missing: the task then waits for a client the user starts.
export async function startTask(root: string, id: string, deps: { bin?: string; spawn?: Spawn } = {}): Promise<boolean> {
  const bin = deps.bin ?? findBin("claude");
  if (!bin || !(await readGit(root))) return false;
  if (scheduled.has(id)) return true;
  scheduled.add(id);
  const next = (queues.get(root) ?? Promise.resolve()).then(() => runOne(root, id, bin, deps.spawn ?? liveSpawn)).finally(() => scheduled.delete(id));
  queues.set(root, next.catch(() => {}));
  return true;
}

// The waiting tasks of a project, for example after the app was closed.
export async function pickUpTasks(root: string, deps?: { bin?: string; spawn?: Spawn }): Promise<void> {
  for (const t of await readTasks(root)) if (t.state === "queue") await startTask(root, t.id, deps);
}

export const killTask = (id: string) => running.get(id)?.();

async function runOne(root: string, id: string, bin: string, run: Spawn): Promise<void> {
  const task = (await readTasks(root)).find((t) => t.id === id);
  if (task?.state !== "queue") return; // stopped meanwhile, or a client the user started took it
  const branch = branchOf(id);
  const dir = worktreeOf(root, id);
  try {
    const local = await readGit(root);
    await git(root, ["worktree", "add", "-b", branch, dir, local?.defaultBranch ?? "HEAD"]);
  } catch (e) {
    await reportTask(root, id, { failed: `Geen worktree: ${lastLine(String((e as { stderr?: string }).stderr || (e as Error).message))}` });
    return;
  }
  await reportTask(root, id, { branch }, "claude-code");
  const child = run(bin, claudeArgs(root, branch), dir, runPrompt(task));
  running.set(id, child.kill);
  const { code, output } = await child.done.finally(() => running.delete(id));
  const after = (await readTasks(root)).find((t) => t.id === id);
  if (after && (after.state === "queue" || after.state === "run")) await reportTask(root, id, { failed: lastLine(output) || `Claude Code stopte zonder te melden (code ${code})` });
  // The branch keeps the work; the folder only goes when the task finished, so a failed run can still be looked at.
  if ((after?.state === "pr" || after?.state === "done") && existsSync(dir)) await git(root, ["worktree", "remove", "--force", dir]).catch(() => {});
}
