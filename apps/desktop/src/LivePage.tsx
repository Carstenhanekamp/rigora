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
      <div className="mb-2 font-semibold">Echte pagina</div>
      {load.state === "idle" && <Button onPress={show}>Toon echte pagina</Button>}
      {load.state === "loading" && (
        <>
          <div aria-busy="true" className="grid h-40 w-64 animate-pulse place-items-center rounded-(--radius-sm) bg-surface text-(length:--text-sm) text-fg-2">
            Dev-server starten…
          </div>
          <Button className="mt-2" onPress={cancel}>
            Annuleren
          </Button>
        </>
      )}
      {load.state === "error" && (
        <div className="flex rounded-(--radius-sm) border border-line">
          <PanelState error title={load.message}>
            <Button onPress={show}>Opnieuw</Button>
          </PanelState>
        </div>
      )}
      {load.state === "ready" && (
        <>
          {load.framed ? (
            <div className="h-40 w-64 overflow-hidden rounded-(--radius-sm) border border-line">
              <iframe src={load.url} title={`Pagina ${route}`} sandbox="allow-scripts allow-same-origin allow-forms" className="h-[800px] w-[1280px] origin-top-left scale-[.2] border-0" />
            </div>
          ) : (
            <div className="text-(length:--text-sm) text-fg-2">Deze pagina staat niet toe dat ze in een frame wordt getoond.</div>
          )}
          <div className="mt-1.5 truncate font-(family-name:--font-mono) text-(length:--text-sm) text-fg-2" title={load.url}>
            {load.framed ? path : load.url}
          </div>
        </>
      )}
    </div>
  );
}
