import { writeJson } from "@rigora/core";
import { cacheDir } from "@rigora/index";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Requests of the AI test this calendar month (decision 0077): one count per computer, because the keys are per computer too.
// shortcut: the count lives in the cache folder, so clearing that starts at 0; move it when that shows up in practice.
const file = () => join(cacheDir(), "aitest-usage.json");
const month = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

// Only a missing file means none yet: a count that cannot be read must not let a test through.
export async function aiUsed(): Promise<number> {
  try {
    const v = JSON.parse(await readFile(file(), "utf8")) as { month: string; requests: number };
    if (!Number.isInteger(v.requests)) throw new Error("no count");
    return v.month === month() ? v.requests : 0;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw new Error(`Het aantal verzoeken van deze maand is onleesbaar. Verwijder ${file()} om opnieuw te tellen.`);
  }
}

// Counts the whole test before its first request, or refuses it. One after another, so tests of two sites never both take the last ones.
let chain: Promise<unknown> = Promise.resolve();
export function takeAiRequests(count: number, limit: unknown): Promise<void> {
  const next = chain.then(async () => {
    if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 0) throw new Error("Geen maandlimiet");
    const used = await aiUsed();
    if (used + count > limit) throw new Error(`Maandlimiet: deze test kost ${count} verzoeken en er zijn er nog ${Math.max(0, limit - used)} van ${limit} over`);
    await writeJson(file(), { month: month(), requests: used + count });
  });
  chain = next.catch(() => {});
  return next;
}
