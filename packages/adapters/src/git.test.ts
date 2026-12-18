import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { cloneError, cloneRepo, fetchedAt, fetchRemote, repoName, repoUrl } from "./git.ts";

describe("repoUrl and repoName", () => {
  it("accepts https, ssh and scp-style URLs, and turns host/owner/repo into https", () => {
    expect(repoUrl(" https://github.com/acme/site.git ")).toBe("https://github.com/acme/site.git");
    expect(repoUrl("ssh://git@gitlab.com/acme/site")).toBe("ssh://git@gitlab.com/acme/site");
    expect(repoUrl("git@github.com:acme/site.git")).toBe("git@github.com:acme/site.git");
    expect(repoUrl("github.com/acme/site")).toBe("https://github.com/acme/site");
  });

  it("refuses empty input, options, spaces and plain words", () => {
    expect(() => repoUrl("  ")).toThrow("Enter the URL");
    for (const bad of ["--upload-pack=touch x", "https://github.com/acme/my site", "site", "https://github.com", "ext::sh -c x"]) expect(() => repoUrl(bad), bad).toThrow("Not a valid repository URL");
  });

  it("names the folder after the last part of the URL", () => {
    expect(repoName("https://github.com/acme/site.git")).toBe("site");
    expect(repoName("git@github.com:acme/site.git/")).toBe("site");
    expect(repoName("git@host:site")).toBe("site");
    expect(() => repoName("https://github.com/acme/..")).toThrow();
  });

  it("drops a query or fragment, and never lets the name leave the chosen folder", () => {
    expect(repoUrl("https://github.com/acme/site?tab=readme#top")).toBe("https://github.com/acme/site");
    expect(repoName(repoUrl("https://github.com/acme/site.git#readme"))).toBe("site");
    expect(repoName(repoUrl("https://evil.example/o/..\\..\\pwn"))).toBe("pwn"); // backslashes split like slashes
    for (const bad of ["https://evil.example/o/a\\..", "https://evil.example/o/..", "https://evil.example/o/a|b", "https://evil.example/o/a."])
      expect(() => repoName(repoUrl(bad)), bad).toThrow("No folder name");
  });

  it("maps git's errors to one line", () => {
    expect(cloneError("git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.", "site")).toMatch(/^No access/);
    expect(cloneError("fatal: could not read Username for 'https://github.com': terminal prompts disabled", "site")).toMatch(/^No access/);
    expect(cloneError("Host key verification failed.\nfatal: Could not read from remote repository.", "site")).toMatch(/not yet known on this computer/);
    expect(cloneError("fatal: unable to access 'https://x.invalid/a/b/': Could not resolve host: x.invalid", "b")).toMatch(/not reachable/);
    expect(cloneError("fatal: destination path '/tmp/site' already exists and is not an empty directory.", "site")).toBe("The folder site already exists and is not empty. Choose another folder.");
    expect(cloneError("fatal: something else", "site")).toBe("something else");
  });
});

describe("cloneRepo", () => {
  const dir = mkdtempSync(join(tmpdir(), "rigora-clone-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });
  // A bare repository with one commit stands in for GitHub.
  const work = join(dir, "work");
  mkdirSync(work);
  git(work, "init", "-q", "-b", "main");
  writeFileSync(join(work, "package.json"), '{"name":"site"}');
  git(work, "add", ".");
  git(work, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "first");
  git(dir, "clone", "-q", "--bare", work, "site.git");
  const origin = pathToFileURL(join(dir, "site.git")).href;

  it("clones into a new folder named after the repository", async () => {
    const parent = join(dir, "a");
    mkdirSync(parent);
    const dest = await cloneRepo(origin, parent);
    expect(dest).toBe(join(parent, "site"));
    expect(readFileSync(join(dest, "package.json"), "utf8")).toContain('"site"');
  });

  it("says when the folder exists, and when the repository cannot be reached", async () => {
    const parent = join(dir, "b");
    mkdirSync(join(parent, "site"), { recursive: true });
    writeFileSync(join(parent, "site", "x"), "");
    await expect(cloneRepo(origin, parent)).rejects.toThrow("The folder site already exists");
    await expect(cloneRepo(pathToFileURL(join(dir, "missing.git")).href, parent)).rejects.toThrow(/^No access/);
  });

  it("knows when the last fetch reached the remote", async () => {
    const parent = join(dir, "c");
    mkdirSync(parent);
    const dest = await cloneRepo(origin, parent);
    expect(await fetchedAt(join(dir, "work"))).toBeUndefined(); // never fetched
    const before = Date.now() - 1000;
    await fetchRemote(dest);
    expect(await fetchedAt(dest)).toBeGreaterThan(before);
  });

  it("needs a full folder path", async () => {
    await expect(cloneRepo(origin, "relative")).rejects.toThrow("Not a full folder path");
  });
});
