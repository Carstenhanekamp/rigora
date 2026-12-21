import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { cloneError, cloneRepo, fetchedAt, fetchRemote, readBranchDiff, readGit, repoName, repoUrl, updateFolder } from "./git.ts";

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

describe("updateFolder and readBranchDiff", () => {
  const dir = mkdtempSync(join(tmpdir(), "rigora-update-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" }).toString().trim();
  const commit = (cwd: string, name: string, text = name) => (writeFileSync(join(cwd, name), text), git(cwd, "add", "."), git(cwd, "commit", "-qm", name));
  const [work, mine] = [join(dir, "work"), join(dir, "mine")];
  mkdirSync(work);
  git(work, "init", "-q", "-b", "main");
  commit(work, "a.txt");
  git(dir, "clone", "-q", work, mine);
  const head = () => git(mine, "rev-parse", "HEAD");

  it("adds the new commits, and changes nothing when something of the user is in the way", async () => {
    commit(work, "b.txt");
    const before = head();
    const stays = async (why: RegExp) => {
      await expect(updateFolder(mine, "main")).rejects.toThrow(why);
      expect(head()).toBe(before);
    };
    // A changed file that the update changes too: it stops, also with autostash on in the user's Git.
    commit(work, "a.txt", "new text");
    git(mine, "config", "merge.autostash", "true");
    writeFileSync(join(mine, "a.txt"), "my own text");
    for (const add of [false, true]) {
      if (add) git(mine, "add", "a.txt");
      await stays(/in the way: a\.txt/);
      expect(readFileSync(join(mine, "a.txt"), "utf8")).toBe("my own text");
    }
    git(mine, "checkout", "-q", "HEAD", "a.txt");

    writeFileSync(join(mine, "b.txt"), "my own file"); // not in Git, and the update has one with this name
    await stays(/in the way: b\.txt/);
    expect(readFileSync(join(mine, "b.txt"), "utf8")).toBe("my own file");
    // Git writes over an ignored file by default: often the only copy of the user's keys.
    writeFileSync(join(mine, ".git", "info", "exclude"), "b.txt\n");
    await stays(/in the way: b\.txt/);
    expect(readFileSync(join(mine, "b.txt"), "utf8")).toBe("my own file");
    rmSync(join(mine, "b.txt"));

    git(mine, "switch", "-qc", "other");
    await stays(/on branch other/);
    git(mine, "switch", "-q", "main");

    expect(await updateFolder(mine, "main")).toBe(2);
    expect(readFileSync(join(mine, "b.txt"), "utf8")).toBe("b.txt");

    // Changes in other files stay as they are, staged or not.
    for (const add of [false, true]) {
      writeFileSync(join(mine, "a.txt"), "a rule of my own");
      if (add) git(mine, "add", "a.txt");
      commit(work, `d${add}.txt`);
      expect(await updateFolder(mine, "main")).toBe(1);
      expect(readFileSync(join(mine, "a.txt"), "utf8")).toBe("a rule of my own");
    }
    git(mine, "checkout", "-q", "HEAD", "a.txt");
    expect(await updateFolder(mine, "main")).toBe(0);

    commit(mine, "own.txt");
    commit(work, "c.txt");
    const own = head();
    await expect(updateFolder(mine, "main")).rejects.toThrow(/1 commit of its own/);
    expect(head()).toBe(own);
  });

  it("shows only the work of the branch, also when main went on", async () => {
    git(work, "switch", "-qc", "fix", "HEAD~1");
    commit(work, "fix.txt", "one\ntwo\n");
    const d = await readBranchDiff(work, "main", "fix");
    expect(d.files).toEqual([{ path: "fix.txt", added: 2, removed: 0 }]);
    expect(d.text).toContain("+two");
    await expect(readBranchDiff(work, "main", "gone")).rejects.toThrow(/not on this computer/);
    await expect(readBranchDiff(work, "main", "--output=x")).rejects.toThrow(/not on this computer/);
  });
});

describe("readGit's default branch", () => {
  const dir = mkdtempSync(join(tmpdir(), "rigora-base-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" }).toString().trim();
  // GitHub's default was "old" when the folder was cloned, and is "development" now.
  const work = join(dir, "work");
  mkdirSync(work);
  git(work, "init", "-q", "-b", "old");
  git(work, "commit", "-q", "--allow-empty", "-m", "first");
  git(work, "branch", "development");
  git(dir, "clone", "-q", "--bare", work, "site.git");
  git(dir, "clone", "-q", join(dir, "site.git"), "folder");
  const folder = join(dir, "folder");
  git(join(dir, "site.git"), "symbolic-ref", "HEAD", "refs/heads/development");

  it("asks the remote, not the origin/HEAD of the clone, also for a branch that is only on the remote", async () => {
    expect(git(folder, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")).toBe("origin/old"); // stale
    const local = await readGit(folder);
    expect(local?.defaultBranch).toBe("development");
    expect(local?.branches[0]).toMatchObject({ name: "development", current: false });
  });

  it("takes the base a project names, when that branch exists", async () => {
    mkdirSync(join(folder, ".rigora"));
    writeFileSync(join(folder, ".rigora", "config.json"), '{"base":"old"}');
    expect((await readGit(folder))?.defaultBranch).toBe("old");
    writeFileSync(join(folder, ".rigora", "config.json"), '{"base":"gone"}');
    expect((await readGit(folder))?.defaultBranch).toBe("development");
  });
});
