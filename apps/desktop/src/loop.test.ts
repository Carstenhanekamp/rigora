import { readFileSync } from "node:fs";
import type { CheckRow, ClaudeTask, Issue } from "@rigora/protocol";
import { APPROVED, CHANGE, NO_ACCESS, NO_ANSWER } from "@rigora/mcp/task-prompt";
import { expect, it } from "vitest";
import { nextStepOf, proofOf, solvesOf, stepsOf } from "./Fix.tsx";
import { explain, hidesCode, needsYou } from "./issueText.ts";
import { issueOptions, issuesPrompt } from "./Issues.tsx";
import { outcomeOf, outcomeText } from "./merged.ts";
import { withLimits } from "./SendWindow.tsx";
import { taskOf, type TasksLoad } from "./Tasks.tsx";

const issue = (key: string, more: Partial<Issue> = {}): Issue => ({ key, source: "index", title: key, severity: "error", place: {}, area: "security", ...more });
const task = (over: Partial<ClaudeTask>): ClaudeTask => ({ id: "t000001", title: "x", prompt: "x", created: 1, updated: 1, state: "pr", issues: [], ...over });

it("has its own words for every findability rule that becomes an issue", () => {
  const rules = readFileSync(new URL("../../../packages/checks/src/rules.ts", import.meta.url), "utf8");
  const titles = rules.match(/const TITLES[^{]*\{([\s\S]*?)\n\};/)![1];
  const ids = [...new Set([...titles.matchAll(/^  "?([a-z0-9-]+)"?:/gm), ...rules.matchAll(/rule: "([a-z0-9-]+)"/g)].map((m) => m[1]))];
  const screenOnly = new Set(rules.match(/SCREEN_ONLY = new Set\(\[(.*?)\]/)![1].match(/[a-z0-9-]+/g));
  expect(ids.length).toBeGreaterThan(35);
  const generic = explain(issue("findability:unknown-rule:error")).what;
  const missing = ids.filter((id) => !screenOnly.has(id) && explain(issue(`findability:${id}:error`)).what === generic);
  expect(missing).toEqual([]);
  expect(explain(issue("findability:shop.example:3000:h1:warning")).what).toContain("main heading"); // a second site has its host in the key
});

it("explains each kind in full, and says who has to act", () => {
  for (const key of ["index:near-duplicate:a#A", "payload:open-write:a", "payload:open-create:a", "payload:secret:a", "payload:upload-alt:a", "payload:no-drafts:a", "git:ci-failed:main:abc1234", "domain:dns:error:a.nl", "domain:ssl:error:a.nl", "domain:registration:error:a.nl", "domain:mail:error:a.nl", "domain:dkim:warning:a.nl", "memory:unfilled:x", "scanner:gitleaks:key:a:b", "scanner:semgrep:a", "scanner:osv:a", "scanner:security-review:a"]) {
    const e = explain(issue(key));
    expect([e.what, e.risk, e.sure].every(Boolean), key).toBe(true);
    expect(!!e.claude || !!e.you?.length, key).toBe(true);
  }
  expect(["domain:dns:error:a.nl", "scanner:gitleaks:key:a:b", "scanner:semgrep:a"].map((k) => needsYou(issue(k)))).toEqual([true, true, false]);
});

it("ticks errors before warnings, at most twenty, and sends what the user wants left alone", () => {
  const options = issueOptions([...Array.from({ length: 25 }, (_, n) => issue(`payload:${n}`)), issue("payload:w", { severity: "warning" })]);
  expect([options.length, options.filter((o) => o.on).length, options.at(-1)!.on]).toEqual([26, 20, false]);
  expect(issueOptions([issue("payload:w", { severity: "warning" })])[0].on).toBe(true);
  expect(withLimits("Fix.", " the homepage ")).toBe("Fix.\n\nThe user says to leave this alone: the homepage");
  expect(withLimits("Fix.", " ")).toBe("Fix.");
});

it("keeps an issue with a ready fix or a plan from being sent twice", () => {
  const load = (t: ClaudeTask): TasksLoad => ({ state: "ready", tasks: [t] });
  expect(taskOf(load(task({ issues: ["a"] })), "a")?.state).toBe("pr");
  expect(taskOf(load(task({ issues: ["a"], state: "plan" })), "a")?.state).toBe("plan");
  // A new commit that fails on the same branch is the same work.
  expect(taskOf(load(task({ issues: ["git:ci-failed:main:abc1234"], state: "run" })), "git:ci-failed:main:def5678")).toBeDefined();
  expect(taskOf(load(task({ issues: ["git:ci-failed:main:abc1234"], state: "run" })), "git:ci-failed:next:def5678")).toBeUndefined();
});

it("says no longer detected only after Rigora looked", () => {
  const checks: CheckRow[] = [{ id: "code", state: "ran", issues: 0, at: 50 }, { id: "domains", state: "ran", issues: 0, at: 200 }, { id: "osv", state: "failed", issues: 0, at: 200 }];
  const merged = (over: Partial<ClaudeTask>) => task({ state: "done", merged: "a", mergedAt: 100, ...over });
  const later = outcomeOf(merged({ issues: ["payload:secret:a", "scanner:osv:a"] }), [], checks);
  expect([later, outcomeText(later)]).toEqual([{ gone: 0, open: [], later: 2 }, "Not checked again"]); // the code was read before the merge; the scan failed
  const seen = outcomeOf(merged({ issues: ["domain:dns:error:a.nl", "domain:ssl:error:a.nl"] }), [issue("domain:ssl:error:a.nl", { at: 200 })], checks);
  expect([seen.gone, seen.open, outcomeText(seen)]).toEqual([1, ["domain:ssl:error:a.nl"], "1 of 2 no longer detected"]);
  // A Semgrep key moves to the next hit when one is solved, so only the check of what was merged counts.
  const hit = "scanner:semgrep:r:a.ts:1";
  expect(outcomeOf(merged({ mainAt: 150, issues: [hit], problems: [{ key: hit, state: "gone" }] }), [issue(hit)], [{ id: "semgrep", state: "ran", issues: 1, at: 200 }]).gone).toBe(1);
  // The folder does not have the merge, so what is found there says nothing; the check of what was merged does.
  const behind = merged({ behind: "main", mainAt: 150, issues: ["payload:secret:a"], problems: [{ key: "payload:secret:a", state: "gone" }] });
  expect(outcomeOf(behind, [issue("payload:secret:a")], [{ id: "code", state: "ran", issues: 1, at: 300 }]).gone).toBe(1);
});

it("shows where a task is, and never live on a guess", () => {
  const at = (t: ClaudeTask, live?: boolean) => Object.fromEntries(stepsOf(t, live).map((s) => [s.name, s.state]));
  expect(at(task({ state: "run" }))).toMatchObject({ Built: "now", Checked: "off", Merged: "off", Live: "off" });
  expect(at(task({ state: "plan", planFirst: true }))).toMatchObject({ Planned: "now", Built: "off" });
  expect(at(task({}))).toMatchObject({ Built: "ok", Checked: "ok", Merged: "off" });
  expect(at(task({ fresh: 2 })).Checked).toBe("now"); // new commits that were not checked
  expect(at(task({ state: "draft" })).Checked).toBe("open");
  expect(at(task({ state: "done", merged: "a" })).Live).toBe("off");
  expect(at(task({ state: "done", merged: "a" }), true)).toMatchObject({ Merged: "ok", Live: "ok" });
});

it("always has one next step when the user is next", () => {
  const does = (over: Partial<ClaudeTask>) => nextStepOf(task({ own: true, commit: "a", pr: "#1", ...over }))?.does;
  expect(does({ state: "draft", note: "typecheck fails (a.ts:1) · 2 of 3 problems are still found" })).toBe("fix");
  expect(does({ state: "draft", note: "installing did not work: Error: x" })).toBe("fix");
  // Claude cannot give access to a repository or make GitHub answer.
  expect(nextStepOf(task({ own: true, state: "draft", note: `lint fails · ${NO_ACCESS}` }))).toMatchObject({ does: "check", command: "gh auth login", open: ["lint fails", NO_ACCESS] });
  for (const note of [NO_ANSWER, "work was added during the checks; check again", "the branch on GitHub differs from the task's folder", "the second review did not work: no answer"]) expect(does({ state: "draft", note })).toBe("check");
  expect(does({ state: "failed", note: "x" })).toBe("retry");
  expect(does({ state: "pr" })).toBe("merge");
  expect(does({ state: "pr", fresh: 1 })).toBe("check"); // never merge what was not checked
  expect(does({ state: "done", pr: undefined })).toBe("check"); // checked, but nothing to merge yet
  expect([does({ state: "done", commit: undefined }), does({ state: "run" }), does({ state: "plan" }), does({ state: "done", merged: "a" })]).toEqual([undefined, undefined, undefined, undefined]);
});

it("says why there was no second review, also when it is switched on", () => {
  const note = (t: Partial<ClaudeTask>, on: boolean) => proofOf(task({ checks: [], ...t }), on).find((p) => p.text.includes("second look"))?.note;
  expect(note({ state: "draft" }, true)).toBe("Rigora does this when nothing else is open");
  expect(note({ state: "draft" }, false)).toMatch(/^Switch on/);
});

it("reads what a task solves from its prompt, so a solved problem keeps its name", () => {
  const list = [issue("a", { title: 'Say "hi"' }), issue("b", { title: "Two" })];
  expect(solvesOf({ title: "Fix 2 errors", prompt: issuesPrompt("shop", list), issues: ["a", "b"] }, [])).toEqual(['Say "hi"', "Two"]);
  expect(solvesOf({ title: "Review", prompt: "Check commit abc", issues: [] }, [])).toEqual(["Review"]);
  // The plan and the change the user asked for are not problems, and odd quotes never break the page.
  const prompt = issuesPrompt("shop", list);
  for (const added of [`${APPROVED}\n- "Save" says what it does`, `${CHANGE} this\n- "Cancel" too`]) expect(solvesOf({ title: "x", prompt: `${prompt}\n\n${added}`, issues: [] }, [])).toEqual(['Say "hi"', "Two"]);
  expect(solvesOf({ title: "x", prompt: 'Do\n- "\\d+" is matched\n- "two\nlines"', issues: [] }, [])).toEqual(["x"]);
});

it("never shows the code of an issue that can hold a key or password", () => {
  const hides = ["scanner:gitleaks:key:a:b", "payload:secret:a", "scanner:semgrep:javascript.jsonwebtoken.security.jwt-hardcode.hardcoded-jwt-secret:a.js:1", "scanner:semgrep:generic.detected-private-key:a.js:1", "scanner:semgrep:generic.detected-generic-secret:a.js:1", "scanner:semgrep:x.password-in-url:a.js:1"];
  expect(hides.filter((k) => !hidesCode(issue(k)))).toEqual([]);
  expect(hidesCode(issue("scanner:security-review:1", { title: "API key in the code" }))).toBe(true);
  expect(["scanner:semgrep:javascript.express.open-redirect:a.js:1", "payload:open-write:a", "index:near-duplicate:PasswordInput"].filter((k) => hidesCode(issue(k)))).toEqual([]);
});
