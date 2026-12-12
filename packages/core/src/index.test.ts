import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readProject } from "./index.ts";

const fixture = join(import.meta.dirname, "..", "..", "..", "fixtures", "example-shop");

describe("readProject", () => {
  let tmp: string | undefined;
  afterEach(async () => {
    if (tmp) await rm(tmp, { recursive: true, force: true });
    tmp = undefined;
  });

  it("detects Next.js and Payload in the example project", async () => {
    const project = await readProject(fixture);
    expect(project).toEqual({
      name: "example-shop",
      path: fixture,
      framework: "nextjs",
      payload: true,
      fileCount: 12,
    });
  });

  it("uses the folder name and skips generated folders", async () => {
    tmp = await mkdtemp(join(tmpdir(), "rigora-"));
    await writeFile(join(tmp, "index.html"), "<h1>hi</h1>");
    for (const dir of ["node_modules/x", ".git", ".next"]) {
      await mkdir(join(tmp, dir), { recursive: true });
      await writeFile(join(tmp, dir, "file.js"), "");
    }
    const project = await readProject(tmp);
    expect(project.name).toBe(basename(tmp));
    expect(project.framework).toBe("unknown");
    expect(project.fileCount).toBe(1);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("skips subfolders it may not read", async () => {
    tmp = await mkdtemp(join(tmpdir(), "rigora-"));
    await writeFile(join(tmp, "a.txt"), "");
    await mkdir(join(tmp, "locked"));
    await writeFile(join(tmp, "locked", "b.txt"), "");
    await chmod(join(tmp, "locked"), 0o000);
    try {
      expect((await readProject(tmp)).fileCount).toBe(1);
    } finally {
      await chmod(join(tmp, "locked"), 0o755);
    }
  });

  it("fails on a path that is not a folder", async () => {
    await expect(readProject(join(fixture, "package.json"))).rejects.toThrow("Not a folder");
  });
});
