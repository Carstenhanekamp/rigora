import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ciExcerpt, readCiLog } from "./github.ts";

const log = readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "github", "run-log-failed.txt"), "utf8");

describe("CI log", () => {
  it("cuts a failed-step log to the failing tests, without timestamps or colour codes", () => {
    const { job, lines } = ciExcerpt(log);
    expect(job).toBe("build (windows-latest)");
    expect(lines[0]).toMatch(/^\s*FAIL\s+packages\/adapters\/src\/index\.test\.ts/);
    expect(lines.length).toBeLessThanOrEqual(40);
    expect(lines.join("\n")).toContain("TestTimeoutError: Test timed out in 5000ms.");
    expect(lines.join("\n")).not.toMatch(/\^\[|\x1b|\d{4}-\d\d-\d\dT\d\d:/);
    expect(lines.some((l) => l.includes("Post job cleanup"))).toBe(false);
  });

  it("names the job of the last error, keeps that error when the excerpt is long, and cuts long lines", () => {
    const rows = ["a\tx\tFAIL first", ...Array.from({ length: 50 }, (_, i) => `a\tx\tline ${i}`), "a\tx\t##[error]first job", "b\tx\tFAIL b", "b\tx\t" + "y".repeat(500), "b\tx\t##[error]second job"];
    const { job, lines } = ciExcerpt(rows.join("\n"));
    expect(job).toBe("b");
    expect(lines[0]).toBe("FAIL first");
    expect(lines).toContain("…");
    expect(lines.at(-1)).toBe("second job");
    expect(lines.length).toBeLessThanOrEqual(40);
    expect(Math.max(...lines.map((l) => l.length))).toBe(300);
  });

  it("keeps the last lines when there is no error mark, and nothing for an empty log", () => {
    const raw = Array.from({ length: 50 }, (_, i) => `lint\tRun lint\t2026-12-14T10:00:00.0000000Z line ${i}`).join("\n");
    expect(ciExcerpt(raw).lines).toEqual(Array.from({ length: 25 }, (_, i) => `line ${i + 25}`));
    expect(ciExcerpt("")).toEqual({ job: undefined, lines: [] });
    expect(ciExcerpt("a\tb\t2026-12-14T10:00:00Z tsc\na\tb\tsrc/x.ts(3,1): error TS2322: no\na\tb\t##[error]Process completed with exit code 2.").lines).toEqual([
      "src/x.ts(3,1): error TS2322: no",
      "Process completed with exit code 2.",
    ]);
  });

  it("reads the latest failed run of a branch through gh", async () => {
    const calls: string[][] = [];
    const run = async (args: string[]) => {
      calls.push(args);
      return args[1] === "list" ? JSON.stringify([{ databaseId: 7, url: "https://github.com/o/r/actions/runs/7", workflowName: "ci", status: "completed", conclusion: "failure" }]) : log;
    };
    const result = await readCiLog("/repo", "main", run);
    expect(calls[0]).toEqual(expect.arrayContaining(["--branch", "main", "--limit", "1"]));
    expect(calls[1]).toEqual(["run", "view", "7", "--log-failed"]);
    expect(result).toMatchObject({ url: "https://github.com/o/r/actions/runs/7", workflow: "ci", job: "build (windows-latest)" });
    expect(await readCiLog("/repo", "main", async () => "[]")).toBeUndefined();
    const latest = (conclusion: string) => async (args: string[]) => (args[1] === "list" ? JSON.stringify([{ databaseId: 8, url: "u", workflowName: "ci", status: "completed", conclusion }]) : "");
    expect(await readCiLog("/repo", "main", latest("success"))).toBeUndefined(); // green now: no old failure
    expect(await readCiLog("/repo", "main", latest("cancelled"))).toEqual({ url: "u", workflow: "ci", job: undefined, lines: [] });
  });
});
