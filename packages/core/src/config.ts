import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeJson } from "./write.ts";

export const configFile = (root: string) => join(root, ".rigora", "config.json");

// Missing: empty. Broken (a merge conflict, a trailing comma): an error, so it is never written over.
export async function readConfig(root: string): Promise<Record<string, unknown>> {
  const file = configFile(root);
  const text = await readFile(file, "utf8").catch((e) => (e.code === "ENOENT" ? "{}" : Promise.reject(e)));
  try {
    const json = JSON.parse(text);
    if (json && typeof json === "object" && !Array.isArray(json)) return json;
  } catch {}
  throw new Error(`${file} kan niet worden gelezen; los het eerst op`);
}

// One key changes; other settings stay as they are. Changes run one after another, so two quick clicks both land.
let queue: Promise<unknown> = Promise.resolve();
export const updateConfig = <T>(root: string, key: string, change: (value: unknown) => T): Promise<T> => updateConfigKeys(root, (all) => ({ [key]: change(all[key]) })).then((next) => next[key] as T);
// Several keys in one write (a move that changes production and clears itself).
export function updateConfigKeys(root: string, change: (all: Record<string, unknown>) => Record<string, unknown>): Promise<Record<string, unknown>> {
  const run = queue.then(async () => {
    const all = await readConfig(root);
    const next = change(all);
    await writeJson(configFile(root), { ...all, ...next });
    return next;
  });
  queue = run.catch(() => {});
  return run;
}
