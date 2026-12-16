import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activityOf, begin, onActivity, once } from "./activity.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("shows what runs longer than half a second, per project", () => {
  const changed = vi.fn();
  onActivity(changed);
  const scan = { id: "scan:osv", label: "OSV-Scanner-scan", page: "security" };
  begin("/a", scan)(); // quick: never shown
  vi.advanceTimersByTime(1000);
  expect(changed).not.toHaveBeenCalled();

  const end = begin("/a", scan);
  const endAgain = begin("/a", scan);
  vi.advanceTimersByTime(500);
  expect(activityOf("/a")).toEqual([{ ...scan, since: expect.any(Number) }]); // the same twice is one row
  expect(activityOf("/b")).toEqual([]);
  end();
  expect(activityOf("/a")).toHaveLength(1);
  endAgain();
  expect(activityOf("/a")).toEqual([]);
  expect(changed).toHaveBeenLastCalledWith("/a");
});

it("runs the same long call once, and again after it ended or failed", async () => {
  let finish = (_: string) => {};
  const run = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
  const first = once("/a", "findability.aitest", { site: "x" }, run);
  const second = once("/a", "findability.aitest", { site: "x" }, run);
  once("/b", "findability.aitest", { site: "x" }, async () => ""); // another project is another call
  expect(run).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(500);
  expect(activityOf("/a")).toMatchObject([{ id: "findability.aitest", page: "findability" }]);
  finish("ok");
  expect(await Promise.all([first, second])).toEqual(["ok", "ok"]);
  expect(activityOf("/a")).toEqual([]);

  await expect(once("/a", "findability.aitest", { site: "x" }, () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
  expect(await once("/a", "findability.aitest", { site: "x" }, async () => "again")).toBe("again");
});

it("crawls a site once, with or without speed", async () => {
  const run = vi.fn(async () => "report");
  await Promise.all([once("/a", "findability.check", { speed: true, key: "k" }, run), once("/a", "findability.check", { speed: false }, run)]);
  expect(run).toHaveBeenCalledTimes(1);
});
