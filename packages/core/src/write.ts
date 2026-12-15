import { randomUUID } from "node:crypto";
import { mkdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

// Text into the user's repo through a temporary file with its own name, so a crash or a second writer never
// leaves half a file. The temporary file is removed when the rename fails, so it cannot end up in a commit.
// exclusive: fail when the file already exists (a new decision never replaces another).
// A symlink to a file in the same folder (AGENTS.md → CLAUDE.md) is written through, so it stays a link.
// A link elsewhere is replaced, never followed: a repo must not make Rigora write outside it.
export async function writeText(link: string, text: string, exclusive = false): Promise<void> {
  const real = exclusive ? link : await realpath(link).catch(() => link);
  const path = dirname(real) === (await realpath(dirname(link)).catch(() => dirname(link))) ? real : link;
  await mkdir(dirname(path), { recursive: true });
  if (exclusive) return writeFile(path, text, { flag: "wx" });
  const tmp = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmp, text);
  await renameRetry(tmp, path).catch(async (error) => {
    await rm(tmp, { force: true });
    throw error;
  });
}

// Windows refuses a rename onto a file another process has open for reading (EPERM/EACCES/EBUSY) for a few ms;
// try again briefly, as graceful-fs does, so a reader polling the file does not fail a write.
async function renameRetry(from: string, to: string): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (i >= 20 || !["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      await new Promise((r) => setTimeout(r, 10 * (i + 1)));
    }
  }
}

export const writeJson = (path: string, value: unknown) => writeText(path, JSON.stringify(value, null, 2) + "\n");
