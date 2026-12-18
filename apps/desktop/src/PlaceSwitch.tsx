import type { ContentTarget } from "@rigora/protocol";
import { Button, PanelState, Segmented } from "@rigora/ui";
import { useEffect, useState } from "react";
import { type Target, targetLabel, trust } from "./payloadPlace.ts";
import { call } from "./sidecar.ts";

// The top bar of Content and Blog: Lokaal, Productie, Staging. Without a production address in Hosting, a button for
// the live site when one of the project's domains runs this Payload (decision 0081).
export function PlaceSwitch({ targets, value, onChoose, onTargets }: { targets?: Target[]; value: ContentTarget; onChoose: (t: Target) => void; onTargets: (list: Target[]) => void }) {
  const [live, setLive] = useState<string>();
  const [state, setState] = useState<"busy" | "failed">();
  const missing = !!targets && !targets.some((t) => t.id === "production");
  useEffect(() => {
    let mine = true;
    setLive(undefined);
    if (missing) call<string | null>("content.live").then((url) => mine && setLive(url ?? undefined), () => {}); // not found: Hosting still has the field
    return () => void (mine = false);
  }, [missing]);
  const link = async () => {
    setState("busy");
    try {
      const list = await call<Target[]>("content.link", { url: live });
      trust(live!); // the button names the address
      setState(undefined);
      onTargets(list);
      onChoose(list.find((t) => t.id === "production")!);
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      {targets && targets.length > 1 && <Segmented label="Environment" value={value} onChange={(id) => onChoose(targets.find((t) => t.id === id)!)} options={targets.map((t) => ({ id: t.id, label: targetLabel[t.id] }))} />}
      {missing && live && (
        <Button isDisabled={state === "busy"} onPress={link}>
          {state === "failed" ? "Linking failed, try again" : `Link live site ${new URL(live).host}`}
        </Button>
      )}
    </>
  );
}

// A hosted address comes from a file in the repo: confirmed once on this computer before a login is asked or sent.
export function TrustPlace({ target, url, onTrust }: { target: ContentTarget; url: string; onTrust: () => void }) {
  return (
    <PanelState title={`${targetLabel[target]} at ${url}`} text="This address comes from the project's Hosting settings. If you trust it, Rigora asks for your Payload login for this address.">
      <Button variant="primary" onPress={() => (trust(url), onTrust())}>
        Trust address
      </Button>
    </PanelState>
  );
}
