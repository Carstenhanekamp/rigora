import { randomUUID } from "node:crypto";
import { mkdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

// Text into the user's repo through a temporary file with its own name, so a crash or a second writer never
// leaves half a file. The temporary file is removed when the rename fails, so it cannot end up in a commit.
// exclusive: fail when the file already exists (a new decision never replaces another).
// A symlink (AGENTS.md → CLAUDE.md) is written through, so it stays a link.
export async function writeText(link: string, text: string, exclusive = false): Promise<void> {
  const path = exclusive ? link : await realpath(link).catch(() => link);
  await mkdir(dirname(path), { recursive: true });
  if (exclusive) return writeFile(path, text, { flag: "wx" });
  const tmp = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, path).catch(async (error) => {
    await rm(tmp, { force: true });
    throw error;
  });
}

export const writeJson = (path: string, value: unknown) => writeText(path, JSON.stringify(value, null, 2) + "\n");
