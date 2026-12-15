import type { GitOverview, IndexStatus, Issue, Project } from "@rigora/protocol";
import { Badge, Button, PanelSkeleton, TopBar } from "@rigora/ui";
import { useState } from "react";
import { ago, type GitLoad } from "./Git.tsx";
import { issuesPrompt, placeOf, SeverityIcon, type IssuesLoad } from "./Issues.tsx";
import { TaskChip, TasksCard, taskOf, useTasks } from "./Tasks.tsx";

const DAYS = 14;
const CLAUDE = "#A855F7"; // data colour for Claude Code, as on the board
const card = "rounded-(--radius-md) border border-line bg-bg";

// Overzicht board: key numbers, commits per day and the tasks at Claude, then what needs attention and the environments.
export function OverviewPage({
  project,
  index,
  git,
  issues,
  decisions,
  onOpenIssues,
}: {
  project: Project;
  index?: IndexStatus;
  git: GitLoad;
  issues: IssuesLoad;
  decisions?: number;
  onOpenIssues: () => void;
}) {
  const summary = index?.state === "ready" ? index.summary : undefined;
  const overview = git.state === "ready" ? git.git : undefined;
  const open = issues.state === "ready" ? issues.issues.filter((i) => !i.ignored) : [];
  const [copied, setCopied] = useState(false);
  const tasks = useTasks(project);
  const [sendFailed, setSendFailed] = useState<string>();
  const toClaude = open.filter((i) => !taskOf(tasks.load, i.key));
  const head = overview?.branches.find((b) => b.current);
  const detail = [
    head && `${head.name} @ ${head.head.slice(0, 7)}`,
    summary && `laatste index ${new Date(summary.indexedAt).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const stats: [string, number | undefined][] = [
    ["Routes", summary?.routes],
    ["Componenten", summary?.components],
    ["Branches", git.state === "ready" ? (overview?.branches.length ?? 0) : undefined],
    ["Besluiten", decisions],
  ];

  return (
    <>
      <TopBar crumbs={[project.name, "Overzicht"]} detail={detail || undefined}>
        <Button
          variant="primary"
          isDisabled={!toClaude.length || tasks.sending}
          onPress={() =>
            tasks
              .send(`${toClaude.length === 1 ? "Issue" : `${toClaude.length} issues`} oplossen`, issuesPrompt(project.name, toClaude), toClaude.map((i) => i.key))
              .then(
                () => (setSendFailed(undefined), setCopied(true), setTimeout(() => setCopied(false), 1500)),
                (error: Error) => setSendFailed(error.message),
              )
          }
        >
          {copied ? "Gekopieerd" : "Naar Claude"}
        </Button>
      </TopBar>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        {sendFailed && (
          <div role="alert" className="text-(length:--text-sm) text-error-fg">
            {sendFailed}
          </div>
        )}
        <section aria-label="Kerncijfers" className={`${card} grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))]`}>
          {stats.map(([label, value], i) => (
            <div key={label} className={`px-4 py-3.5 ${i ? "border-l border-line" : ""}`}>
              <div className="text-(length:--text-sm) text-fg-2">{label}</div>
              <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{value === undefined ? <span className="text-fg-3">–</span> : value.toLocaleString("nl-NL")}</div>
            </div>
          ))}
        </section>

        <div className="flex flex-wrap items-stretch gap-3">
          <section className={`${card} min-w-0 flex-[2_1_520px] p-4`}>
            <div className="flex items-center justify-between">
              <h2 className="m-0 text-(length:--text-ui) font-semibold">Activiteit</h2>
              <span className="text-(length:--text-sm) text-fg-2">laatste {DAYS} dagen</span>
            </div>
            {git.state === "loading" ? <PanelSkeleton /> : git.state === "error" ? <Empty text={git.message} /> : overview ? <CommitChart git={overview} /> : <Empty text="Geen Git-repository" />}
          </section>
          <TasksCard load={tasks.load} onAll={onOpenIssues} />
        </div>

        <div className="flex flex-wrap items-stretch gap-3">
        <section className={`${card} min-w-0 flex-[2_1_520px] p-4`}>
          <div className="flex items-center justify-between pb-2">
            <div>
              <h2 className="m-0 text-(length:--text-ui) font-semibold">Aandacht nodig</h2>
              {issues.state === "ready" && open.length > 0 && <div className="text-(length:--text-sm) text-fg-2">{Math.min(3, open.length)} van {open.length} open issues</div>}
            </div>
            <Button onPress={onOpenIssues}>Alle issues</Button>
          </div>
          {issues.state === "loading" ? (
            <PanelSkeleton />
          ) : issues.state === "error" ? (
            <Empty text={issues.message} />
          ) : open.length === 0 ? (
            <Empty text="Niets dat aandacht nodig heeft." />
          ) : (
            <ul className="m-0 list-none p-0">
              {open.slice(0, 3).map((i: Issue) => (
                <li key={i.key} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
                  <SeverityIcon severity={i.severity} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{i.title}</div>
                    {placeOf(i) && <div className="truncate text-(length:--text-sm) text-fg-2">{placeOf(i)}</div>}
                  </div>
                  {taskOf(tasks.load, i.key) && <TaskChip task={taskOf(tasks.load, i.key)!} />}
                </li>
              ))}
            </ul>
          )}
        </section>
          <section className={`${card} flex min-w-0 flex-[1_1_320px] flex-col p-4`}>
            <h2 className="m-0 mb-2 text-(length:--text-ui) font-semibold">Omgevingen</h2>
            {git.state === "loading" ? <PanelSkeleton /> : git.state === "error" ? <Empty text={git.message} /> : overview ? <Environments git={overview} /> : <Empty text="Geen Git-repository" />}
          </section>
        </div>
      </div>
    </>
  );
}

const Empty = ({ text }: { text: string }) => <div className="py-6 text-center text-(length:--text-sm) text-fg-2">{text}</div>;

function Environments({ git }: { git: GitOverview }) {
  const rows = [
    ["Productie", git.branches.find((b) => b.name === git.defaultBranch)],
    ["Staging", git.branches.find((b) => b.name === "staging")],
  ] as const;
  const tone = { passed: "live", failed: "error", running: "warning" } as const;
  const label = { passed: "Geslaagd", failed: "Mislukt", running: "Bezig" };
  return (
    <ul className="m-0 list-none rounded-(--radius-sm) bg-surface p-1">
      {rows.map(([name, b]) =>
        b ? (
          <li key={name} className="flex items-center gap-3 px-2.5 py-2">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{name}</div>
              <div className="truncate text-(length:--text-sm) text-fg-2">
                {b.name} · {b.head.slice(0, 7)} · {name === "Staging" ? `${b.ahead} ${b.ahead === 1 ? "commit" : "commits"} voor` : ago(b.date)}
              </div>
            </div>
            {b.ci && <Badge tone={tone[b.ci]}>{label[b.ci]}</Badge>}
          </li>
        ) : null,
      )}
    </ul>
  );
}

// Commits per day, you against Claude Code; others count as you would not tell them apart here.
function CommitChart({ git }: { git: GitOverview }) {
  const [hover, setHover] = useState<number>();
  // Calendar days in local time, so a day with a clock change still starts at midnight.
  const now = new Date();
  const day = (k: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - k).getTime();
  const days = Array.from({ length: DAYS }, (_, i) => day(DAYS - 1 - i));
  const count = (claude: boolean) => days.map((d, i) => git.commits.filter((c) => c.date >= d && c.date < (days[i + 1] ?? day(-1)) && (c.who === "claude") === claude).length);
  const you = count(false);
  const claude = count(true);
  const W = 640;
  const H = 150;
  const max = Math.max(4, ...you, ...claude);
  const step = W / (DAYS - 1);
  const y = (v: number) => H - 8 - (v / max) * (H - 20);
  const line = (vals: number[]) => vals.map((v, i) => (i ? `C${(i - 0.5) * step} ${y(vals[i - 1])} ${(i - 0.5) * step} ${y(v)} ${i * step} ${y(v)}` : `M0 ${y(v)}`)).join(" ");
  const fmt = (d: number) => new Date(d).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
  const total = you.reduce((a, b) => a + b, 0) + claude.reduce((a, b) => a + b, 0);

  return (
    <div className="mt-2">
      <div className="text-2xl font-semibold tabular-nums">{total}</div>
      <div className="relative mt-2">
        <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-36 w-full">
          <path d={line(you)} fill="none" stroke="var(--color-fg)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          <path d={line(claude)} fill="none" stroke={CLAUDE} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          {hover !== undefined && <path d={`M${hover * step} 0V${H}`} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />}
          {days.map((_, i) => (
            <rect key={i} x={Math.max(0, i * step - step / 2)} y={0} width={step} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(undefined)} />
          ))}
        </svg>
        {hover !== undefined && (
          <div
            className={`pointer-events-none absolute top-2 rounded-(--radius-sm) border border-line bg-bg px-2.5 py-2 whitespace-nowrap`}
            style={hover > DAYS / 2 ? { right: `${((DAYS - 1 - hover) / (DAYS - 1)) * 100 + 3}%` } : { left: `calc(${(hover / (DAYS - 1)) * 100}% + 16px)` }}
          >
            <div className="text-(length:--text-sm) text-fg-2">{fmt(days[hover])}</div>
            <div className="flex gap-2.5 font-medium tabular-nums">
              <span>{you[hover]} jij</span>
              <span>{claude[hover]} Claude</span>
            </div>
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>Commits per dag</caption>
        <thead>
          <tr>
            <th scope="col">Dag</th>
            <th scope="col">Jij en anderen</th>
            <th scope="col">Claude Code</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d, i) => (
            <tr key={d}>
              <th scope="row">{fmt(d)}</th>
              <td>{you[i]}</td>
              <td>{claude[i]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-between pt-1.5 text-(length:--text-xs) text-fg-3">
        <span>{fmt(days[0])}</span>
        <span>{fmt(days[DAYS / 2])}</span>
        <span>{fmt(days[DAYS - 1])}</span>
      </div>
      <div className="flex gap-3.5 pt-2 text-(length:--text-sm) text-fg-2">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-fg" />
          Jij en anderen
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full" style={{ background: CLAUDE }} />
          Claude Code
        </span>
      </div>
    </div>
  );
}
