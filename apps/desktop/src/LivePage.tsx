import { Button, PanelState } from "@rigora/ui";
import { useEffect, useState } from "react";
import { call, on } from "./sidecar.ts";

type Load = { state: "idle" } | { state: "loading" } | { state: "ready"; url: string } | { state: "error"; message: string };

// Echte pagina (plan 0018, step 6): a screen live from the project's own dev server, only after a click.
// The page is drawn at 1280 × 800 and scaled to the panel; it runs on its own localhost origin, apart from the app.
export function LivePage({ route }: { route: string }) {
  const [load, setLoad] = useState<Load>({ state: "idle" });

  useEffect(() => on<{ message: string }>("devserver.stopped", ({ message }) => setLoad((l) => (l.state === "idle" ? l : { state: "error", message }))), []);

  async function show() {
    setLoad({ state: "loading" });
    try {
      setLoad({ state: "ready", ...(await call<{ url: string }>("devserver.open", { route })) });
    } catch (error) {
      setLoad({ state: "error", message: (error as Error).message });
    }
  }

  return (
    <div className="border-t border-line pt-3">
      <div className="mb-2 font-semibold">Echte pagina</div>
      {load.state === "idle" && <Button onPress={show}>Toon echte pagina</Button>}
      {load.state === "loading" && (
        <div aria-busy="true" className="grid h-40 w-64 animate-pulse place-items-center rounded-(--radius-sm) bg-surface text-(length:--text-sm) text-fg-2">
          Dev-server starten…
        </div>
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
          <div className="h-40 w-64 overflow-hidden rounded-(--radius-sm) border border-line">
            <iframe src={load.url} title={`Pagina ${route}`} sandbox="allow-scripts allow-same-origin allow-forms" className="h-[800px] w-[1280px] origin-top-left scale-[.2] border-0" />
          </div>
          <div className="mt-1.5 truncate font-(family-name:--font-mono) text-(length:--text-sm) text-fg-2" title={load.url}>
            {new URL(load.url).pathname}
          </div>
        </>
      )}
    </div>
  );
}
