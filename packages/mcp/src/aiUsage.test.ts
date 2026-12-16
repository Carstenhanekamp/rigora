import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { aiUsed, takeAiRequests } from "./aiUsage.ts";
import { setQuestions, setSites, testAi } from "./findability.ts";

const cache = mkdtempSync(join(tmpdir(), "rigora-aiusage-"));
process.env.RIGORA_CACHE_DIR = cache;
afterEach(() => void vi.useRealTimers());

it("counts per month, refuses a test that does not fit, and starts again next month", async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 31, 12), toFake: ["Date"] });
  expect(await aiUsed()).toBe(0);
  await takeAiRequests(6, 10);
  await expect(takeAiRequests(5, 10)).rejects.toThrow("deze test kost 5 verzoeken en er zijn er nog 4 van 10 over");
  // Two at once: only one gets the last four.
  const both = await Promise.allSettled([takeAiRequests(4, 10), takeAiRequests(4, 10)]);
  expect(both.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
  expect(await aiUsed()).toBe(10);
  await expect(takeAiRequests(1, 3)).rejects.toThrow("nog 0 van 3 over"); // lowered below what was used
  for (const limit of [undefined, -1, 1.5, "200"]) await expect(takeAiRequests(1, limit)).rejects.toThrow("Geen maandlimiet");
  vi.setSystemTime(new Date(2027, 0, 1, 12));
  expect(await aiUsed()).toBe(0);
});

it("sends nothing when the test does not fit or the count cannot be read", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-aiusage-root-"));
  await setSites(root, ["https://voorbeeld.nl"]);
  await setQuestions(root, undefined, ["Een", "Twee"]);
  const ask = vi.fn(async () => ({ text: "", hosts: [] }));
  const keys = { openai: "sk-openai-12345678", gemini: "gemini-12345678" };
  const before = await aiUsed();
  await expect(testAi(root, undefined, keys, before + 3, undefined, ask)).rejects.toThrow("Maandlimiet");
  expect([ask.mock.calls.length, await aiUsed()]).toEqual([0, before]);
  await testAi(root, undefined, keys, before + 4, undefined, ask);
  expect([ask.mock.calls.length, await aiUsed()]).toEqual([4, before + 4]);
  writeFileSync(join(cache, "aitest-usage.json"), "{half");
  await expect(testAi(root, undefined, keys, 1000, undefined, ask)).rejects.toThrow("onleesbaar");
  expect(ask.mock.calls.length).toBe(4);
});
