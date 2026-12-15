import { Switch } from "@rigora/ui";
import { useState } from "react";
import { readNotices, saveNotices, type NoticeSettings } from "./notifications.ts";

// Board Instellingen › Meldingen (plan 0036). Only the computer's own notifications: e-mail is not in this repository.
type Row = { id: keyof NoticeSettings; label: string; aria: string; detail?: string };
const KINDS: Row[] = [
  { id: "build", label: "Een build mislukt", aria: "Build mislukt" },
  { id: "claude", label: "Claude klaar is met een taak", aria: "Claude klaar" },
  { id: "security", label: "Er een beveiligingsissue met ernst hoog is", aria: "Beveiligingsissue" },
  { id: "domain", label: "Een domein of certificaat bijna verloopt", aria: "Domein verloopt", detail: "Domein 30 dagen, certificaat 14 dagen van tevoren" },
];
const card = "rounded-(--radius-md) border border-line bg-bg px-4 pb-1";
const row = "flex min-h-12 items-center gap-3 border-t border-line py-1.5";

export function NotificationSettings() {
  const [settings, setSettings] = useState(readNotices);
  const [problem, setProblem] = useState<string>();
  const set = (change: Partial<NoticeSettings>) => (setProblem(undefined), saveNotices(change).then(setSettings, (e: Error) => setProblem(e.message)));
  const line = (k: Row) => (
    <div key={k.id} className={row}>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{k.label}</span>
        {k.detail && <span className="block text-(length:--text-sm) text-fg-2">{k.detail}</span>}
      </span>
      <Switch label={k.aria} isSelected={settings[k.id]} onChange={(on) => void set({ [k.id]: on })} />
    </div>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <section className={card}>
        <h2 className="m-0 pt-3 pb-1 text-(length:--text-ui) font-semibold">Meld het als</h2>
        {KINDS.map(line)}
      </section>
      <section className={card}>
        <h2 className="m-0 pt-3 pb-1 text-(length:--text-ui) font-semibold">Waar</h2>
        {line({ id: "os", label: "Meldingen van de computer", aria: "Meldingen van de computer" })}
        {problem && (
          <div role="alert" className="pb-2 text-(length:--text-sm) text-error-fg">
            {problem}
          </div>
        )}
      </section>
    </div>
  );
}
