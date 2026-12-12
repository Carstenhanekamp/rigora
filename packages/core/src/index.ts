import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

export type Framework = "nextjs" | "unknown";

export interface Project {
  name: string;
  path: string;
  framework: Framework;
  payload: boolean;
  fileCount: number;
}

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

async function countFiles(dir: string): Promise<number> {
  let count = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) count += await countFiles(join(dir, entry.name));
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
    name: typeof pkg?.name === "string" && pkg.name ? pkg.name : basename(dir),
    path: dir,
    framework: "next" in deps ? "nextjs" : "unknown",
    payload: "payload" in deps,
    fileCount: await countFiles(dir),
  };
}
