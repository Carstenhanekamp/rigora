import type { DomainCheck, Finding, GitOverview, SecurityOverview } from "@rigora/protocol";
import { expect, it } from "vitest";
import { domainNotices, securityNotices, taskNotice, watchNotices, type Notice } from "./notices.ts";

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
  const f = (key: string, severity: Finding["severity"]) => ({ key, severity, title: `Titel ${key}` }) as Finding;
  const overview = (...findings: Finding[]) => ({ runs: [{ source: "semgrep", findings, resolved: [] }], installed: {} }) as unknown as SecurityOverview;
  const before = overview(f("old", "high"));
  const after = overview(f("old", "high"), f("new", "critical"), f("low", "low"), f("fp", "high"), f("two", "high"));
  expect(securityNotices(before, after, ["scanner:fp"])).toEqual([{ kind: "security", title: "2 nieuwe beveiligingsissues", body: "Titel new en 1 meer" }]);
  expect(securityNotices(after, after, [])).toEqual([]);
});

it("tells domains by the Domeinen warnings, with a key per expiry date", () => {
  const now = Date.UTC(2026, 11, 15);
  const check = (name: string, ssl: Partial<DomainCheck["ssl"]>, registration: Partial<DomainCheck["registration"]>) => ({ name, ssl: { state: "ok", ...ssl }, registration: { state: "ok", ...registration } }) as DomainCheck;
  const notices = domainNotices(
    [check("a.nl", { state: "warning", expires: now + 10 * DAY }, { state: "warning", expires: now + 20 * DAY }), check("b.nl", { state: "ok", expires: now + 25 * DAY }, { state: "error", expires: now - DAY })],
    now,
  );
  expect(notices.map((n) => [n.title, n.body])).toEqual([
    ["Certificaat verloopt bijna", "a.nl · over 10 dagen"],
    ["Domein verloopt bijna", "a.nl · over 20 dagen"],
    ["Domein verloopt bijna", "b.nl · verlopen"],
  ]);
  expect(notices[0].key).toBe(`ssl:a.nl:${now + 10 * DAY}`);
});

it("names the task and how it ended", () => {
  expect(taskNotice({ title: "Fix de meta-titel", state: "failed" } as never)).toMatchObject({ kind: "claude", title: "Claude is vastgelopen", body: "Fix de meta-titel" });
  expect(taskNotice({ title: "X", state: "pr" } as never)).toMatchObject({ title: "Claude is klaar", body: "X · klaar voor review" });
  expect(taskNotice({ title: "X", state: "draft", note: "test faalt" } as never)).toMatchObject({ title: "Jij bent aan zet", body: "X · test faalt" });
});
