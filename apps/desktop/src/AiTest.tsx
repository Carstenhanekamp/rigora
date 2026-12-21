import type { AiAnswer, AiProvider, AiTestRun, FindabilityOverview, FindPage } from "@rigora/protocol";
import { Badge, Button, ErrorLine, PanelState } from "@rigora/ui";
import { useEffect, useState, type FormEvent } from "react";
import { Card, questionPrompt, type ToClaude } from "./Findability.tsx";
import { ago } from "./Git.tsx";
import { readKey } from "./keys.ts";
import { call } from "./sidecar.ts";
import { SendButton, TaskChip, taskOf } from "./Tasks.tsx";

// Board VindAI, Testvragen (decision 0031): the site's questions asked to AI models with the user's own keys, only on a click.

export const AI_PROVIDERS: AiProvider[] = ["openai", "gemini", "perplexity", "anthropic"];
const providerName: Record<AiProvider, string> = { openai: "ChatGPT", gemini: "Gemini", perplexity: "Perplexity", anthropic: "Claude" };
const MAX_QUESTIONS = 10; // the sidecar checks these too
const MAX_QUESTION = 200;
const mono = "font-(family-name:--font-mono)";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)); // invoke rejects with a string

// The keys Instellingen stores in the OS keychain. A keychain that cannot be read counts as no key.
export async function readAiKeys(): Promise<Partial<Record<AiProvider, string>>> {
  const keys = await Promise.all(AI_PROVIDERS.map((p) => readKey(p).catch(() => undefined)));
  return Object.fromEntries(AI_PROVIDERS.flatMap((p, i) => (keys[i] ? [[p, keys[i]]] : [])));
}

const answered = (run?: AiTestRun) => (run?.results ?? []).flatMap((r) => r.answers).filter((a): a is AiAnswer => !!a && !a.error);

// Tile "Genoemd in antwoorden": share of the last test's answers that name the site.
export function aiTile(run: AiTestRun | undefined, testing?: { done: number; total: number }) {
  const all = answered(run);
  const sub = testing ? `testing… ${testing.done} of ${testing.total}` : run && all.length ? `${run.providers.length} ${run.providers.length === 1 ? "model" : "models"} · ${ago(run.checkedAt)}` : "not tested yet";
  return { label: "Mentioned in answers", value: all.length ? `${all.filter((a) => a.mentioned).length} of ${all.length}` : "–", sub };
}

function Cell({ a }: { a?: AiAnswer }) {
  if (!a) return <span className="text-fg-3">–</span>;
  if (a.error)
    return (
      <span className="block max-w-[140px] truncate text-(length:--text-sm) text-error-fg" title={a.error}>
        {a.error}
      </span>
    );
  return a.cited ? <Badge tone="live">Cited</Badge> : a.mentioned ? <Badge tone="live">Mentioned</Badge> : <Badge>No</Badge>;
}

function QuestionInput({ id, initial = "", label, busy, onSave, onCancel }: { id: string; initial?: string; label: string; busy: boolean; onSave: (q: string) => void; onCancel?: () => void }) {
  const [value, setValue] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onSave(value.trim());
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        autoFocus
        value={value}
        maxLength={MAX_QUESTION}
        disabled={busy}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
        placeholder="What is the best … in …?"
        className="h-(--size-button) min-w-0 flex-1 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4 disabled:bg-surface"
      />
      <Button type="submit" isDisabled={busy || !value.trim()}>
        {label}
      </Button>
      {onCancel && (
        <Button variant="ghost" isDisabled={busy} onPress={onCancel}>
          Cancel
        </Button>
      )}
    </form>
  );
}

// Requests (one per question and model) this test costs, and this month's count on this computer.
export type AiUsage = { cost: number; used: number; limit: number };
export const overLimit = (u: AiUsage) => u.used + u.cost > u.limit;

export function AiQuestions({ d, pages, claude, keys, usage, failed, onSaved, onNavigate }: { d: FindabilityOverview; pages: FindPage[]; claude: ToClaude; keys?: AiProvider[]; usage?: AiUsage; failed?: string; onSaved: (d: FindabilityOverview) => void; onNavigate: (page: string) => void }) {
  const questions = d.questions ?? [];
  const run = d.aitest;
  const [sel, setSel] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [open, setOpen] = useState<AiProvider>();
  useEffect(() => (setEditing(false), setOpen(undefined)), [sel]);

  const save = async (next: string[], select?: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      onSaved(await call<FindabilityOverview>("findability.questions", { site: d.site, questions: next }));
      setAdding(false);
      setEditing(false);
      setSel(select);
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(false);
    }
  };

  if (keys && !keys.length)
    return (
      <Card title="Test questions">
        <PanelState title="No AI models set up" text="You set up the AI models and their API keys in Settings. Then you ask test questions to ChatGPT, Gemini, Perplexity and Claude here.">
          <Button variant="primary" onPress={() => onNavigate("settings")}>
            Go to Settings
          </Button>
        </PanelState>
      </Card>
    );

  const cur = questions.includes(sel ?? "") ? sel! : questions[0];
  const answers = run?.results.find((r) => r.question === cur)?.answers ?? [];
  const full = questions.length >= MAX_QUESTIONS;
  // No model named the site or gave it as a source: Claude makes the site answer the question (plan 0065).
  const done = answers.filter((a) => !a.error);
  const missed = done.length > 0 && done.every((a) => !a.mentioned && !a.cited);
  const taskKey = `findability:aitest:${d.site}:${cur}`;
  const task = taskOf(claude.tasks.load, taskKey);
  const add = adding && <QuestionInput id="question-add" label="Add" busy={busy} onSave={(q) => save([...questions, q], q)} onCancel={() => setAdding(false)} />;
  const alert = (problem || failed) && <ErrorLine>{problem ?? failed}</ErrorLine>;

  if (!questions.length)
    return (
      <Card title="Test questions">
        {adding ? (
          <div className="flex flex-col gap-2 p-4">
            {add}
            {alert}
          </div>
        ) : (
          <PanelState title="No test questions yet" text="A test question is what a customer would ask an AI assistant. Rigora checks whether the answer names your site or gives it as a source.">
            <Button variant="primary" onPress={() => setAdding(true)}>
              Add test question
            </Button>
          </PanelState>
        )}
      </Card>
    );

  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="min-w-0 flex-[999_1_480px]">
        <Card
          title="Test questions"
          detail={
            <Button variant="ghost" isDisabled={full || busy} onPress={() => setAdding(true)}>
              {full ? `At most ${MAX_QUESTIONS}` : "Add test question"}
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left">
              <thead>
                <tr className="text-(length:--text-sm) text-fg-2">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Question
                  </th>
                  {AI_PROVIDERS.map((p) => (
                    <th key={p} scope="col" className="w-[13%] px-2 py-2 font-medium">
                      {providerName[p]}
                      {keys && !keys.includes(p) && <span className="block font-normal text-fg-3">Not set up</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {questions.map((q) => {
                  const on = q === cur;
                  const row = run?.results.find((r) => r.question === q)?.answers ?? [];
                  return (
                    <tr key={q} className={`border-t border-line ${on ? "bg-surface-hover" : "hover:bg-surface"}`}>
                      <th scope="row" className="px-4 py-2 font-normal">
                        <button type="button" aria-pressed={on} onClick={() => setSel(q)} className="w-full cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4">
                          {q}
                        </button>
                      </th>
                      {AI_PROVIDERS.map((p) => (
                        <td key={p} className="px-2 py-2">
                          {(!keys || keys.includes(p) || row.some((a) => a?.provider === p)) && <Cell a={row.find((a) => a?.provider === p)} />}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {usage && (
            <div className="flex min-h-10 items-center gap-2 border-t border-line px-4 py-1 text-(length:--text-sm) text-fg-2 tabular-nums">
              <span className="min-w-0 flex-1">
                {usage.cost === 1 ? "1 request" : `${usage.cost} requests`} per test · {usage.used} of {usage.limit} used this month
                {overLimit(usage) && <span className="text-warning-fg"> · does not fit your monthly limit</span>}
              </span>
              {overLimit(usage) && (
                <Button variant="ghost" onPress={() => onNavigate("settings")}>
                  Change limit
                </Button>
              )}
            </div>
          )}
          {(add || alert) && (
            <div className="flex flex-col gap-2 border-t border-line px-4 py-3">
              {add}
              {alert}
            </div>
          )}
        </Card>
      </div>
      <div className="min-w-0 flex-[1_1_300px]">
        <Card
          title="Question"
          detail={
            !editing && (
              <span className="flex gap-1">
                <Button variant="ghost" isDisabled={busy} onPress={() => setEditing(true)}>
                  Edit
                </Button>
                <Button variant="ghost" isDisabled={busy} onPress={() => save(questions.filter((q) => q !== cur))}>
                  Delete
                </Button>
              </span>
            )
          }
        >
          <div className="border-b border-line px-4 py-3">
            {editing ? (
              <QuestionInput key={cur} id="question-edit" initial={cur} label="Save" busy={busy} onSave={(q) => save(questions.map((x) => (x === cur ? q : x)), q)} onCancel={() => setEditing(false)} />
            ) : (
              <>
                <p className="m-0 font-medium">{cur}</p>
                {missed && (
                  <div className="mt-2">
                    {task ? (
                      <TaskChip task={task} onRetry={claude.tasks.retry} />
                    ) : (
                      <SendButton aria-label={`Copy for your agent: ${cur}`} tasks={claude.tasks} title={`AI visibility: ${cur}`} prompt={() => questionPrompt(claude.project, claude.host, cur, done, pages)} issues={[taskKey]} onFail={claude.onFail} />
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          {answers.length ? (
            <ul className="m-0 list-none p-0">
              {answers.map((a) => (
                <li key={a.provider} className="border-t border-line px-4 py-2.5 first:border-t-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{providerName[a.provider]}</span>
                    <span className="ml-auto">
                      <Cell a={a} />
                    </span>
                  </div>
                  {!a.error && (
                    <>
                      <div className="mt-0.5 text-(length:--text-sm) text-fg-2">
                        {a.mentioned ? "Names your site" : "Does not name your site"} · {a.cited ? "gives your site as a source" : "not as a source"}
                      </div>
                      {!!a.others?.length && (
                        <div className="mt-0.5 truncate text-(length:--text-sm) text-fg-2">
                          Also: <span className={mono}>{a.others.join(", ")}</span>
                        </div>
                      )}
                      {a.text && (
                        <>
                          <Button variant="ghost" className="-ml-3 mt-1" aria-expanded={open === a.provider} onPress={() => setOpen(open === a.provider ? undefined : a.provider)}>
                            {open === a.provider ? "Hide answer" : "View answer"}
                          </Button>
                          {open === a.provider && <p className="m-0 mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-(--radius-sm) bg-surface px-3 py-2 text-(length:--text-sm)">{a.text}</p>}
                        </>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 px-4 py-3 text-(length:--text-sm) text-fg-2">Not tested yet. Click Test now.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
