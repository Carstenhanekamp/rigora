import type { Activity } from "@rigora/protocol";
import { useEffect, useRef, useState } from "react";
import { call, on } from "./sidecar.ts";

// What the sidecar is doing now for the open project (plan 0051). path: ask again when another project opens.
export function useRunning(path?: string): Activity[] {
  const [list, setList] = useState<Activity[]>([]);
  useEffect(() => {
    let told = false; // a change that came in is newer than the answer
    const off = on<Activity[]>("activity.changed", (l) => ((told = true), setList(l)));
    call<Activity[]>("activity.get").then((l) => told || setList(l), () => {});
    return off;
  }, [path]);
  return list;
}

// Whether this action runs, also when it was started before the user came to this page. onDone: it ended, read the result.
export function useBusy(id: string, onDone: () => void): boolean {
  const busy = useRunning().some((a) => a.id === id);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !busy) onDone();
    was.current = busy;
  }, [busy]);
  return busy;
}

export const runningText = (since: number, now: number) => (now - since < 60_000 ? "bezig" : `${Math.floor((now - since) / 60_000)} min bezig`);
