import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { allowedTools, claudeArgs, DENIED, isSignedOut, logLines, readTaskLog, onTaskEnd, pickUpTasks, runPrompt, setRunOptions, startTask, sweepWorktrees, worktreeOf, type Spawn } from "./runTask.ts";
import { addTask, readTasks, reportTask, retryTask } from "./tasks.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-run-"));

setRunOptions({ review: false }); // the second review has its own tests
const signedIn = async () => true;
const repo = () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-run-root-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: root });
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "package.json"), '{"scripts":{"test":"vitest"}}');
  git("add", ".");
  git("commit", "-q", "-m", "start");
  return { root, git };
};
const settled = async (root: string, id: string) => {
  for (let i = 0; i < 4000; i++) {
    const t = (await readTasks(root)).find((x) => x.id === id);
    if (t && !["queue", "run", "check"].includes(t.state)) return t;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("task did not settle");
};

it("lets Claude push only its own branch and talk only to Rigora's MCP server", () => {
  const args = claudeArgs("/p", "rigora/tabc123");
  expect(args.slice(0, 8)).toEqual(["-p", "--model", "opus", "--effort", "high", "--output-format", "stream-json", "--verbose"]);
  args.splice(1, 7);
  expect(args.slice(0, 9)).toEqual(["-p", "--permission-mode", "acceptEdits", "--permission-prompts", "none", "--setting-sources", "project", "--strict-mcp-config", "--mcp-config"]);
  expect(JSON.parse(args[9]).mcpServers.rigora.args.slice(-2)).toEqual(["mcp", "/p"]);
  expect(JSON.parse(args[9]).mcpServers.rigora.env).toBeUndefined();
  const blog = claudeArgs("/p", "rigora/tabc123", false, undefined, "design"); // a Content task reads Payload
  expect(JSON.parse(blog[blog.indexOf("--mcp-config") + 1]).mcpServers.rigora.env).toEqual({ RIGORA_PROFILE: "design" });
  expect(args.slice(args.indexOf("--disallowedTools") + 1, args.indexOf("--allowedTools"))).toEqual(DENIED);
  expect(DENIED).toEqual(expect.arrayContaining(["Bash(gh pr merge:*)", "Bash(git push --force:*)", "Bash(git merge:*)", "mcp__rigora__rigora_log_decision", "mcp__rigora__rigora_content_draft", "mcp__rigora__rigora_blog_draft"]));
  const tools = allowedTools("rigora/tabc123");
  expect(tools).toContain("Bash(git push -u origin rigora/tabc123)");
  expect(tools.some((t) => /git push:\*|git reset|gh pr merge|Bash\(\*?\)$/.test(t))).toBe(false);
  expect(runPrompt({ id: "tabc123", prompt: "Los het op." })).toMatch(/Rigora task tabc123[\s\S]*rigora_list_security_issues with the full path[\s\S]*Do not merge/);
  expect(runPrompt({ id: "tabc123", prompt: "Vul aan.", issues: ["content:projects:1"] })).not.toMatch(/rigora_list_security_issues/); // not in the design profile
});

it("runs Claude in a worktree on rigora/<id>, keeps the branch and removes the folder when done", async () => {
  const { root, git } = repo();
  const task = await addTask(root, "Fix", "Los het op.");
  let seen: { cwd: string; input: string } | undefined;
  const spawn: Spawn = (_bin, _args, cwd, input, log) => {
    seen = { cwd, input };
    log?.("Bash: npm test");
    const done = (async () => {
      await reportTask(root, task.id, { start: true, steps: ["Fixen"] });
      writeFileSync(join(cwd, "fix.txt"), "fixed\n");
      execFileSync("git", ["add", "fix.txt"], { cwd });
      execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "fix"], { cwd });
      await reportTask(root, task.id, { done: true });
      return { code: 0, output: "" };
    })();
    return { done, kill: () => {} };
  };
  const ended: string[] = [];
  onTaskEnd((_root, t) => ended.push(`${t.id}:${t.state}`));
  // No GitHub here: the real gh answers differently per runner (slow or with another message on Windows).
  expect(await startTask(root, task.id, { bin: "claude", spawn, signedIn, pkg: async () => ({ code: 0, output: "" }), gh: async () => "" })).toBe(true);
  const t = await settled(root, task.id);
  expect([t.state, t.branch, t.client, t.note]).toEqual(["done", "rigora/" + task.id, "claude-code", undefined]);
  for (let i = 0; i < 4000 && !ended.length; i++) await new Promise((r) => setTimeout(r, 25));
  expect(ended).toEqual([`${task.id}:done`]); // once, for the notification (plan 0036)
  onTaskEnd(() => {});
  expect(seen?.input).toContain(`Rigora task ${task.id}`);
  expect(await readTaskLog(root, task.id)).toContain("Bash: npm test");
  for (let i = 0; i < 4000 && existsSync(seen!.cwd); i++) await new Promise((r) => setTimeout(r, 25)); // cleanup runs just after done
  expect(existsSync(seen!.cwd)).toBe(false);
  expect(git("log", "-1", "--format=%s", `rigora/${task.id}`).toString().trim()).toBe("fix");
  expect(existsSync(join(root, "fix.txt"))).toBe(false); // the user's working copy is untouched
});

it("marks a run that ends without a report as failed and keeps its folder; runs one task at a time", async () => {
  const { root } = repo();
  const a = await addTask(root, "A", "Doe A.");
  const b = await addTask(root, "B", "Doe B.");
  let busy = 0;
  let most = 0;
  const dirs: string[] = [];
  const spawn: Spawn = (_bin, _args, cwd) => {
    dirs.push(cwd);
    most = Math.max(most, ++busy);
    const done = new Promise<{ code: number; output: string }>((r) => setTimeout(() => (busy--, r({ code: 1, output: "Working…\nAPI fout: limiet bereikt\n" })), 30));
    return { done, kill: () => {} };
  };
  await pickUpTasks(root, { bin: "claude", spawn, signedIn });
  const [ta, tb] = [await settled(root, a.id), await settled(root, b.id)];
  expect([ta.state, ta.note, tb.state]).toEqual(["failed", "API fout: limiet bereikt", "failed"]);
  expect(most).toBe(1);
  expect(dirs.every((d) => existsSync(d))).toBe(true);
});

it("marks a run cut off by closing the app as failed when the project opens again", async () => {
  const { root } = repo();
  const t = await addTask(root, "X", "Doe X.");
  await reportTask(root, t.id, { start: true, branch: `rigora/${t.id}` }, "claude-code");
  await pickUpTasks(root, { bin: "" });
  const [after] = await readTasks(root);
  expect([after.state, after.note]).toEqual(["failed", expect.stringMatching(/^Interrupted/)]);
});

it("waits with a note while Claude Code is signed out, and Try again goes on on the same branch", async () => {
  const { root, git } = repo();
  const t = await addTask(root, "X", "Doe X.");
  expect(await startTask(root, t.id, { bin: "claude", signedIn: async () => false })).toBe(false);
  expect((await readTasks(root))[0]).toMatchObject({ state: "queue", note: expect.stringMatching(/sign in/) });

  const fail: Spawn = () => ({ done: Promise.resolve({ code: 1, output: "kapot" }), kill: () => {} });
  await startTask(root, t.id, { bin: "claude", spawn: fail, signedIn });
  expect((await settled(root, t.id)).state).toBe("failed");
  await retryTask(root, t.id);
  expect((await readTasks(root))[0]).toMatchObject({ state: "queue" });
  expect((await readTasks(root))[0].note).toBeUndefined();
  await startTask(root, t.id, { bin: "claude", spawn: fail, signedIn });
  expect((await settled(root, t.id)).note).toBe("kapot"); // the kept folder and branch were reused, no "No worktree"
  expect(git("branch", "--list", `rigora/${t.id}`).toString()).toContain(t.id);
});

it("puts a run back in the queue when the login of Claude Code expired, without a Failed notice", async () => {
  const { root } = repo();
  const t = await addTask(root, "X", "Doe X.");
  const ends: string[] = [];
  onTaskEnd((_, task) => ends.push(task.state));
  const expired: Spawn = () => ({ done: Promise.resolve({ code: 1, output: "Failed to authenticate: this login reached its time limit. Run `claude auth login`" }), kill: () => {} });
  await startTask(root, t.id, { bin: "claude", spawn: expired, signedIn });
  const waits = (t: { state: string; note?: string }) => t.state === "queue" && !!t.note; // it is failed for a moment first
  for (let i = 0; i < 4000 && !waits((await readTasks(root))[0]); i++) await new Promise((r) => setTimeout(r, 25)); // a fixed wait is too short on a busy Windows runner
  expect((await readTasks(root))[0]).toMatchObject({ state: "queue", note: expect.stringMatching(/sign in/) });
  expect(ends).toEqual([]);
  onTaskEnd(() => {});
  expect(isSignedOut("Error: kapot")).toBe(false);
  expect(isSignedOut("Not logged in · Please run /login")).toBe(true);
});

it("leaves the task waiting without Claude Code or Git", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-run-nogit-"));
  const t = await addTask(root, "X", "Doe X.");
  expect(await startTask(root, t.id, { bin: "claude" })).toBe(false);
  expect(await startTask(repo().root, t.id, { bin: "" })).toBe(false);
  expect((await readTasks(root))[0].state).toBe("queue");
});

it("removes worktree folders of tasks that left the list, but never one with uncommitted work", async () => {
  const { root, git } = repo();
  const gone = worktreeOf(root, "tgone01");
  const dirty = worktreeOf(root, "tdirty1");
  git("worktree", "add", "-q", "-b", "rigora/tgone01", gone);
  git("worktree", "add", "-q", "-b", "rigora/tdirty1", dirty);
  writeFileSync(join(dirty, "b.txt"), "work\n");
  const kept = await addTask(root, "Blijft", "Doe X.");
  const live = worktreeOf(root, kept.id);
  git("worktree", "add", "-q", "-b", `rigora/${kept.id}`, live);
  writeFileSync(`${gone}.log`, "x\n");
  writeFileSync(`${live}.log`, "Bash: ls\n");
  await sweepWorktrees(root);
  expect(existsSync(`${gone}.log`)).toBe(false);
  expect(existsSync(`${live}.log`)).toBe(true);
  expect(existsSync(gone)).toBe(false);
  expect(existsSync(dirty)).toBe(true);
  expect(existsSync(live)).toBe(true);
  expect(execFileSync("git", ["branch", "--list", "rigora/tgone01"], { cwd: root }).toString()).toContain("rigora/tgone01"); // the branch keeps the work
});

it("turns Claude's stream into short log lines", () => {
  const msg = (content: unknown[]) => JSON.stringify({ type: "assistant", message: { content } });
  expect(logLines(msg([{ type: "text", text: "Ik  kijk\neerst naar de lockfile." }]))).toEqual(["Ik kijk eerst naar de lockfile."]);
  expect(logLines(msg([{ type: "tool_use", name: "Bash", input: { command: "npm audit fix" } }]))).toEqual(["Bash: npm audit fix"]);
  expect(logLines(msg([{ type: "tool_use", name: "Edit", input: { file_path: "src/a.ts" } }]))).toEqual(["Edit: src/a.ts"]);
  expect(logLines(msg([{ type: "tool_use", name: "mcp__rigora__rigora_task", input: { step: 2 } }]))).toEqual(["Step 2"]);
  expect(logLines(JSON.stringify({ type: "user", message: {} }))).toEqual([]);
  expect(logLines(JSON.stringify({ type: "result", is_error: true, result: "Failed to authenticate" }))).toEqual(["Failed to authenticate"]);
  expect(logLines(JSON.stringify({ type: "result", is_error: false, result: "x" }))).toEqual(["Done"]);
  expect(logLines("gewone regel")).toEqual(["gewone regel"]);
  expect(logLines("  ")).toEqual([]);
});

it("reads a log only for a real task id", async () => {
  expect(await readTaskLog("/p", "/../../../../etc/x")).toEqual([]);
});

it("does not read a sign-in error from Claude's own words, and never notes Done on a failed task", async () => {
  const { root } = repo();
  const t = await addTask(root, "Login", "Fix de loginpagina.");
  const run: Spawn = () => ({ done: Promise.resolve({ code: 1, output: "Ik zoek op not logged in\nDone\n", status: "Done\n" }), kill: () => {} });
  await startTask(root, t.id, { bin: "claude", spawn: run, signedIn });
  expect(await settled(root, t.id)).toMatchObject({ state: "failed", note: "Ik zoek op not logged in" });
});
