import { Button, PanelState } from "@rigora/ui";
import { useEffect, useRef, useState } from "react";
import { call, on } from "./sidecar.ts";

type Page = { url: string; root: string; framed: boolean };
type Load = { state: "idle" } | { state: "loading" } | ({ state: "ready" } & Page) | { state: "error"; message: string };

// Echte pagina (plan 0018, step 6): a screen live from the project's own dev server, only after a click.
// The page is drawn at 1280 × 800 and scaled to the panel; it runs on its own localhost origin, apart from the app.
export function LivePage({ route }: { route: string }) {
  const [load, setLoad] = useState<Load>({ state: "idle" });
  const ticket = useRef(0); // a newer click or Annuleren wins over an older answer

  useEffect(
    () =>
      on<{ root: string; message: string }>("devserver.stopped", ({ root, message }) =>
        setLoad((l) => (l.state === "ready" && l.root === root ? { state: "error", message } : l)),
      ),
    [],
  );

  async function show() {
    const mine = ++ticket.current;
    setLoad({ state: "loading" });
    try {
      const page = await call<Page>("devserver.open", { route });
      if (mine === ticket.current) setLoad({ state: "ready", ...page });
    } catch (error) {
      if (mine === ticket.current) setLoad({ state: "error", message: (error as Error).message });
    }
  }

  function cancel() {
    ticket.current++;
    setLoad({ state: "idle" });
    call("devserver.cancel").catch(console.error);
  }

  const path = load.state === "ready" ? new URL(load.url).pathname : "";
  return (
    <div className="border-t border-line pt-3">
      <div className="mb-2 font-semibold">Real page</div>
      {load.state === "idle" && <Button onPress={show}>Show real page</Button>}
      {load.state === "loading" && (
        <>
          <div aria-busy="true" className="grid h-40 w-64 animate-pulse place-items-center rounded-(--radius-sm) bg-surface text-(length:--text-sm) text-fg-2">
            Starting dev server…
          </div>
          <Button className="mt-2" onPress={cancel}>
            Cancel
          </Button>
        </>
      )}
      {load.state === "error" && (
        <div className="flex rounded-(--radius-sm) border border-line">
          <PanelState error title={load.message}>
            <Button onPress={show}>Try again</Button>
          </PanelState>
        </div>
      )}
      {load.state === "ready" && (
        <>
          {load.framed ? (
            <div className="h-40 w-64 overflow-hidden rounded-(--radius-sm) border border-line">
              <iframe src={load.url} title={`Page ${route}`} sandbox="allow-scripts allow-same-origin allow-forms" className="h-[800px] w-[1280px] origin-top-left scale-[.2] border-0" />
            </div>
          ) : (
            <div className="text-(length:--text-sm) text-fg-2">This page does not allow being shown in a frame.</div>
          )}
          <div className="mt-1.5 truncate font-(family-name:--font-mono) text-(length:--text-sm) text-fg-2" title={load.url}>
            {load.framed ? path : load.url}
          </div>
        </>
      )}
    </div>
  );
}
