import { findBin, readGit } from "@rigora/adapters";
import type { ClaudeTask } from "@rigora/protocol";
import { cacheDir } from "@rigora/index";
import { execFile, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { parseAuthStatus, rigoraCommand } from "./clients.ts";
import { TASK_ID, taskPrompt } from "./taskPrompt.ts";
import { readTasks, reportTask, retryTask, waitNote } from "./tasks.ts";

// Naar Claude starts Claude Code (plan 0033, decision 0035): `claude -p` in its own worktree, with a fixed list of allowed tools.

export const branchOf = (id: string) => `rigora/${id}`;
const prefixOf = (root: string) => `${createHash("sha256").update(root).digest("hex").slice(0, 16)}-`;
export const worktreeOf = (root: string, id: string) => join(cacheDir(), "worktrees", prefixOf(root) + id);
const logOf = (root: string, id: string) => join(cacheDir(), "worktrees", `${prefixOf(root)}${id}.log`);

// Live log: what Claude says and does, one short line per event of `--output-format stream-json`; other lines as they are.
const short = (s: unknown, max = 200) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
export function logLines(line: string): string[] {
  let e: any;
  try {
    e = JSON.parse(line);
  } catch {
    return short(line) ? [short(line)] : [];
  }
  if (e?.type === "result") return [e.is_error ? short(e.result || e.subtype, 300) || "Gestopt met een fout" : "Klaar"];
  if (e?.type !== "assistant") return [];
  return (e.message?.content ?? []).flatMap((c: any): string[] => {
    if (c.type === "text") return short(c.text) ? [short(c.text)] : [];
    if (c.type !== "tool_use") return [];
    const i = c.input ?? {};
    const name = String(c.name).replace(/^mcp__rigora__/, "");
    if (name === "rigora_task") return i.step ? [`Stap ${i.step}`] : i.steps ? [`Plan: ${short(i.steps.join(" · "))}`] : [];
    const what = i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.description;
    return [what ? `${name}: ${short(what, 160)}` : name];
  });
}

// The last lines of a task's log, for Log on the task.
export const readTaskLog = async (root: string, id: string, max = 200): Promise<string[]> =>
  TASK_ID.test(id) ? (await readFile(logOf(root, id), "utf8").catch(() => "")).split("\n").filter(Boolean).slice(-max) : [];

// Folders of tasks that left the list (a week after they ended) go, unless they hold uncommitted work; the branch keeps the commits.
export async function sweepWorktrees(root: string): Promise<void> {
  const base = join(cacheDir(), "worktrees");
  const ids = new Set((await readTasks(root)).map((t) => t.id));
  const ours = (await readdir(base).catch(() => [] as string[])).filter((n) => n.startsWith(prefixOf(root)) && !ids.has(n.slice(prefixOf(root).length).replace(/\.log$/, "")));
  for (const log of ours.filter((n) => n.endsWith(".log"))) await rm(join(base, log), { force: true }).catch(() => {});
  const gone = ours.filter((n) => !n.endsWith(".log"));
  for (const name of gone) {
    const dir = join(base, name);
    const clean = await git(dir, ["status", "--porcelain"]).then((r) => !r.stdout.trim(), () => false);
    if (clean) await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
  if (gone.length) await git(root, ["worktree", "prune"]).catch(() => {});
}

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

// Deny rules win over allow rules from every settings file, so a broad `Bash(git push:*)` in the project's settings cannot
// merge, force-push or deploy for Claude (AGENTS.md section 9). Rigora tools that write into the user's working copy are off too.
export const DENIED = [
  ...["merge", "rebase", "reset", "checkout", "switch", "push --force", "push -f", "push --mirror", "push --all", "push --delete"].map((c) => `Bash(git ${c}:*)`),
  ...["gh pr merge", "gh api", "gh release", "gh repo", "vercel", "netlify", "curl", "wget"].map((c) => `Bash(${c}:*)`),
  "mcp__rigora__rigora_log_decision",
  "mcp__rigora__rigora_blog_draft",
];

export function claudeArgs(root: string, branch: string): string[] {
  const [command, ...args] = rigoraCommand();
  const mcp = JSON.stringify({ mcpServers: { rigora: { command, args: [...args, "mcp", root] } } });
  // Only the project's settings: allow rules in the user's own settings do not reach a run nobody watches.
  return ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits", "--permission-prompts", "none", "--setting-sources", "project", "--strict-mcp-config", "--mcp-config", mcp, "--disallowedTools", ...DENIED, "--allowedTools", ...allowedTools(branch)];
}

export const runPrompt = (task: { id: string; prompt: string }) => {
  const branch = branchOf(task.id);
  return `${taskPrompt(task)}\n\nRigora heeft je zelf gestart; er kijkt niemand mee, dus vraag niets en kies zelf. Roep rigora_task aan zonder path. Je werkt in een eigen worktree op branch ${branch}. Commit je werk, push met \`git push -u origin ${branch}\` en open een pull request met \`gh pr create\`. Merge niet. Lukt pushen of de PR niet, meld dan done met branch ${branch} zonder pr.`;
};

// output: the last log lines, readable; status: only the result and lines that are not Claude's events (errors of Claude Code
// itself), so a sign-in error is not read from Claude's own words; log gets each line as it comes.
export type Spawn = (bin: string, args: string[], cwd: string, input: string, log?: (line: string) => void) => { done: Promise<{ code: number | null; output: string; status?: string }>; kill: () => void };

// The whole tree: Claude starts the MCP server, bash and test runners. Unix: its own process group; Windows: taskkill /T.
const killTree = (pid: number | undefined) => {
  if (!pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  else
    try {
      process.kill(-pid, "SIGTERM");
    } catch {}
};

const liveSpawn: Spawn = (bin, args, cwd, input, log = () => {}) => {
  const child = spawn(bin, args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
  child.stdin.on("error", () => {}); // Claude may exit before it read the prompt
  let output = "";
  let status = "";
  const lines = (stream: NodeJS.ReadableStream) => {
    let rest = "";
    const take = (line: string) => {
      let own = true;
      try {
        own = JSON.parse(line)?.type === "result";
      } catch {}
      logLines(line).forEach((l) => {
        output = `${output}${l}\n`.slice(-4000);
        if (own) status = `${status}${l}\n`.slice(-4000);
        log(l);
      });
    };
    stream.setEncoding("utf8"); // a character split over two chunks stays whole
    stream.on("data", (b: string) => {
      const parts = (rest + b).split("\n");
      rest = parts.pop() ?? "";
      parts.forEach(take);
    });
    stream.on("end", () => rest && take(rest));
  };
  lines(child.stdout);
  lines(child.stderr);
  child.stdin.end(input); // -p reads the prompt from stdin: no length or quoting limits of the command line
  const timer = setTimeout(() => killTree(child.pid), 60 * 60_000);
  const done = new Promise<{ code: number | null; output: string; status: string }>((resolve) => {
    child.on("error", (e) => (clearTimeout(timer), resolve({ code: -1, output: e.message, status: e.message })));
    child.on("close", (code) => (clearTimeout(timer), resolve({ code, output, status })));
  });
  return { done, kill: () => killTree(child.pid) };
};

const git = (cwd: string, args: string[]) => promisify(execFile)("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
const lastLine = (s: string) => s.trim().split("\n").pop()?.trim().slice(0, 200) ?? "";

const queues = new Map<string, Promise<unknown>>(); // one run per project at a time
const scheduled = new Set<string>();
const running = new Map<string, () => void>();

// `claude auth status` prints JSON and exits 1 when signed out; undefined when it cannot tell (an older Claude Code).
const liveSignedIn = (bin: string) =>
  promisify(execFile)(bin, ["auth", "status"], { timeout: 10_000 }).then(
    ({ stdout }) => parseAuthStatus(stdout),
    (e: { stdout?: string }) => parseAuthStatus(String(e.stdout ?? "")),
  );

type Deps = { bin?: string; spawn?: Spawn; signedIn?: (bin: string) => Promise<boolean | undefined> };

// Queues a task for Claude. Returns false when Claude Code or Git is missing, or Claude Code is signed out: the task then
// waits (with a note when signed out) and starts after Inloggen, or a client the user starts takes it.
const SIGNED_OUT = "Wacht tot je inlogt bij Claude Code (MCP en AI-tools)";
// `claude auth status` can say signed in while the login has expired; the run then stops with one of these.
export const isSignedOut = (output: string) => /failed to authenticate|not logged in|claude (auth )?login|invalid api key|oauth token (has )?expired/i.test(output);

export async function startTask(root: string, id: string, deps: Deps = {}): Promise<boolean> {
  const bin = deps.bin ?? findBin("claude");
  if (!bin || !(await readGit(root))) return false;
  if ((await (deps.signedIn ?? liveSignedIn)(bin)) === false) {
    await waitNote(root, id, SIGNED_OUT);
    return false;
  }
  if (scheduled.has(id)) return true;
  scheduled.add(id);
  const next = (queues.get(root) ?? Promise.resolve()).then(() => runOne(root, id, bin, deps.spawn ?? liveSpawn)).finally(() => scheduled.delete(id));
  queues.set(root, next.catch(() => {}));
  return true;
}

// When a project opens: a run Rigora started that is not running now was cut off by closing the app; waiting tasks start.
export async function pickUpTasks(root: string, deps?: Deps): Promise<void> {
  for (const t of await readTasks(root)) {
    if (t.state === "run" && t.branch === branchOf(t.id) && !scheduled.has(t.id)) await reportTask(root, t.id, { failed: "Onderbroken: Rigora werd gesloten. Het werk tot dan staat op de branch." });
    if (t.state === "queue") await startTask(root, t.id, deps);
  }
}

// Meldingen (plan 0036): the app hears once when a run it started ends in pr, done or failed.
let ended: (root: string, task: ClaudeTask) => void = () => {};
export const onTaskEnd = (listener: typeof ended) => void (ended = listener);
// A listener error must not turn a finished task into a failed one.
const tellEnd = (root: string, task?: ClaudeTask) => {
  try {
    if (task && task.state !== "stopped") ended(root, task);
  } catch {
    /* the notification is lost, the task stays as it is */
  }
};

export const killTask = (id: string) => running.get(id)?.();
// shortcut: a sidecar that is killed hard leaves Claude running; it only stops on a normal quit. Add a guard process like devserver's if that shows up.
export const killAllTasks = () => [...running.values()].forEach((kill) => kill());

// Any error after the task was taken makes it Mislukt, so it never stays waiting or running for nothing.
const runOne = (root: string, id: string, bin: string, run: Spawn) =>
  runTaskOnce(root, id, bin, run).catch((e: Error) =>
    reportTask(root, id, { failed: lastLine(e.message) || "Onbekende fout" }).then(
      (r) => tellEnd(root, r.task),
      () => {},
    ),
  );

async function runTaskOnce(root: string, id: string, bin: string, run: Spawn): Promise<void> {
  const task = (await readTasks(root)).find((t) => t.id === id);
  if (task?.state !== "queue") return; // stopped meanwhile, or a client the user started took it
  await sweepWorktrees(root).catch(() => {});
  const branch = branchOf(id);
  const dir = worktreeOf(root, id);
  try {
    const main = (await readGit(root))?.defaultBranch ?? "HEAD";
    // From GitHub's copy when there is one, so the PR does not start from an old local main.
    const base = await git(root, ["rev-parse", "--verify", "--quiet", `origin/${main}`]).then(() => `origin/${main}`, () => main);
    // Opnieuw: the folder or branch of the last run is reused, so its work goes on.
    const known = await git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]).then(() => true, () => false);
    if (!existsSync(dir)) await git(root, ["worktree", "add", ...(known ? [dir, branch] : ["--no-track", "-b", branch, dir, base])]);
  } catch (e) {
    tellEnd(root, (await reportTask(root, id, { failed: `Geen worktree: ${lastLine(String((e as { stderr?: string }).stderr || (e as Error).message))}` })).task);
    return;
  }
  // Running from here on, so no other client takes it as "next"; a stop click during `worktree add` ends it here.
  if ((await reportTask(root, id, { start: true, branch }, "claude-code")).closed) return;
  const file = logOf(root, id);
  let writing = appendFile(file, `— ${new Date().toLocaleString("nl-NL")} gestart\n`).catch(() => {});
  const child = run(bin, claudeArgs(root, branch), dir, runPrompt(task), (line) => void (writing = writing.then(() => appendFile(file, `${line}\n`)).catch(() => {})));
  running.set(id, child.kill);
  const { code, output, status } = await child.done.finally(() => running.delete(id));
  await writing;
  let after = (await readTasks(root)).find((t) => t.id === id);
  if (after && (after.state === "queue" || after.state === "run")) after = (await reportTask(root, id, { failed: lastLine(output.replace(/^Klaar$/gm, "")) || `Claude Code stopte zonder te melden (code ${code})` })).task;
  // Signed out: not the task's fault. It waits again and starts after Inloggen, like a task sent while signed out.
  if (after?.state === "failed" && code !== 0 && isSignedOut(status ?? output)) {
    await retryTask(root, id);
    await waitNote(root, id, SIGNED_OUT);
    return;
  }
  tellEnd(root, after);
  // The branch keeps the work; the folder only goes when the task finished with nothing uncommitted, so no edit is lost.
  // Delete and prune rather than `worktree remove`: on Windows git may not match a short (8.3) temp path to the worktree.
  // Folders of failed and stopped runs stay for Opnieuw; sweepWorktrees removes them once the task has left the list.
  const clean = await git(dir, ["status", "--porcelain"]).then((r) => !r.stdout.trim(), () => false);
  if ((after?.state === "pr" || after?.state === "done") && clean && existsSync(dir)) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    await git(root, ["worktree", "prune"]).catch(() => {});
  }
}
