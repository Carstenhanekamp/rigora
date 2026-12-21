import { Button, PanelSkeleton } from "@rigora/ui";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TraySnapshot } from "./tray.ts";

type Load = { state: "loading" } | { state: "ready"; s: TraySnapshot } | { state: "error"; message: string };

// The panel under the Rigora menu bar item (plan 0066, board "Menu bar: open panel"). It runs in its own window and
// only shows what the main window sent; it changes nothing in the project.
export function TrayPanel() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.style.background = document.body.style.background = "transparent";
    const read = (json: string) => json && setLoad({ state: "ready", s: JSON.parse(json) });
    const off = listen<string>("tray", (e) => read(e.payload));
    invoke<string>("tray_snapshot").then(read, (e) => setLoad({ state: "error", message: String(e) }));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && void invoke("tray_hide");
    window.addEventListener("keydown", esc);
    return () => (void off.then((f) => f()), window.removeEventListener("keydown", esc));
  }, []);

  // The window is as tall as what it shows.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = new ResizeObserver(() => void invoke("tray_size", { height: el.offsetHeight }));
    fit.observe(el);
    return () => fit.disconnect();
  }, []);

  const open = (menu?: string) => void invoke("tray_open", { menu });
  const s = load.state === "ready" ? load.s : undefined;
  // A task's row opens that task in the app.
  const name = (text: string, id?: string, style = "") =>
    id ? (
      <button type="button" onClick={() => open(`task:${id}`)} className={`min-w-0 cursor-pointer truncate rounded-(--radius-sm) border-0 bg-transparent p-0 text-left text-inherit outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent-4 ${style}`}>
        {text}
      </button>
    ) : (
      <span className={`truncate ${style}`}>{text}</span>
    );
  const running = s ? (s.lead ? 1 : 0) + s.jobs.length : 0;
  const summary = s && [running && `${running} running`, s.next && "1 up next", s.waiting && (s.waiting.state === "pr" ? "1 ready for review" : "1 waiting for you")].filter(Boolean).join(" · ");

  return (
    <div ref={box} className="overflow-hidden rounded-(--radius-card) border border-line bg-bg">
      <div className="flex items-center justify-between gap-3 px-3.5 pt-3 pb-2.5">
        <div className="min-w-0">
          <div className="truncate font-semibold">{s ? (s.project ?? "No project open") : "Rigora"}</div>
          {summary && <div className="truncate text-(length:--text-sm) text-fg-2">{summary}</div>}
        </div>
        <Button variant="primary" onPress={() => open()}>
          Open Rigora
        </Button>
      </div>

      {load.state === "loading" ? (
        <div className="px-3.5 pb-3">
          <PanelSkeleton />
        </div>
      ) : load.state === "error" ? (
        <div className="px-3.5 pb-4 text-(length:--text-sm) text-error-fg">{load.message}</div>
      ) : !s?.project ? null : !running && !s.next && !s.waiting ? (
        <div className="px-3.5 pt-2 pb-5 text-center text-(length:--text-sm) text-fg-2">Nothing running</div>
      ) : (
        <>
          {s.lead && (
            <div className="mx-2.5 rounded-(--radius-md) bg-surface p-3">
              <div className="flex items-center gap-2.5">
                <span aria-label={s.lead.state === "check" ? "Rigora is checking" : "Running"} role="img" className="orbit grid size-9 shrink-0 place-items-center rounded-(--radius-md) bg-bg">
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                    <path d="M10 2.5c.6 3.8 2.7 5.9 6.5 6.5-3.8.6-5.9 2.7-6.5 6.5-.6-3.8-2.7-5.9-6.5-6.5 3.8-.6 5.9-2.7 6.5-6.5z" />
                  </svg>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex">{name(s.lead.title, s.lead.id, "shimmer font-semibold")}</div>
                  {s.lead.branch && <div className="truncate text-(length:--text-sm) text-fg-2">{s.lead.branch}</div>}
                </div>
                <span className="shrink-0 text-(length:--text-sm) text-fg-2 tabular-nums">
                  {s.lead.state === "check" ? "checking" : s.lead.steps.length ? `step ${Math.min(s.lead.done + 1, s.lead.steps.length)} of ${s.lead.steps.length}` : "started"}
                </span>
              </div>
              {!!s.lead.steps.length && (
                <ol className="m-0 mt-2.5 list-none space-y-1.5 p-0 pl-1">
                  {s.lead.steps.map((step, i) => {
                    const done = i < s.lead!.done;
                    const now = i === s.lead!.done;
                    return (
                      <li key={i} className={`flex items-center gap-2.5 text-(length:--text-sm) ${now ? "text-fg" : "text-fg-2"}`}>
                        <span aria-label={done ? "Done" : now ? "Running" : "To do"} role="img" className={`inline-block size-3 shrink-0 rounded-full ${done ? "bg-live-fg" : now ? "shadow-[inset_0_0_0_1.5px_var(--color-fg)]" : "shadow-[inset_0_0_0_1.5px_var(--color-fg-3)]"}`} />
                        <span className="truncate">{step}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          )}
          <ul className="m-0 list-none px-3.5 pt-1.5 pb-1">
            {s.jobs.map((j, i) => (
              <li key={i} className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-0">
                {name(j.label, j.id, "font-medium")}
                <span className="shrink-0 text-(length:--text-sm) text-fg-2 tabular-nums">{j.detail}</span>
              </li>
            ))}
            {s.waiting && (
              <li className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-0">
                {name(s.waiting.title, s.waiting.id)}
                <span className={`shrink-0 text-(length:--text-sm) ${s.waiting.state === "pr" ? "text-live-fg" : "text-warning-fg"}`}>{s.waiting.state === "pr" ? "Ready for review" : s.waiting.state === "plan" ? "Plan ready" : "Your turn"}</span>
              </li>
            )}
            {s.next && (
              <li className="flex items-center justify-between gap-3 py-2 text-fg-2">
                {name(`Up next: ${s.next.title}`, s.next.id)}
              </li>
            )}
          </ul>
        </>
      )}

      <div className="flex items-center justify-between border-t border-line bg-surface px-3.5 py-1.5 text-(length:--text-sm) text-fg-2">
        <span>{s?.project ? `Done today: ${s.doneToday} ${s.doneToday === 1 ? "task" : "tasks"}` : ""}</span>
        {s?.project && (
          <Button variant="ghost" className="h-6 px-2" onPress={() => open("screen:issues")}>
            Claude tasks
          </Button>
        )}
      </div>
    </div>
  );
}
