import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { connectVisitors, disconnectVisitors, formatVisitors, readVisitors } from "./visitors.ts";

const fixtures = fileURLToPath(new URL("../../../fixtures/rybbit/", import.meta.url));
const answer = (name: string) => JSON.parse(readFileSync(join(fixtures, `${name}.json`), "utf8"));
const recorded = async (url: string) => {
  const u = new URL(url);
  return answer(u.pathname.endsWith("/overview") ? "overview" : u.pathname.endsWith("/time-series") ? "time-series" : `metric-${u.searchParams.get("parameter")}`);
};

it("connects only when Rybbit accepts the key, then reads with the key per call", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-visit-"));
  expect(formatVisitors(await readVisitors(root, []))).toMatch(/^Visitor stats not connected\. No analytics script/);
  await expect(connectVisitors(root, [], { url: "http://stats.example.com", site: "3", key: "k" }, 7, recorded)).rejects.toThrow(/https/);
  await expect(connectVisitors(root, [], { url: `https://stats.example.com/${"a".repeat(200)}`, site: "3", key: "k" }, 7, recorded)).rejects.toThrow(/too long/);
  await expect(connectVisitors(root, [], { url: "https://stats.example.com", site: "3", key: "bad" }, 7, () => Promise.reject(new Error("Rybbit refused the API key")))).rejects.toThrow(/refused/);
  expect((await readVisitors(root, [])).config).toBeUndefined(); // nothing saved after a refusal

  const o = await connectVisitors(root, [], { url: "https://stats.example.com/", site: "3", key: "k" }, 30, recorded);
  expect(o.config).toEqual({ url: "https://stats.example.com", site: "3" });
  expect(o.stats?.days).toBe(30);
  expect(readFileSync(join(root, ".rigora", "config.json"), "utf8")).not.toContain("\"k\""); // the key is never written

  expect((await readVisitors(root, [])).stats).toBeUndefined(); // no key, no numbers
  const text = formatVisitors(await readVisitors(root, [], "k", 7, recorded));
  expect(text.split("\n")[0]).toBe("Rybbit stats.example.com, site 3, last 7 days");
  expect(text).toContain("1,290 visitors · 4,870 pageviews · 1,620 sessions · bounce 42% · avg visit 2m 34s");
  expect(text).toContain("Top sources: google.com 640 · (direct) 410");
  expect(formatVisitors(await readVisitors(root, [], "k", 7, () => Promise.reject(new Error("Rybbit could not be reached"))))).toBe("Rybbit stats.example.com, site 3: Rybbit could not be reached.");
  expect(formatVisitors(await readVisitors(root, [], "k", 7, () => Promise.reject(new Error("Rybbit answered with HTTP 502"))))).toContain("Rybbit answered with HTTP 502");
  expect(formatVisitors(await readVisitors(root, []), true)).toContain("not readable here");

  await disconnectVisitors(root);
  expect((await readVisitors(root, [])).config).toBeUndefined();
});
