import type { DomainCheck, Finding, GitOverview, SecurityOverview } from "@rigora/protocol";
import { expect, it } from "vitest";
import { domainNotices, endedTasks, securityNotices, taskNotice, watchNotices, type Notice } from "./notices.ts";

const DAY = 86_400_000;
const git = (branches: [string, string, "passed" | "failed" | "running"][], github: GitOverview["github"] = { state: "ok" }) =>
  ({ defaultBranch: "main", branches: branches.map(([name, head, ci]) => ({ name, head, ci })), commits: [], github }) as unknown as GitOverview;

it("tells a build that turns failed once, after a first look that is only the baseline", async () => {
  const answers = [
    git([["main", "a1", "failed"], ["feat", "b1", "passed"]]), // already failing before: no notice
    git([["main", "a1", "failed"], ["feat", "b1", "failed"]]),
    git([["main", "a1", "failed"], ["feat", "b1", "failed"]]), // the same failure again
    git([], { state: "off", reason: "offline" }), // offline keeps the baseline
    git([["main", "a1", "failed"], ["feat", "b2", "failed"]]), // a new head that fails again
  ];
  const sent: Notice[] = [];
  const stop = watchNotices({ build: true, domain: false }, { overview: async () => answers.shift(), domains: async () => [], send: (n) => sent.push(n) }, { build: 5, domain: 5 });
  while (answers.length) await new Promise((r) => setTimeout(r, 5));
  await new Promise((r) => setTimeout(r, 5));
  stop();
  expect(sent.map((n) => n.body)).toEqual(["feat", "feat"]);
});

it("runs neither costly check while switched off", async () => {
  let calls = 0;
  const stop = watchNotices({ build: false, domain: false }, { overview: async () => (calls++, undefined), domains: async () => (calls++, []), send: () => {} }, { build: 1, domain: 1 });
  await new Promise((r) => setTimeout(r, 20));
  stop();
  expect(calls).toBe(0);
});

it("tells only new high or critical findings that are not ignored", () => {
  const f = (key: string, severity: Finding["severity"]) => ({ key, severity, title: `Title ${key}` }) as Finding;
  const overview = (...findings: Finding[]) => ({ runs: [{ source: "semgrep", findings, resolved: [] }], installed: {} }) as unknown as SecurityOverview;
  const before = overview(f("old", "high"));
  const after = overview(f("old", "high"), f("new", "critical"), f("low", "low"), f("fp", "high"), f("two", "high"));
  expect(securityNotices(before, after, ["scanner:fp"])).toEqual([{ kind: "security", title: "2 new security issues", body: "Title new and 1 more" }]);
  expect(securityNotices(after, after, [])).toEqual([]);
});

it("tells domains by the Domains warnings, with a key per expiry date", () => {
  const now = Date.UTC(2026, 11, 15);
  const check = (name: string, ssl: Partial<DomainCheck["ssl"]>, registration: Partial<DomainCheck["registration"]>) => ({ name, ssl: { state: "ok", ...ssl }, registration: { state: "ok", ...registration } }) as DomainCheck;
  const notices = domainNotices(
    [check("a.nl", { state: "warning", expires: now + 10 * DAY }, { state: "warning", expires: now + 20 * DAY }), check("b.nl", { state: "ok", expires: now + 25 * DAY }, { state: "error", expires: now - DAY })],
    now,
  );
  expect(notices.map((n) => [n.title, n.body])).toEqual([
    ["Certificate expires soon", "a.nl · in 10 days"],
    ["Domain expires soon", "a.nl · in 20 days"],
    ["Domain expires soon", "b.nl · expired"],
  ]);
  expect(notices[0].key).toBe(`ssl:a.nl:${now + 10 * DAY}`);
});

it("names the task and how it ended", () => {
  expect(taskNotice({ title: "Fix the meta title", state: "failed" } as never)).toMatchObject({ kind: "claude", title: "A task got stuck", body: "Fix the meta title" });
  expect(taskNotice({ title: "X", state: "pr" } as never)).toMatchObject({ title: "A task is done", body: "X · ready for review" });
  // An agent's report is seen in the list: once per change to a state for the user, never on the first look (plan 0070).
  const t = (state: string) => [{ id: "t1", state }] as never;
  expect(endedTasks("/p", t("pr"))).toEqual([]);
  expect(endedTasks("/p", t("run"))).toEqual([]);
  expect(endedTasks("/p", t("draft")).map((x: { id: string }) => x.id)).toEqual(["t1"]);
  expect(endedTasks("/p", t("draft"))).toEqual([]);
  expect(taskNotice({ title: "X", state: "draft", note: "test fails" } as never)).toMatchObject({ title: "Your turn", body: "X · test fails" });
});
