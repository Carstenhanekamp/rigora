import { Button } from "@rigora/ui";
import { useEffect, useRef, useState } from "react";
import { call } from "./sidecar.ts";

// Content and Blog read Payload through the project's own dev server: start it here, the same way Echte pagina does,
// instead of sending the user to a terminal. Then the screen loads again, unless the server came up elsewhere.
export function StartDevServer({ expected, onReady }: { expected: string; onReady: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const ticket = useRef(0); // a newer click, Annuleren or leaving the screen wins over an older answer
  useEffect(() => () => void ticket.current++, []);

  async function start() {
    const mine = ++ticket.current;
    setBusy(true);
    setError(undefined);
    try {
      const { url } = await call<{ url: string }>("devserver.open", { route: "/" });
      if (mine !== ticket.current) return;
      if (new URL(url).origin !== new URL(expected).origin) setError(`The dev server runs on ${new URL(url).origin}; Rigora reads ${new URL(expected).origin}. Set the port in the dev script of package.json.`);
      else onReady();
    } catch (e) {
      if (mine === ticket.current) setError((e as Error).message);
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
  }

  function cancel() {
    ticket.current++;
    setBusy(false);
    call("devserver.cancel").catch(console.error);
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex gap-2">
        <Button variant="primary" isDisabled={busy} onPress={start}>
          {busy ? "Starting dev server…" : "Start dev server"}
        </Button>
        {busy && <Button onPress={cancel}>Cancel</Button>}
      </div>
      {error && (
        <div role="alert" className="text-error-fg">
          {error}
        </div>
      )}
    </div>
  );
}
