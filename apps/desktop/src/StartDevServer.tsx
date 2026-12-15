import { Button } from "@rigora/ui";
import { useState } from "react";
import { call } from "./sidecar.ts";

// Content and Blog read Payload through the project's own dev server: start it here, the same way Echte pagina does,
// instead of sending the user to a terminal. Then the screen loads again.
export function StartDevServer({ onReady }: { onReady: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      await call("devserver.open", { route: "/" });
      onReady();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col items-center gap-2">
      <Button variant="primary" isDisabled={busy} onPress={start}>
        {busy ? "Dev-server starten…" : "Dev-server starten"}
      </Button>
      {error && (
        <div role="alert" className="text-error-fg">
          {error}
        </div>
      )}
    </div>
  );
}
