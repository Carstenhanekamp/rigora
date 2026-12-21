import { Button, Dialog, ErrorLine } from "@rigora/ui";
import { useState } from "react";
import { card, field, mono, sub } from "./parts.tsx";
import { SendButton, type useTasks } from "./Tasks.tsx";

// One thing that can go along in a task. on: ticked when the window opens.
export interface SendOption {
  id: string;
  title: string;
  note: string;
  issues: string[];
  on: boolean;
}
type Built = { title: string; prompt: string };

// The user's own words, after what Rigora wrote. They are an instruction, so not in quotes like text from the project.
export const withLimits = (prompt: string, leave: string) => (leave.trim() ? `${prompt}\n\nThe user says to leave this alone: ${leave.trim().slice(0, 1000)}` : prompt);

// Send for one or more things (decision 0102): one goes at once, more than one first show what goes along.
export function SendMany({
  tasks,
  options,
  build,
  max,
  why,
  onFail,
  children,
  variant,
}: {
  tasks: ReturnType<typeof useTasks>;
  options: SendOption[];
  build: (ids: string[]) => Built;
  max: number;
  why?: string;
  onFail: (message?: string) => void;
  children: string;
  variant?: "primary" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  const first = options.filter((o) => o.on);
  if (why || first.length < 2)
    return (
      <SendButton variant={variant} tasks={tasks} title={first[0] ? build([first[0].id]).title : children} prompt={() => build(first.map((o) => o.id)).prompt} issues={first.flatMap((o) => o.issues)} why={why} onFail={onFail}>
        {children}
      </SendButton>
    );
  return (
    <>
      <Button variant={variant} isDisabled={tasks.sending || tasks.load.state === "loading"} onPress={() => setOpen(true)}>
        {children}
      </Button>
      {open && <Window tasks={tasks} options={options} build={build} max={max} onClose={() => setOpen(false)} />}
    </>
  );
}

function Window({ tasks, options, build, max, onClose }: { tasks: ReturnType<typeof useTasks>; options: SendOption[]; build: (ids: string[]) => Built; max: number; onClose: () => void }) {
  const [shown] = useState(options); // an index update while the window is open does not change what the user is reading
  const [picked, setPicked] = useState(() => new Set(options.filter((o) => o.on).map((o) => o.id)));
  const [leave, setLeave] = useState("");
  const [full, setFull] = useState(false);
  const [failed, setFailed] = useState<string>();
  const going = shown.filter((o) => picked.has(o.id));
  const task = going.length ? build(going.map((o) => o.id)) : undefined;
  const prompt = task && withLimits(task.prompt, leave);
  const off = !task || going.length > max || tasks.sending;
  const send = (planFirst: boolean) => task && tasks.send(task.title, prompt!, going.flatMap((o) => o.issues), planFirst).then(onClose, (e: Error) => setFailed(e.message));
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set(p).add(id)));
  return (
    <Dialog title={going.length === 1 ? "Send 1 problem to Claude" : `Send ${going.length} problems to Claude`} isOpen isBusy={tasks.sending} onClose={onClose}>
      <ul className={`m-0 mt-3 max-h-70 list-none overflow-y-auto p-0 ${card}`}>
        {shown.map((o) => (
          <li key={o.id} className="border-b border-line last:border-0">
            <label className="flex cursor-pointer items-center gap-2.5 px-3.5 py-2">
              <input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} className="size-4 shrink-0 accent-(--accent-6)" />
              <span className={`min-w-0 flex-1 break-words ${picked.has(o.id) ? "" : "text-fg-2"}`}>{o.title}</span>
              <span className={`shrink-0 ${sub}`}>{o.note}</span>
            </label>
          </li>
        ))}
      </ul>
      {going.length > max && <div className="mt-2 text-(length:--text-sm) text-warning-fg">At most {max} at once. Send the rest after this task.</div>}
      <label className="mt-4 block">
        <span className="mb-1.5 block font-medium">Anything Claude should leave alone?</span>
        <input value={leave} onChange={(e) => setLeave(e.target.value)} maxLength={1000} placeholder="Do not change the text on the homepage" className={`${field} h-(--size-input)`} />
      </label>
      <div className="mt-4 mb-1.5 font-medium">Done when</div>
      <ul className="m-0 list-disc pl-4.5">
        <li>Rigora no longer finds {going.length === 1 ? "this problem" : `these ${going.length} problems`}, where it can check that before the change is live</li>
        <li>The checks of your project pass</li>
      </ul>
      {full && prompt && <pre aria-label="Full request" tabIndex={0} className={`mt-3 mb-0 max-h-50 overflow-auto rounded-(--radius-sm) bg-surface p-3 text-(length:--text-xs) leading-relaxed whitespace-pre-wrap select-text ${mono}`}>{prompt}</pre>}
      {failed && <ErrorLine className="mt-2.5">{failed}</ErrorLine>}
      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <Button variant="ghost" className="-ml-3" aria-expanded={full} onPress={() => setFull(!full)}>
          {full ? "Hide the full request" : "Show the full request"}
        </Button>
        <Button className="ml-auto" isDisabled={off} onPress={() => void send(true)}>
          Show me the plan first
        </Button>
        <Button variant="primary" isDisabled={off} onPress={() => void send(false)}>
          {tasks.sending ? "Sending…" : "Send"}
        </Button>
      </div>
    </Dialog>
  );
}
