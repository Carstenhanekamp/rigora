import { findBin, GhMissing, ghRun, killTree, readGit, type Run } from "@rigora/adapters";
import type { ClaudeTask } from "@rigora/protocol";
import { cacheDir } from "@rigora/index";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { parseAuthStatus, rigoraCommand } from "./clients.ts";
import type { Profile } from "./tools.ts";
import { parseReview, reviewArgs, reviewPrompt } from "./reviewTask.ts";
import { branchOf, isOurs, isPackageTask, RUN_DEFAULTS, runOptionsOf, TASK_ID, taskPrompt, type RunOptions } from "./taskPrompt.ts";
import { readTasks, recheckTask, reportTask, retryTask, updateCheck, waitNote } from "./tasks.ts";
import { git, isClean, verifyTask, type Pkg, type Review } from "./verifyTask.ts";

// Naar Claude starts Claude Code (plan 0033, decision 0035): `claude -p` in its own worktree, with a fixed list of allowed tools.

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
  if (e?.type === "system" && e.subtype === "init" && e.model) return [`Model: ${short(e.model)}`];
  if (e?.type !== "assistant") return [];
  return (e.message?.content ?? []).flatMap((c: any): string[] => {
    if (c.type === "text") return short(c.text) ? [short(c.text)] : [];
    if (c.type !== "tool_use") return [];
    const i = c.input ?? {};
    const name = String(c.name).replace(/^mcp__rigora__/, "");
    if (name === "StructuredOutput") return []; // the answer of the second review, shown as what is open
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
  const ours = (await readdir(base).catch(() => [] as string[])).filter((n) => n.startsWith(prefixOf(root)) && !ids.has(n.slice(prefixOf(root).length).replace(/\.log$|-check$/, "")));
  for (const log of ours.filter((n) => n.endsWith(".log"))) await rm(join(base, log), { force: true }).catch(() => {});
  const gone = ours.filter((n) => !n.endsWith(".log"));
  for (const name of gone) {
    const dir = join(base, name);
    if (await isClean(dir)) await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
  if (gone.length) await git(root, ["worktree", "prune"]).catch(() => {});
}

// Nobody is there to answer a question, so everything outside this list is refused. It guards against mistakes, not against a
// hostile prompt: Claude may edit a script and then run it through `npm run` (decision 0035).
// packages: a task about leaks in packages may also look up and change versions (plan 0049).
const PACKAGE_COMMANDS = [
  ...["view", "outdated", "audit", "explain", "ls", "update", "install", "uninstall"].map((c) => `npm ${c}`),
  ...["view", "outdated", "audit", "why", "list", "update", "add", "remove", "install"].map((c) => `pnpm ${c}`),
  ...["info", "outdated", "audit", "why", "upgrade", "up", "add", "remove", "npm info", "npm audit"].map((c) => `yarn ${c}`),
  ...["outdated", "audit", "why", "update", "add", "remove"].map((c) => `bun ${c}`),
];
export const allowedTools = (branch: string, packages = false) => [
  ...(packages ? PACKAGE_COMMANDS.map((c) => `Bash(${c}:*)`) : []),
  "mcp__rigora",
  ...["status", "diff", "log", "show", "add", "commit", "restore"].map((c) => `Bash(git ${c}:*)`),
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
  ...["gh pr merge", "gh pr ready", "gh api", "gh release", "gh repo", "vercel", "netlify", "curl", "wget", "npm publish", "pnpm publish", "yarn publish", "yarn npm publish", "bun publish"].map((c) => `Bash(${c}:*)`),
  // Never the user's global packages, wherever the flag stands. A `*` in the middle only works without `:*` at the end.
  ...["npm", "pnpm", "yarn", "bun"].flatMap((pm) => ["install", "update", "uninstall", "add", "remove"].flatMap((c) => ["-g", "--global", "--global=true", "--location=global", "--location global"].flatMap((flag) => [`Bash(${pm} ${c} ${flag}:*)`, `Bash(${pm} ${c} * ${flag})`, `Bash(${pm} ${c} * ${flag} *)`]))),
  "Bash(yarn global:*)",
  "mcp__rigora__rigora_log_decision",
  "mcp__rigora__rigora_blog_draft",
  "mcp__rigora__rigora_content_draft",
];

// Instellingen, sent by the app at start and on a change (plan 0048).
let options: RunOptions = RUN_DEFAULTS;
export const setRunOptions = (v: Parameters<typeof runOptionsOf>[0]) => void (options = runOptionsOf(v));

// profile: the MCP profile for this run, when it is not the project's (a Blog or Content task reads Payload, plan 0061).
export function claudeArgs(root: string, branch: string, packages = false, { model, effort } = options, profile?: Profile): string[] {
  const [command, ...args] = rigoraCommand();
  const mcp = JSON.stringify({ mcpServers: { rigora: { command, args: [...args, "mcp", root], ...(profile ? { env: { RIGORA_PROFILE: profile } } : {}) } } });
  // Only the project's settings: allow rules in the user's own settings do not reach a run nobody watches.
  return ["-p", "--model", model, "--effort", effort, "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits", "--permission-prompts", "none", "--setting-sources", "project", "--strict-mcp-config", "--mcp-config", mcp, "--disallowedTools", ...DENIED, "--allowedTools", ...allowedTools(branch, packages)];
}

// A Content fill task (plan 0061) reads the record through rigora_content, which only the design profile has.
const isContentTask = (task: { issues?: string[] }) => !!task.issues?.some((k) => k.startsWith("content:"));

export const runPrompt = (task: { id: string; prompt: string; issues?: string[] }) => {
  const branch = branchOf(task.id);
  return `${taskPrompt(task)}

Rigora heeft je zelf gestart; er kijkt niemand mee, dus vraag niets en kies zelf. Roep rigora_task aan zonder path${isContentTask(task) ? "" : ", en rigora_list_security_issues met als path het volledige pad van je eigen werkmap: zonder path lees je de map van de gebruiker, waar jouw wijziging niet in zit"}. Je werkt in een eigen worktree op branch ${branch}.

Zo werk je:
- Installeer eerst de dependencies volgens de lockfile (bijvoorbeeld \`npm ci\` of \`pnpm install\`).
- Toegestaan zijn: bestanden lezen en bewerken, \`git status/diff/log/show/add/commit/restore\`, installeren, ${isPackageTask({ issues: task.issues ?? [] }) ? "pakketten opzoeken en bijwerken (\`npm view/outdated/audit/update/install\` of hetzelfde met pnpm, yarn of bun), " : ""}en de scripts uit package.json. Elk ander commando wordt geweigerd, ook als deel van een samengesteld commando. Probeer het dan niet op een andere manier.
- Draai daarna lint, typecheck, tests en build, voor zover het project ze heeft, en los op wat jouw wijziging stukmaakt.
- Laat niets ongecommit achter: zet bestanden die een build of installatie heeft veranderd terug met \`git restore\`.
- Commit je werk, push met \`git push -u origin ${branch}\` en open de pull request als concept met \`gh pr create --draft\`. Kent de repository geen concepten, open dan een gewone. Merge niet en zet de PR niet zelf op klaar: dat doet Rigora na de eigen checks.
- Gebruik in de PR-tekst geen regels die met # beginnen: Claude Code weigert het commando dan.
- Zet in de PR-tekst per punt uit de opdracht: opgelost, niet opgelost (waarom) of bewust zo gelaten (waarom). Schrijf niet dat een check slaagt als je hem niet hebt gedraaid.
- Moet iemand iets doen voordat dit live gaat (een migratie, rechten op een map, een nieuwe variabele)? Zet het in de PR-tekst én geef het bij done mee in deploy.
- Lukt pushen of de PR niet, meld dan done met branch ${branch} zonder pr.`;
};

// output: the last log lines, readable; status: only the result and lines that are not Claude's events (errors of Claude Code
// itself), so a sign-in error is not read from Claude's own words; result: the answer to --json-schema; log gets each line as it comes.
export type Spawn = (bin: string, args: string[], cwd: string, input: string, log?: (line: string) => void) => { done: Promise<{ code: number | null; output: string; status?: string; result?: unknown }>; kill: () => void };

const liveSpawn: Spawn = (bin, args, cwd, input, log = () => {}) => {
  const child = spawn(bin, args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
  child.stdin.on("error", () => {}); // Claude may exit before it read the prompt
  let output = "";
  let status = "";
  let result: unknown;
  const lines = (stream: NodeJS.ReadableStream) => {
    let rest = "";
    const take = (line: string) => {
      let own = true;
      try {
        const e = JSON.parse(line);
        own = e?.type === "result";
        if (own) result = e.structured_output;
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
  const done = new Promise<{ code: number | null; output: string; status: string; result?: unknown }>((resolve) => {
    child.on("error", (e) => (clearTimeout(timer), resolve({ code: -1, output: e.message, status: e.message })));
    child.on("close", (code) => (clearTimeout(timer), resolve({ code, output, status, result })));
  });
  return { done, kill: () => killTree(child.pid) };
};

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

type Deps = { bin?: string; spawn?: Spawn; signedIn?: (bin: string) => Promise<boolean | undefined>; pkg?: Pkg; gh?: Run };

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
  enqueue(root, id, () => runTaskOnce(root, id, bin, deps));
  return true;
}

// Opnieuw controleren on a draft, after the user worked on it.
export async function checkTask(root: string, id: string, deps: Deps = {}): Promise<ClaudeTask> {
  const task = await recheckTask(root, id);
  scheduled.delete(id); // the run before may still be removing its folder; the check waits for that in the queue
  enqueue(root, id, () => checkOnce(root, id, deps));
  return task;
}

// Any error after the task was taken ends it, so it never stays waiting, running or checking for nothing.
function enqueue(root: string, id: string, work: () => Promise<void>) {
  if (scheduled.has(id)) return;
  scheduled.add(id);
  const failed = async (e: Error) => {
    const note = lastLine(e.message) || "Onbekende fout";
    const { task, closed } = await reportTask(root, id, { failed: note });
    tellEnd(root, closed && task.state === "check" ? await updateCheck(root, id, { state: "draft", note }) : task);
  };
  const next = (queues.get(root) ?? Promise.resolve()).then(work).catch(failed).catch(() => {}).finally(() => scheduled.delete(id));
  queues.set(root, next);
}

// When a project opens: a run Rigora started that is not running now was cut off by closing the app; waiting tasks start.
export async function pickUpTasks(root: string, deps?: Deps): Promise<void> {
  for (const t of await readTasks(root)) {
    if (t.state === "run" && (t.own || t.branch === branchOf(t.id)) && !scheduled.has(t.id)) await reportTask(root, t.id, { failed: "Onderbroken: Rigora werd gesloten. Het werk tot dan staat op de branch." });
    if (t.state === "queue") await startTask(root, t.id, deps);
    if (t.state === "check") enqueue(root, t.id, () => checkOnce(root, t.id, deps ?? {})); // cut off while Rigora checked: again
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

// From GitHub's copy when there is one, so the PR does not start from an old local main.
async function baseOf(root: string): Promise<string> {
  const main = (await readGit(root))?.defaultBranch ?? "HEAD";
  return git(root, ["rev-parse", "--verify", "--quiet", `origin/${main}`]).then(() => `origin/${main}`, () => main);
}

// How many commits the task made; 1 when Git cannot tell, so it is checked.
const aheadOf = (dir: string, base: string) => git(dir, ["rev-list", "--count", `${base}..HEAD`]).then((r) => Number(r.stdout), () => 1);

// The task's folder. Opnieuw: the folder or branch of the last run is reused, so its work goes on.
async function folderOf(root: string, id: string, base: string): Promise<string> {
  const branch = branchOf(id);
  const dir = worktreeOf(root, id);
  if (existsSync(dir)) return dir;
  await git(root, ["worktree", "prune"]).catch(() => {}); // a folder removed by hand
  const known = await git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]).then(() => true, () => false);
  await git(root, ["worktree", "add", ...(known ? [dir, branch] : ["--no-track", "-b", branch, dir, base])]).catch((e: { stderr?: string; message: string }) => {
    throw new Error(`Geen worktree: ${lastLine(String(e.stderr || e.message))}`);
  });
  return dir;
}

// Verder in Claude Code: the folder to open, made again when it was removed after Klaar voor review.
export async function taskFolder(root: string, id: string): Promise<string> {
  const task = (await readTasks(root)).find((t) => t.id === id);
  if (!task) throw new Error(`Geen taak ${id}`);
  if (!isOurs(task)) throw new Error(`Deze taak staat op een eigen branch (${task.branch ?? "onbekend"}), niet in een map van Rigora`);
  return folderOf(root, id, await baseOf(root));
}

// Lines go into the log one after another, in order.
function logger(root: string, id: string) {
  const file = logOf(root, id);
  let writing: Promise<void> = Promise.resolve();
  return (line: string) => (writing = writing.then(() => appendFile(file, `${line}\n`)).catch(() => {}));
}

async function runTaskOnce(root: string, id: string, bin: string, deps: Deps): Promise<void> {
  const task = (await readTasks(root)).find((t) => t.id === id);
  if (task?.state !== "queue") return; // stopped meanwhile, or a client the user started took it
  await sweepWorktrees(root).catch(() => {});
  const branch = branchOf(id);
  const dir = await folderOf(root, id, await baseOf(root));
  // Running from here on, so no other client takes it as "next"; a stop click during `worktree add` ends it here.
  if ((await reportTask(root, id, { start: true, branch, own: true }, "claude-code")).closed) return;
  const log = logger(root, id);
  void log(`— ${new Date().toLocaleString("nl-NL")} gestart`);
  const child = (deps.spawn ?? liveSpawn)(bin, claudeArgs(root, branch, isPackageTask(task), undefined, isContentTask(task) ? "design" : undefined), dir, runPrompt(task), log);
  running.set(id, child.kill);
  const { code, output, status } = await child.done.finally(() => running.delete(id));
  await log("— Claude Code is gestopt");
  let after = (await readTasks(root)).find((t) => t.id === id);
  // Claude ended well and left commits but forgot to report: the work counts, so Rigora checks it.
  if (after?.state === "run" && code === 0 && (await aheadOf(dir, await baseOf(root)))) after = (await reportTask(root, id, { done: true })).task;
  if (after && (after.state === "queue" || after.state === "run")) after = (await reportTask(root, id, { failed: lastLine(output.replace(/^Klaar$/gm, "")) || `Claude Code stopte zonder te melden (code ${code})` })).task;
  // Signed out: not the task's fault. It waits again and starts after Inloggen, like a task sent while signed out.
  if (after?.state === "failed" && code !== 0 && isSignedOut(status ?? output)) {
    await retryTask(root, id);
    await waitNote(root, id, SIGNED_OUT);
    return;
  }
  if (after?.state === "check") after = await prove(root, id, deps);
  tellEnd(root, after);
  // The branch keeps the work; the folder only goes when the task finished with nothing uncommitted, so no edit is lost.
  // Delete and prune rather than `worktree remove`: on Windows git may not match a short (8.3) temp path to the worktree.
  // Folders of drafts, failed and stopped runs stay; sweepWorktrees removes them once the task has left the list.
  if ((after?.state === "pr" || after?.state === "done") && existsSync(dir) && (await isClean(dir))) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    await git(root, ["worktree", "prune"]).catch(() => {});
  }
}

// Checks again without Claude. The folder stays: the user may have Claude Code open in it.
const checkOnce = async (root: string, id: string, deps: Deps): Promise<void> => tellEnd(root, await prove(root, id, deps));

// Rigora's own checks (plan 0048), then the PR on klaar or back to concept. undefined: stopped, or cut off by closing the app.
async function prove(root: string, id: string, deps: Deps): Promise<ClaudeTask | undefined> {
  const stop = new AbortController();
  running.set(id, () => stop.abort()); // before anything else, so no click on Stoppen falls in between
  const branch = branchOf(id);
  const log = logger(root, id);
  const end = async (state: "pr" | "done" | "draft", note?: string, checks?: ClaudeTask["checks"]) => {
    await log(state === "draft" ? `Rigora: concept, ${note}` : "Rigora: klaar");
    return updateCheck(root, id, { state, note, checks });
  };
  try {
    const task = (await readTasks(root)).find((t) => t.id === id);
    if (task?.state !== "check") return undefined;
    const base = await baseOf(root);
    const dir = await folderOf(root, id, base);
    if (!(await aheadOf(dir, base)) && (await isClean(dir))) return await end("done"); // nothing was changed, so there is nothing to prove
    const say = async (line: string, now?: string) => {
      if (stop.signal.aborted) return;
      await log(line);
      if (now) await updateCheck(root, id, { note: now });
    };
    const prefix = (await git(root, ["rev-parse", "--show-prefix"])).stdout.trim();
    // The branch, not what Claude reported as PR: a value from a client never becomes an argument of gh.
    const gh = deps.gh ?? ghRun;
    const mark = (...undo: string[]) => gh(["pr", "ready", branch, ...undo], dir);
    // Opnieuw controleren on a PR that was merged in the meantime: the task is over.
    if (task.pr && (await gh(["pr", "view", branch, "--json", "state", "--jq", ".state"], dir).catch(() => "")).trim() === "MERGED") return await end("done");
    let unsure: string | undefined;
    if (!task.pr) {
      // Claude did not name a PR; there may be one, and then it is still a draft. Without GitHub or a login there is none:
      // Claude uses the same gh.
      const found = await gh(["pr", "list", "--head", branch, "--state", "open", "--json", "url", "--jq", ".[0].url // \"\""], dir).catch((e: Error) => {
        if (!(e instanceof GhMissing) && !/no git remotes|none of the git remotes|auth login|GH_TOKEN/i.test(e.message)) unsure = "niet zeker of er een PR is: GitHub antwoordt niet";
        return "";
      });
      task.pr = found.trim() || undefined;
      if (task.pr) await updateCheck(root, id, { pr: task.pr });
    }
    // A fresh Claude that only reads, on the commit the checks just passed on.
    const review: Review = async (at, _commit, checks) => {
      const none = (why: string) => ({ ok: false, deploy: [], open: [`de tweede review lukte niet: ${why}`] });
      const bin = deps.bin ?? findBin("claude");
      if (!bin) return none("Claude Code niet gevonden");
      const from = (await git(at, ["merge-base", base, "HEAD"])).stdout.trim();
      const body = task.pr ? await gh(["pr", "view", branch, "--json", "body", "--jq", ".body"], at).catch(() => "") : "";
      const child = (deps.spawn ?? liveSpawn)(bin, reviewArgs(options, DENIED), at, reviewPrompt(task, from, checks, body), log);
      stop.signal.addEventListener("abort", child.kill, { once: true });
      if (stop.signal.aborted) child.kill();
      const { output, status, result } = await child.done;
      const found = parseReview(result);
      if (!found) return none(isSignedOut(status ?? output) ? "log eerst in bij Claude Code" : lastLine((status ?? output).replace(/^Klaar$/gm, "")) || "geen antwoord");
      return { ok: !found.blocking.length, open: found.blocking, deploy: found.deploy };
    };
    const { checks, open, deploy } = await verifyTask(dir, { base, branch, pr: !!task.pr, prefix }, say, deps.pkg, stop.signal, options.review ? review : undefined);
    if (stop.signal.aborted) return undefined;
    if (unsure) open.push(unsure);
    // Read again: a check on a click keeps what was found before, without doubles.
    const before = (await readTasks(root)).find((t) => t.id === id)?.deploy ?? [];
    const all = [...new Set([...before, ...deploy])].slice(0, 12);
    if (all.length) await updateCheck(root, id, { deploy: all });
    if (!open.length && task.pr) await mark().catch((e: Error) => open.push(`de checks zijn groen, maar de PR op klaar zetten lukte niet: ${lastLine(e.message)}`));
    else if (task.pr) await mark("--undo").catch(() => {}); // a repository without drafts; the task says it is not ready
    return await end(open.length ? "draft" : task.pr ? "pr" : "done", open.length ? open.join(" · ") : undefined, checks);
  } finally {
    running.delete(id);
  }
}
