import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findApps, readProject } from "./index.ts";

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
      fileCount: 18,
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

describe("findApps", () => {
  let tmp: string;
  afterEach(() => rm(tmp, { recursive: true, force: true }));
  const make = async (files: Record<string, unknown>) => {
    tmp = await mkdtemp(join(tmpdir(), "rigora-apps-"));
    for (const [file, body] of Object.entries(files)) {
      await mkdir(dirname(join(tmp, file)), { recursive: true });
      await writeFile(join(tmp, file), typeof body === "string" ? body : JSON.stringify(body));
    }
    return tmp;
  };
  const next = { dependencies: { next: "16" } };

  it("finds the website in a subfolder", async () => {
    const root = await make({ "HANDOFF.md": "", "site/package.json": { name: "shop", dependencies: { next: "16", payload: "3" } }, "site/demo/package.json": next });
    expect(await findApps(root)).toEqual([{ path: join(root, "site"), folder: "site", name: "shop", payload: true }]);
  });

  it("finds several, two folders deep, and skips what is no app", async () => {
    const root = await make({
      "package.json": { scripts: { dev: "concurrently" } },
      "web/package.json": next,
      "apps/admin/package.json": next,
      "a/b/c/package.json": next,
      "api/package.json": { dependencies: { express: "5" } },
      "broken/package.json": "{",
      "node_modules/x/package.json": next,
      ".claude/x/package.json": next,
    });
    expect((await findApps(root)).map((a) => [a.folder, a.name])).toEqual([[join("apps", "admin"), "admin"], ["web", "web"]]);
  });

  it.each([
    ["a Next.js app", { "package.json": next }],
    ["an app with another framework", { "package.json": { devDependencies: { vite: "8" } } }],
    ["an npm monorepo", { "package.json": { workspaces: ["apps/*"] } }],
    ["a pnpm monorepo", { "package.json": {}, "pnpm-workspace.yaml": "packages: [apps/*]" }],
  ])("leaves %s as it is", async (_name, files) => {
    expect(await findApps(await make({ ...files, "apps/web/package.json": next }))).toEqual([]);
  });
});
