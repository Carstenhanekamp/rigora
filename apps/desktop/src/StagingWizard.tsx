import type { HostTarget } from "@rigora/protocol";
import { Button, Dialog } from "@rigora/ui";
import { useEffect, useState } from "react";
import { call } from "./sidecar.ts";

// Mirrors StagingPlan and StagingStep in packages/mcp/src/staging.ts.
type Plan = { defaultBranch: string; sha?: string; exists: boolean; checks: string[]; protected: boolean; env: { plain: string[]; secret: string[]; database: string[]; example?: string } };
type Step = { id: string; label: string; state: "done" | "skipped" | "manual" | "error"; detail: string };

const mono = "font-(family-name:--font-mono)";
const field = `h-(--size-button) w-full rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4 ${mono}`;
const targets: { id: HostTarget; label: string }[] = [
  { id: "homeserver", label: "Homeserver" },
  { id: "vercel", label: "Vercel" },
  { id: "vps", label: "VPS" },
  { id: "amplify", label: "AWS Amplify" },
];
const names = (list: string[]) => (list.length ? list.join(", ") : "geen");

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3.5 border-t border-line py-3.5">
      <span aria-hidden="true" className="grid size-6 flex-none place-items-center rounded-full bg-surface-hover text-(length:--text-sm) font-semibold">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-2 font-semibold">{title}</div>
        {children}
      </div>
    </div>
  );
}

function StepMark({ state }: { state: Step["state"] }) {
  return (
    <span className="mt-0.5 flex-none">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" strokeWidth="1.6" className={state === "done" ? "stroke-live-fg" : state === "error" ? "stroke-error-fg" : state === "manual" ? "stroke-warning-fg" : "stroke-fg-3"}>
        {state === "done" ? <path d="m3.5 8.5 3 3 6-7" /> : state === "error" ? <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" /> : state === "manual" ? <path d="M8 4v5M8 11.5v.5" /> : <path d="M4 8h8" />}
      </svg>
      <span className="sr-only">{{ done: "gedaan", error: "mislukt", manual: "zelf doen", skipped: "overgeslagen" }[state]}</span>
    </span>
  );
}

// Board StagingWizard (4.2): a dialog over Hosting. Nothing changes before Instellen.
export function StagingWizard({ isOpen, onClose, onDone }: { isOpen: boolean; onClose: () => void; onDone: () => void }) {
  const [plan, setPlan] = useState<Plan>();
  const [problem, setProblem] = useState<string>();
  const [branch, setBranch] = useState("staging");
  const [target, setTarget] = useState<HostTarget>("vercel");
  const [url, setUrl] = useState("");
  const [protect, setProtect] = useState(true);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[]>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setPlan(undefined);
    setSteps(undefined);
    setProblem(undefined);
    call<Plan>("staging.plan").then(
      (p) => (setPlan(p), setProtect(!p.protected)), // an existing protection is not replaced unless asked
      (e) => setProblem((e as Error).message),
    );
  }, [isOpen]);

  const apply = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const r = await call<{ steps: Step[] }>("staging.apply", { choice: { branch: branch.trim(), target, url: url.trim(), protect, review } });
      setSteps(r.steps);
      onDone();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copyList = (p: Plan) =>
    navigator.clipboard
      .writeText([`Overnemen van productie: ${names(p.env.plain)}`, `Nieuwe waarde voor staging: ${names(p.env.secret)}`, `Aparte staging-database: ${names(p.env.database)}`].join("\n"))
      .then(
        () => (setCopied(true), setTimeout(() => setCopied(false), 1500)),
        () => setProblem("Kopiëren lukte niet."),
      );

  return (
    <Dialog title="Staging instellen" isOpen={isOpen} isBusy={busy} onClose={onClose}>
      {problem && (
        <div role="alert" className="mt-2 text-(length:--text-sm) text-error-fg">
          {problem}
        </div>
      )}
      {!plan ? (
        problem ? (
          <div className="flex justify-end border-t border-line pt-3.5">
            <Button onPress={onClose}>Sluiten</Button>
          </div>
        ) : (
          <div className="py-6 text-fg-2">GitHub wordt gelezen…</div>
        )
      ) : steps ? (
        <>
          <ul className="m-0 mt-3 list-none border-t border-line p-0">
            {steps.map((s) => (
              <li key={s.id} className="flex items-start gap-2.5 border-b border-line py-2.5 last:border-0">
                <StepMark state={s.state} />
                <div className="min-w-0 flex-1">
                  <div>{s.label}</div>
                  <div className="text-(length:--text-sm) text-fg-2">{s.detail}</div>
                  {s.id === "env" && plan.env.plain.length + plan.env.secret.length + plan.env.database.length > 0 && (
                    <Button className="mt-2" onPress={() => copyList(plan)}>
                      {copied ? "Gekopieerd" : "Kopieer lijst"}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex justify-end border-t border-line pt-3.5">
            <Button variant="primary" onPress={onClose}>
              Klaar
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="mt-3">
            <Section n={1} title="Branch">
              <label htmlFor="stg-branch" className="sr-only">
                Naam van de branch
              </label>
              <input id="stg-branch" value={branch} onChange={(e) => setBranch(e.target.value)} spellCheck={false} autoCapitalize="off" className={field} />
              <div className="mt-1.5 text-(length:--text-sm) text-fg-2">
                {plan.exists && branch.trim() === "staging" ? (
                  "bestaat al op GitHub"
                ) : (
                  <>
                    vanaf <span className={mono}>{plan.defaultBranch}</span>
                    {plan.sha && (
                      <>
                        {" "}
                        · <span className={mono}>{plan.sha.slice(0, 7)}</span>
                      </>
                    )}
                  </>
                )}
              </div>
            </Section>
            <Section n={2} title="Hostingdoel">
              <div role="radiogroup" aria-label="Hostingdoel" className="flex flex-col gap-1">
                {targets.map((t) => (
                  <label key={t.id} className={`flex cursor-pointer items-center gap-2.5 rounded-(--radius-sm) border px-2.5 py-2 ${target === t.id ? "border-line bg-surface-hover" : "border-transparent"}`}>
                    <input type="radio" name="stg-target" checked={target === t.id} onChange={() => setTarget(t.id)} className="accent-fg" />
                    <span className="font-medium">{t.label}</span>
                  </label>
                ))}
              </div>
              <label htmlFor="stg-url" className="mt-2.5 mb-1 block text-(length:--text-sm) text-fg-2">
                Adres van staging
              </label>
              <input id="stg-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://staging.voorbeeld.nl" spellCheck={false} autoCapitalize="off" className={field} />
            </Section>
            <Section n={3} title="Omgeving">
              {plan.env.example ? (
                <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-(length:--text-sm)">
                  <dt className="text-fg-2">Overnemen</dt>
                  <dd className={`m-0 ${mono}`}>{names(plan.env.plain)}</dd>
                  <dt className="text-fg-2">Nieuwe geheimen</dt>
                  <dd className={`m-0 ${mono}`}>{names(plan.env.secret)}</dd>
                  <dt className="text-fg-2">Aparte database</dt>
                  <dd className={`m-0 ${mono}`}>{names(plan.env.database)}</dd>
                </dl>
              ) : (
                <div className="text-(length:--text-sm) text-fg-2">Geen .env.example</div>
              )}
            </Section>
            <Section n={4} title="Bescherming">
              <label className="flex cursor-pointer items-center gap-2.5 py-1">
                <input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} className="size-4 accent-fg" />
                <span>
                  <span className={mono}>{plan.defaultBranch}</span> beschermen
                </span>
              </label>
              {protect && (
                <>
                  <ul className="m-0 mt-1 mb-1.5 list-disc pl-12 text-(length:--text-sm) text-fg-2">
                    <li>alleen via een pull request</li>
                    <li>{plan.checks.length ? <>groene checks: <span className={mono}>{plan.checks.join(", ")}</span>, en bijgewerkt met {plan.defaultBranch}</> : "geen checks gevonden om te eisen"}</li>
                    <li>geen force-push, niet verwijderen</li>
                    <li>geldt ook voor beheerders</li>
                    {plan.protected && <li>vervangt de huidige bescherming</li>}
                  </ul>
                  <label className="flex cursor-pointer items-center gap-2.5 py-1 pl-6">
                    <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} className="size-4 accent-fg" />
                    <span>
                      Eén goedkeurende review verplicht
                      <span className="block text-(length:--text-sm) text-fg-2">vraagt een tweede persoon; je eigen PR goedkeuren kan niet</span>
                    </span>
                  </label>
                </>
              )}
            </Section>
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-3.5">
            <Button isDisabled={busy} onPress={onClose}>
              Annuleren
            </Button>
            <Button variant="primary" isDisabled={busy || !branch.trim() || branch.trim() === plan.defaultBranch || (!!url.trim() && !/^https?:\/\/\S+$/.test(url.trim()))} onPress={apply}>
              {busy ? "Instellen…" : "Instellen"}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
}
