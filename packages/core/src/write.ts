import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

// JSON into the user's repo through a temporary file with its own name, so a crash or a second writer never
// leaves half a file. The temporary file is removed when the rename fails, so it cannot end up in a commit.
export async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2) + "\n");
  await rename(tmp, path).catch(async (error) => {
    await rm(tmp, { force: true });
    throw error;
  });
}
