import type { CheckRow, ClaudeTask, Issue, Project } from "@rigora/protocol";
import { Button, Panel, PanelSkeleton, PanelState } from "@rigora/ui";
import { keysOf, stemOf } from "@rigora/mcp/task-prompt";
import { useCallback, useContext, useEffect, useState } from "react";
import { SeverityIcon } from "./Issues.tsx";
import { outcomeOf, outcomeText } from "./merged.ts";
import { card, sub, Tick } from "./parts.tsx";
import { call } from "./sidecar.ts";
import { standOf } from "./states.ts";
import { OpenTask, prLabel } from "./Tasks.tsx";

export type MergedLoad = { state: "loading" } | { state: "ready"; tasks: ClaudeTask[]; live: Record<string, boolean> } | { state: "error"; message: string };
const WEEK = 7 * 86_400_000;

// again: read anew when this changes, such as the list of tasks after a merge.
export function useMerged(again: unknown): { load: MergedLoad; refresh: () => Promise<void> } {
  const [load, setLoad] = useState<MergedLoad>({ state: "loading" });
  const refresh = useCallback(async () => {
    try {
      const tasks = await call<ClaudeTask[]>("tasks.merged");
      setLoad((old) => ({ state: "ready", tasks, live: old.state === "ready" ? old.live : {} }));
      // Asks the host through GitHub, so it comes later than the list and may stay unknown.
      const live = await call<Record<string, boolean>>("tasks.live").catch(() => ({}));
      setLoad((old) => (old.state === "ready" ? { ...old, live } : old));
    } catch (e) {
      setLoad({ state: "error", message: (e as Error).message });
    }
  }, []);
  useEffect(() => void refresh(), [again, refresh]);
  return { load, refresh };
}

// Every merged fix with what became of its problems (decision 0101).
export function MergedTab({ load, onRefresh, issues, checks, onAgain }: { project: Project; load: MergedLoad; onRefresh: () => void; issues: Issue[]; checks: CheckRow[]; onAgain: (task: ClaudeTask, open: Issue[]) => Promise<void> }) {
  const openTask = useContext(OpenTask);
  const [failed, setFailed] = useState<{ id: string; message: string }>();
  if (load.state !== "ready" || !load.tasks.length)
    return (
      <Panel title="Merged">
        {load.state === "loading" ? (
          <PanelSkeleton />
        ) : load.state === "error" ? (
          <PanelState error title="Could not read the merged fixes" text={load.message}>
            <Button onPress={onRefresh}>Try again</Button>
          </PanelState>
        ) : (
          <PanelState title="Nothing merged yet" text="Fixes from Claude show up here after you merge them, with what became of the problem." />
        )}
      </Panel>
    );
  const at = (t: ClaudeTask) => t.mergedAt ?? t.updated;
  const recent = load.tasks.filter((t) => Date.now() - at(t) < WEEK);
  const groups = [["This week", recent], ["Earlier", load.tasks.filter((t) => !recent.includes(t))]] as const;
  return (
    <div className="flex min-h-0 max-w-260 flex-1 flex-col gap-5 overflow-y-auto">
      {groups
        .filter(([, list]) => list.length)
        .map(([label, list]) => (
          <section key={label} aria-label={label}>
            <div className="flex items-baseline gap-2 px-0.5 pb-2.5">
              <h2 className="m-0 text-(length:--text-ui) font-semibold">{label}</h2>
              <span className={`${sub} tabular-nums`}>{list.length}</span>
            </div>
            <ul className={`m-0 list-none overflow-hidden p-0 ${card}`}>
              {list.map((t) => {
                const o = outcomeOf(t, issues, checks);
                const still = issues.filter((i) => !i.ignored && keysOf(i).some((k) => o.open.some((key) => stemOf(key) === stemOf(k))));
                const live = load.live[t.id];
                return (
                  <li key={t.id} className="flex flex-wrap items-center gap-3.5 border-b border-line py-3 pr-3.5 pl-4.5 last:border-0">
                    {o.open.length ? <SeverityIcon severity="warning" /> : <Tick state={o.gone && !o.later ? "ok" : "off"} />}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium break-words">{t.title}</div>
                      <div className="mt-0.5 text-(length:--text-xs) text-fg-2">
                        {[t.pr && prLabel(t.pr), standOf(at(t)), live ? "live" : live === false && "not live yet", t.behind && "not in your folder yet"].filter(Boolean).join(" · ")}
                      </div>
                      {failed?.id === t.id && (
                        <div role="alert" className="mt-0.5 text-(length:--text-sm) text-error-fg">
                          {failed.message}
                        </div>
                      )}
                    </div>
                    <span className={o.open.length ? "text-(length:--text-sm) font-medium text-warning-fg" : sub}>{outcomeText(o)}</span>
                    {still.length > 0 && !t.behind && (
                      <Button aria-label={`Try again: ${t.title}`} onPress={() => (setFailed(undefined), void onAgain(t, still).catch((e: Error) => setFailed({ id: t.id, message: e.message })))}>
                        Try again
                      </Button>
                    )}
                    <Button variant="ghost" aria-label={`Open: ${t.title}`} onPress={() => openTask(t.id)}>
                      Open
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
    </div>
  );
}
