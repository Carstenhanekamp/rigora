import { execFile } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { Project } from "@rigora/protocol";

export type { Framework, Project } from "@rigora/protocol";
export { buildIssues, domainIssues, groupPackages, readIgnored, setIgnored, withIgnored } from "./issues.ts";
export { writeJson, writeText } from "./write.ts";
export { configFile, readConfig, updateConfig, updateConfigKeys } from "./config.ts";
export { ADVISED_BUDGET, addNote, fileOf, inboxKey, frontmatter, inboxDir, logDecision, newMemoryFile, noteOf, readMemory, UNFILLED, withLoad } from "./memory.ts";
export { slugOf } from "./slug.ts";

// Folders that are generated or installed, not written by the user.
const skipDirs = new Set([
  "node_modules",
  ".git",
  ".next",
  ".turbo",
  ".vercel",
  "dist",
  "build",
  "out",
  "coverage",
  "target",
]);

async function countFiles(dir: string, top = true): Promise<number> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error: any) {
    // A subfolder we may not read (permissions) should not stop the whole project.
    if (!top && (error?.code === "EACCES" || error?.code === "EPERM")) return 0;
    throw error;
  }
  let count = 0;
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) count += await countFiles(join(dir, entry.name), false);
    } else if (entry.isFile()) {
      count++;
    }
  }
  return count;
}

async function readPackageJson(dir: string): Promise<Record<string, any> | undefined> {
  try {
    return JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
  } catch (error: any) {
    if (error?.code === "ENOENT") return undefined;
    throw new Error(`Cannot read package.json in ${dir}: ${error.message}`);
  }
}

export async function readProject(path: string): Promise<Project> {
  const dir = resolve(path);
  const info = await stat(dir).catch(() => undefined);
  if (!info?.isDirectory()) throw new Error(`Not a folder: ${dir}`);

  const pkg = await readPackageJson(dir);
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  return {
    name: typeof pkg?.name === "string" && pkg.name ? pkg.name : basename(dir) || dir,
    path: dir,
    framework: "next" in deps ? "nextjs" : "unknown",
    payload: "payload" in deps,
    fileCount: await countFiles(dir),
  };
}

// The local Git user name, shown in the sidebar. No sign-in.
export async function readGitUser(): Promise<string | undefined> {
  try {
    const { stdout } = await promisify(execFile)("git", ["config", "user.name"]);
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}
