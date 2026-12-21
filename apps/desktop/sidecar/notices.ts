import type { ClaudeTask, DomainCheck, GitOverview, SecurityOverview } from "@rigora/protocol";

// Meldingen (plan 0036): what the sidecar tells the UI. The UI decides from the user's switches whether the OS shows it.
export type NoticeKind = "build" | "claude" | "security" | "domain";
export type Notice = { kind: NoticeKind; title: string; body: string; key?: string }; // with a key: shown once per key, ever

const DAY = 86_400_000;
const days = (d: number) => (d < 0 ? "expired" : d === 0 ? "today" : d === 1 ? "in 1 day" : `in ${d} days`);

export const taskNotice = (t: ClaudeTask): Notice => ({
  kind: "claude",
  title: t.state === "failed" ? "A task got stuck" : t.state === "plan" ? "The plan is ready" : t.state === "draft" ? "Your turn" : "A task is done",
  body: t.state === "pr" ? `${t.title} · ready for review` : t.state === "draft" && t.note ? `${t.title} · ${t.note}` : t.title,
});

// Tasks that just came to the user (plan 0070): the agent reports through rigora_task in another process, so the app's poll of the
// list is where a change is seen. The first look per project is only the baseline.
const ENDS = new Set<ClaudeTask["state"]>(["pr", "done", "draft", "failed"]);
const seen = new Map<string, ClaudeTask["state"]>();
let seenRoot: string | undefined;
export function endedTasks(root: string, tasks: ClaudeTask[]): ClaudeTask[] {
  const first = seenRoot !== root;
  if (first) (seen.clear(), (seenRoot = root));
  const ended = tasks.filter((t) => !first && ENDS.has(t.state) && seen.get(t.id) !== t.state && !t.merged);
  for (const t of tasks) seen.set(t.id, t.state);
  return ended;
}

// "#42 is merged": also when someone merged it on GitHub.
export const mergedNotice = (t: ClaudeTask): Notice => {
  const n = t.pr?.match(/(\d+)\/?$/)?.[1];
  return { kind: "claude", title: n ? `#${n} is merged` : "Merged", body: t.behind ? `${t.title} · not in your folder yet` : t.title, key: `merged:${t.id}` };
};

// Branch heads whose CI failed. A head that was not failing at the last look is new; the first look is only the baseline.
export const failing = (o: GitOverview) => new Set(o.branches.filter((b) => b.ci === "failed").map((b) => `${b.name}\n${b.head}`));
export const buildNotices = (before: Set<string> | undefined, now: Set<string>): Notice[] =>
  before ? [...now].filter((k) => !before.has(k)).map((k) => ({ kind: "build", title: "Build failed", body: k.split("\n")[0] })) : [];

// High or critical findings of a scan that were not there before it and are not ignored as false positives.
export function securityNotices(before: SecurityOverview, after: SecurityOverview, ignored: string[]): Notice[] {
  const old = new Set(before.runs.flatMap((r) => r.findings.map((f) => f.key)));
  const fresh = after.runs.flatMap((r) => r.findings).filter((f) => (f.severity === "critical" || f.severity === "high") && !old.has(f.key) && !ignored.includes(`scanner:${f.key}`));
  if (!fresh.length) return [];
  return [{ kind: "security", title: fresh.length === 1 ? "New security issue" : `${fresh.length} new security issues`, body: fresh[0].title + (fresh.length > 1 ? ` and ${fresh.length - 1} more` : "") }];
}

// The Domeinen check's own warnings: registration within 30 days, a certificate within 14 (most renew themselves at 30).
export function domainNotices(checks: DomainCheck[], now = Date.now()): Notice[] {
  return checks.flatMap((c) =>
    ([["Certificate expires soon", "ssl", c.ssl], ["Domain expires soon", "registration", c.registration]] as const)
      .filter(([, , x]) => x.expires !== undefined && (x.state === "warning" || x.state === "error"))
      .map(([title, id, x]): Notice => ({ kind: "domain", title, body: `${c.name} · ${days(Math.floor((x.expires! - now) / DAY))}`, key: `${id}:${c.name}:${x.expires}` })),
  );
}

type Watch = { overview: () => Promise<GitOverview | undefined>; domains: () => Promise<DomainCheck[]>; send: (n: Notice) => void };

// The two checks that cost something run only while switched on and a project is open: GitHub every 5 minutes through the
// cached gh runner, domains hourly from their cache (which refreshes itself once a day). Returns the stop function.
export function watchNotices(on: { build: boolean; domain: boolean }, w: Watch, every = { build: 5 * 60_000, domain: 60 * 60_000 }): () => void {
  let before: Set<string> | undefined;
  let stopped = false; // a check still running after stop (project switch, switch off) sends nothing
  const send = (n: Notice) => void (stopped || w.send(n));
  // .catch after .then: a throw inside the handler must not become an unhandled rejection that ends the sidecar.
  const build = () =>
    w
      .overview()
      .then((o) => {
        if (stopped || o?.github.state !== "ok") return; // offline or no GitHub: keep the last baseline
        const now = failing(o);
        buildNotices(before, now).forEach(send);
        before = now;
      })
      .catch(() => {});
  const domain = () =>
    w
      .domains()
      .then((c) => domainNotices(c).forEach(send))
      .catch(() => {});
  const timers = [on.build && (build(), setInterval(build, every.build)), on.domain && (domain(), setInterval(domain, every.domain))].filter((t) => !!t);
  return () => ((stopped = true), timers.forEach(clearInterval));
}
