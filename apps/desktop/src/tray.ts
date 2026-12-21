import type { ClaudeTask } from "@rigora/protocol";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { isMac } from "./shortcuts.ts";

// Rigora in the macOS menu bar (plan 0066, decision 0097): the main window sends what runs to Rust, which sets the
// item's icon and title and passes the snapshot on to the panel window. Nothing new is read: it is the Bezig list.
export interface TraySnapshot {
  project?: string;
  lead?: { id: string; title: string; state: "run" | "check"; steps: string[]; done: number; branch?: string };
  jobs: { id?: string; label: string; detail: string }[]; // id: a task, which a click opens; other Claude tasks that run, then the sidecar's own work
  next?: { id: string; title: string }; // the first queued task
  waiting?: { id: string; title: string; state: "plan" | "draft" | "pr" };
  doneToday: number;
}
export type TrayLook = "idle" | "busy" | "attention" | "done";

const CUT = 28; // the menu bar is shared with other apps
export const cut = (s: string, n = CUT) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const stepOf = (t: { steps?: string[]; done?: number }) => (t.steps?.length ? `${Math.min((t.done ?? 0) + 1, t.steps.length)}/${t.steps.length}` : "");

// tasks: sorted as useTasks sorts them, running before checking.
export function snapshotOf(project: string | undefined, tasks: ClaudeTask[], activity: { label: string; detail: string }[], now = Date.now()): TraySnapshot {
  const [lead, ...others] = tasks.filter((t) => t.state === "run" || t.state === "check");
  const waiting = tasks.find((t) => t.state === "plan" || t.state === "draft" || t.state === "pr");
  const next = tasks.find((t) => t.state === "queue");
  const today = new Date(now).toDateString();
  return {
    project,
    lead: lead && { id: lead.id, title: lead.title, state: lead.state as "run" | "check", steps: lead.steps ?? [], done: lead.done ?? 0, branch: lead.branch },
    jobs: [...others.map((t) => ({ id: t.id, label: t.title, detail: t.state === "check" ? "checking" : stepOf(t) && `step ${stepOf(t).replace("/", " of ")}` })), ...activity],
    next: next && { id: next.id, title: next.title },
    waiting: waiting && { id: waiting.id, title: waiting.title, state: waiting.state as "plan" | "draft" | "pr" },
    doneToday: tasks.filter((t) => t.state === "done" && new Date(t.updated).toDateString() === today).length,
  };
}

// The menu bar item, as on the States board.
export function trayTitle(s: TraySnapshot, justDone = false): { title: string; look: TrayLook } {
  if (s.lead) {
    const step = s.lead.state === "check" ? " checking" : stepOf(s.lead) && ` ${stepOf(s.lead)}`;
    return { title: `${cut(s.lead.title)}${step}${s.jobs.length ? ` +${s.jobs.length}` : ""}`, look: "busy" };
  }
  if (s.jobs.length) return { title: `${cut(s.jobs[0].label)}${s.jobs.length > 1 ? ` +${s.jobs.length - 1}` : ""}`, look: "busy" };
  if (s.waiting) return { title: s.waiting.state === "pr" ? "Ready for review" : s.waiting.state === "plan" ? "Plan ready" : "Your turn", look: "attention" };
  return justDone ? { title: "Done", look: "done" } : { title: "", look: "idle" };
}

// Keeps the menu bar item in step with the snapshot. "Done" shows for 5 s after a task finishes.
export function useTraySync(s: TraySnapshot) {
  const [justDone, setJustDone] = useState(false);
  const before = useRef(s.doneToday);
  useEffect(() => {
    const finished = s.doneToday > before.current;
    before.current = s.doneToday;
    if (!finished) return;
    setJustDone(true);
    const timer = setTimeout(() => setJustDone(false), 5000);
    return () => clearTimeout(timer);
  }, [s.doneToday]);
  const snapshot = JSON.stringify(s);
  useEffect(() => {
    if (!isMac) return;
    const { title, look } = trayTitle(s, justDone);
    // shortcut: Reduce Motion is read on each change, not watched; a switch shows at the next change.
    const animate = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    invoke("tray_state", { title, look, animate, snapshot }).catch(console.error);
  }, [snapshot, justDone]);
}
