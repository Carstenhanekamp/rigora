import type { ClaudeTask } from "@rigora/protocol";
import { expect, it } from "vitest";
import { cut, snapshotOf, trayTitle } from "./tray.ts";

const NOW = new Date(2026, 11, 18, 10, 0).getTime();
const task = (over: Partial<ClaudeTask>): ClaudeTask => ({ id: "t1", title: "AI visibility: Welke vragen stellen klanten?", prompt: "", issues: [], state: "run", created: NOW, updated: NOW, ...over });
const steps = ["a", "b", "c", "d", "e"];

it("shows each state of the States board", () => {
  const idle = snapshotOf("acme", [], [], NOW);
  expect(trayTitle(idle)).toEqual({ title: "", look: "idle" });

  const one = snapshotOf("acme", [task({ steps, done: 0 })], [], NOW);
  expect(trayTitle(one)).toEqual({ title: "AI visibility: Welke vragen… 1/5", look: "busy" });

  const more = snapshotOf("acme", [task({ steps, done: 0 })], [{ label: "Crawling site", detail: "2 min" }, { label: "Building previews", detail: "running" }], NOW);
  expect(trayTitle(more).title).toBe("AI visibility: Welke vragen… 1/5 +2");

  const job = snapshotOf("acme", [], [{ label: "Crawling site", detail: "running" }], NOW);
  expect(trayTitle(job)).toEqual({ title: "Crawling site", look: "busy" });

  expect(trayTitle(snapshotOf("acme", [task({ state: "pr" })], [], NOW))).toEqual({ title: "Ready for review", look: "attention" });
  expect(trayTitle(snapshotOf("acme", [task({ state: "draft" })], [], NOW)).title).toBe("Your turn");
  expect(trayTitle(idle, true)).toEqual({ title: "Done", look: "done" });
});

it("leads with the running task, lists the rest and counts what finished today", () => {
  const s = snapshotOf(
    "acme",
    [task({ steps, done: 2 }), task({ id: "t2", title: "Fix alt text", state: "check" }), task({ id: "t3", title: "Next", state: "queue" }), task({ id: "t4", state: "done" }), task({ id: "t5", state: "done", updated: NOW - 86_400_000 })],
    [],
    NOW,
  );
  expect(s.lead).toMatchObject({ state: "run", done: 2, steps });
  expect(trayTitle(s).title).toMatch(/ 3\/5 \+1$/);
  expect(s.jobs).toEqual([{ id: "t2", label: "Fix alt text", detail: "checking" }]);
  expect(s.next).toEqual({ id: "t3", title: "Next" });
  expect(snapshotOf("acme", [task({ state: "plan" })], [], NOW).waiting).toMatchObject({ id: "t1", state: "plan" });
  expect(s.doneToday).toBe(1);
});

it("cuts long titles at 28 characters", () => {
  expect(cut("short")).toBe("short");
  expect(cut("x".repeat(40))).toHaveLength(28);
});
