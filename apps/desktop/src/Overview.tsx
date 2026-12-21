import type { EnvironmentConfig, EnvKind, GitOverview, IndexStatus, Issue, McpClient, McpOverview, MemoryItem, Project } from "@rigora/protocol";
import { Badge, Button, PanelSkeleton, TopBar } from "@rigora/ui";
import { useEffect, useState } from "react";
import { changeText } from "./activity.ts";
import { openFile } from "./editor.ts";
import { ago, type GitLoad } from "./Git.tsx";
import { targetLabel } from "./Hosting.tsx";
import { missingText, ranOf, ranText, useChecks } from "./Checks.tsx";
import { areaLabel, PackagesButton, placeOf, SendIssues, SeverityIcon, type IssuesLoad } from "./Issues.tsx";
import { profileLabel } from "./Mcp.tsx";
import { call } from "./sidecar.ts";
import { TaskChip, TasksCard, taskOf, useTasks } from "./Tasks.tsx";
import { keysOf } from "@rigora/mcp/task-prompt";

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
  onOpenIssue,
  onOpenMemory,
}: {
  project: Project;
  index?: IndexStatus;
  git: GitLoad;
  issues: IssuesLoad;
  decisions?: MemoryItem[];
  onOpenIssues: () => void;
  onOpenIssue: (key: string) => void;
  onOpenMemory: (id: string) => void;
}) {
  const summary = index?.state === "ready" ? index.summary : undefined;
  const overview = git.state === "ready" ? git.git : undefined;
  const open = issues.state === "ready" ? issues.issues.filter((i) => !i.ignored) : [];
  const tasks = useTasks(project);
  const [sendFailed, setSendFailed] = useState<string>();
  // Light calls: the tools and hosts from the project's settings; Claude Code's CLI is asked at most once a minute.
  const [tools, setTools] = useState<Pick<McpOverview, "profile" | "tools" | "advisedMax"> | null>();
  const [claude, setClaude] = useState(false);
  const [hosts, setHosts] = useState<EnvironmentConfig[]>([]);
  const [openFailed, setOpenFailed] = useState<string>();
  useEffect(() => {
    call<typeof tools>("mcp.tools").then(setTools, () => setTools(null));
    call<McpClient["state"] | null>("mcp.claude").then((s) => setClaude(s === "connected"), () => undefined);
    call<EnvironmentConfig[]>("hosting.hosts").then(setHosts, () => undefined);
  }, []);
  const failing = overview?.branches.filter((b) => b.ci === "failed").length ?? 0;
  const near = open.filter((i) => i.key.startsWith("index:near-duplicate:")).length;
  const latest = decisions?.length ? Math.max(...decisions.map((d) => d.date)) : undefined;
  const checks = useChecks(issues);
  const head = overview?.branches.find((b) => b.current);
  const detail = [
    head && `${head.name} @ ${head.head.slice(0, 7)}`,
    summary?.changedAt && `last change ${ago(summary.changedAt)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const stats: [string, number | undefined, string | undefined][] = [
    ["Routes", summary?.routes, summary?.pages !== undefined ? `${summary.pages} ${summary.pages === 1 ? "page" : "pages"} · ${summary.api ?? 0} API` : undefined],
    ["Components", summary?.components, near ? `${near} near-duplicate${near === 1 ? "" : "s"}` : undefined],
    ["Branches", git.state === "ready" ? (overview?.branches.length ?? 0) : undefined, failing ? `${failing} CI run${failing === 1 ? "" : "s"} failed` : undefined],
    ["Decisions", decisions?.length, latest ? `latest ${ago(latest)}` : undefined],
  ];

  return (
    <>
      <TopBar crumbs={[project.name, "Overview"]} detail={detail || undefined}>
        {claude && <Badge tone="live">Claude Code connected</Badge>}
        <Button onPress={() => (setOpenFailed(undefined), openFile(project.path, "").catch((e) => setOpenFailed(String(e))))}>Open in editor</Button>
        {open.some((i) => !i.package) || !open.length ? <SendIssues project={project.name} issues={open} tasks={tasks} onFail={setSendFailed} /> : <PackagesButton project={project.name} issues={open} tasks={tasks} onFail={setSendFailed} />}
      </TopBar>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        {openFailed && (
          <div role="alert" className="text-(length:--text-sm) text-error-fg">
            {openFailed}
          </div>
        )}
        {sendFailed && (
          <div role="alert" className="text-(length:--text-sm) text-error-fg">
            {sendFailed}
          </div>
        )}
        <section aria-label="Key figures" className={`${card} grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))]`}>
          {stats.map(([label, value, sub], i) => (
            <div key={label} className={`px-4 py-3.5 ${i ? "border-l border-line" : ""}`}>
              <div className="text-(length:--text-sm) text-fg-2">{label}</div>
              <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{value === undefined ? <span className="text-fg-3">–</span> : value.toLocaleString("en-GB")}</div>
              {sub && <div className={`truncate text-(length:--text-sm) ${label === "Branches" ? "text-error-fg" : "text-fg-2"}`}>{sub}</div>}
            </div>
          ))}
        </section>

        <div className="flex flex-wrap items-stretch gap-3">
          <section className={`${card} min-w-0 flex-[2_1_520px] p-4`}>
            <div className="flex items-center justify-between">
              <h2 className="m-0 text-(length:--text-ui) font-semibold">Activity</h2>
              <span className="text-(length:--text-sm) text-fg-2">last {DAYS} days</span>
            </div>
            {git.state === "loading" ? <PanelSkeleton /> : git.state === "error" ? <Empty text={git.message} /> : overview ? <CommitChart git={overview} /> : <Empty text="No Git repository" />}
          </section>
          <TasksCard load={tasks.load} onAll={onOpenIssues} />
        </div>

        <div className="flex flex-wrap items-stretch gap-3">
        <section className={`${card} min-w-0 flex-[2_1_520px] p-4`}>
          <div className="flex items-center justify-between pb-2">
            <div>
              <h2 className="m-0 text-(length:--text-ui) font-semibold">Needs attention</h2>
              {issues.state === "ready" && <div className="text-(length:--text-sm) text-fg-2">{[`${open.length} ${open.length === 1 ? "issue" : "issues"}`, ranText(checks.load)].filter(Boolean).join(" · ")}</div>}
            </div>
            <Button onPress={onOpenIssues}>All issues</Button>
          </div>
          {issues.state === "loading" ? (
            <PanelSkeleton />
          ) : issues.state === "error" ? (
            <Empty text={issues.message} />
          ) : open.length === 0 ? (
            <Empty text={checks.load.state !== "ready" ? "Nothing found." : ranOf(checks.load.checks) === checks.load.checks.length ? "All checks ran and found nothing." : `Nothing found so far. Not checked: ${missingText(checks.load.checks)}.`} />
          ) : (
            <ul className="m-0 list-none p-0">
              {open.slice(0, 3).map((i: Issue) => (
                <li key={i.key} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
                  <SeverityIcon severity={i.severity} />
                  <button type="button" onClick={() => onOpenIssue(i.key)} className="min-w-0 flex-1 cursor-pointer rounded-(--radius-sm) border-0 bg-transparent p-0 text-left text-(length:--text-ui) text-fg outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent-4">
                    <span className="block truncate font-medium">{i.title}</span>
                    <span className="block truncate text-(length:--text-sm) text-fg-2">{[areaLabel[i.area], placeOf(i)].filter(Boolean).join(" · ")}</span>
                  </button>
                  {taskOf(tasks.load, keysOf(i)) && <TaskChip task={taskOf(tasks.load, keysOf(i))!} />}
                  {i.source === "memory" && i.place.file && <Button onPress={() => onOpenMemory(i.place.file!)}>Fill in</Button>}
                </li>
              ))}
            </ul>
          )}
        </section>
          <section className={`${card} flex min-w-0 flex-[1_1_320px] flex-col p-4`}>
            <h2 className="m-0 mb-2 text-(length:--text-ui) font-semibold">Environments</h2>
            {git.state === "loading" ? <PanelSkeleton /> : git.state === "error" ? <Empty text={git.message} /> : overview ? <Environments git={overview} hosts={hosts} /> : <Empty text="No Git repository" />}
            {tools && <McpTools tools={tools} />}
          </section>
        </div>
      </div>
    </>
  );
}

const Empty = ({ text }: { text: string }) => <div className="py-6 text-center text-(length:--text-sm) text-fg-2">{text}</div>;

// The ring fills to the advised maximum of tools; more than that is the problem the MCP screen explains.
function McpTools({ tools }: { tools: Pick<McpOverview, "profile" | "tools" | "advisedMax"> }) {
  const active = tools.tools.filter((t) => t.active).length;
  const r = 23;
  const full = 2 * Math.PI * r;
  return (
    <div className="mt-auto flex items-center gap-3.5 px-1 pt-3">
      <svg aria-hidden="true" width="56" height="56" viewBox="0 0 56 56" className="shrink-0">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--color-surface-hover)" strokeWidth="6" />
        <circle cx="28" cy="28" r={r} fill="none" stroke={active > tools.advisedMax ? "var(--color-error-fg)" : "var(--color-fg)"} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${Math.min(1, active / tools.advisedMax) * full} ${full}`} transform="rotate(-90 28 28)" />
      </svg>
      <div className="min-w-0">
        <div className="font-semibold">MCP tools</div>
        <div className="truncate text-(length:--text-sm) text-fg-2">
          {active} active, max {tools.advisedMax} · profile {profileLabel[tools.profile]}
        </div>
      </div>
    </div>
  );
}

function Environments({ git, hosts }: { git: GitOverview; hosts: EnvironmentConfig[] }) {
  const rows = [
    ["Production", "production", git.branches.find((b) => b.name === git.defaultBranch)],
    ["Staging", "staging", git.branches.find((b) => b.name === "staging")],
  ] as const;
  const host = (kind: EnvKind) => {
    const target = hosts.find((e) => e.kind === kind)?.target;
    return target ? ` · ${targetLabel[target]}` : "";
  };
  const tone = { passed: "live", failed: "error", running: "warning" } as const;
  const label = { passed: "Passed", failed: "Failed", running: "Running" };
  return (
    <ul className="m-0 list-none rounded-(--radius-sm) bg-surface p-1">
      {rows.map(([name, kind, b]) =>
        b ? (
          <li key={name} className="flex items-center gap-3 px-2.5 py-2">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{name}</div>
              <div className="truncate text-(length:--text-sm) text-fg-2">
                {b.name} · {b.head.slice(0, 7)} · {name === "Staging" ? `${b.ahead} ${b.ahead === 1 ? "commit" : "commits"} ahead` : ago(b.date)}
                {host(kind)}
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
  const fmt = (d: number) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const total = you.reduce((a, b) => a + b, 0) + claude.reduce((a, b) => a + b, 0);
  const change = git.before === undefined ? undefined : changeText(total, git.before);

  return (
    <div className="mt-2">
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums">{total}</span>
        {change && (
          <>
            <Badge tone={change.startsWith("↑") ? "live" : "neutral"}>{change}</Badge>
            <span className="text-(length:--text-sm) text-fg-2">vs. the {DAYS} days before</span>
          </>
        )}
      </div>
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
              <span>{you[hover]} you</span>
              <span>{claude[hover]} Claude</span>
            </div>
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>Commits per day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">You and others</th>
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
          You and others
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full" style={{ background: CLAUDE }} />
          Claude Code
        </span>
      </div>
    </div>
  );
}
