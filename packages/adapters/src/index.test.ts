import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changedFiles, ciOf, createBranch, cutDiff, previewsOf, readCommitDiff, readCommitFiles, readGitHub, readGitOverview, remoteName, whoOf } from "./index.ts";

const prList = readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "github", "pr-list.json"), "utf8");

// A small repo: main with two commits, a feature branch with one of yours and one by Claude Code.
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "rigora-git-"));
  let t = Math.floor(Date.now() / 1000) - 3600; // one commit per minute in the last hour, so the order is fixed
  const git = (...args: string[]) => {
    const date = `${(t += 60)} +0000`;
    return execFileSync("git", args, { cwd: dir, stdio: "pipe", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).toString();
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "me@example.com");
  git("config", "user.name", "Me");
  git("config", "commit.gpgsign", "false");
  const commit = (file: string, message: string) => (writeFileSync(join(dir, file), message), git("add", "."), git("commit", "-q", "-m", message));
  commit("a.txt", "First");
  commit("b.txt", "Second");
  git("checkout", "-q", "-b", "feature/blog");
  commit("c.txt", "Blog page");
  commit("d.txt", "Blog filters\n\nCategories come from Payload.\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>");
  git("checkout", "-q", "main");
  return { dir, git };
}

describe("git", () => {
  it("reads branches, lanes and who made each commit", async () => {
    const { dir } = repo();
    const o = (await readGitOverview(dir))!;
    expect(o).toMatchObject({ defaultBranch: "main", github: { state: "off", reason: "No remote" } });
    expect(o.branches.map((b) => [b.name, b.ahead, b.behind, b.current])).toEqual([
      ["main", 0, 0, true],
      ["feature/blog", 2, 0, false],
    ]);
    expect(o.branches[1]).toMatchObject({ subject: "Blog filters", who: "claude" });
    expect(o.commits.map((c) => [c.subject, c.lane, c.who])).toEqual([
      ["Blog filters", "feature/blog", "claude"],
      ["Blog page", "feature/blog", "you"],
      ["Second", "main", "you"],
      ["First", "main", "you"],
    ]);
    expect(o.commits[0].body).toBe("Categories come from Payload.\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>");
    expect(await readCommitFiles(dir, o.commits[0].hash)).toEqual([{ path: "d.txt", added: 5, removed: 0 }]);
    await expect(readCommitFiles(dir, "HEAD; rm -rf /")).rejects.toThrow("Not a commit");
    const diff = await readCommitDiff(dir, o.commits[0].hash);
    expect(diff.cut).toBe(0);
    expect(diff.text).toMatch(/^ d\.txt \| 5 \+{5}\n 1 file changed, 5 insertions\(\+\)\n\ndiff --git a\/d\.txt b\/d\.txt\n/);
    expect(diff.text).toContain("\n+Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n");
    await expect(readCommitDiff(dir, "--output=/tmp/x")).rejects.toThrow("Not a commit");
    expect(o.before).toBe(0);
  });

  it("counts the commits of the period before the window", async () => {
    const { dir } = repo();
    const old = (days: number, file: string) => {
      const date = `${Math.floor(Date.now() / 1000) - days * 86_400} +0000`;
      writeFileSync(join(dir, file), file);
      execFileSync("git", ["add", "."], { cwd: dir });
      execFileSync("git", ["commit", "-q", "-m", file], { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
    };
    old(40, "y.txt"); // outside both periods
    old(20, "x.txt");
    expect((await readGitOverview(dir))!.before).toBe(1);
    expect((await readGitOverview(dir, undefined, 0))!.before).toBeUndefined();
  });

  it("adds branches only on origin, shows origin's copy when it is newer, and reads a longer period", async () => {
    const { dir, git } = repo();
    const commit = (file: string, message: string) => (writeFileSync(join(dir, file), message), git("add", "."), git("commit", "-q", "-m", message));
    // feature/blog is pushed with one more commit than the local copy has.
    git("checkout", "-q", "feature/blog");
    commit("e.txt", "Blog search");
    git("update-ref", "refs/remotes/origin/feature/blog", "HEAD");
    git("checkout", "-q", "main");
    git("branch", "-f", "feature/blog", "feature/blog~1");
    // A branch that only exists on GitHub.
    git("checkout", "-q", "-b", "tmp");
    commit("f.txt", "Remote work");
    git("update-ref", "refs/remotes/origin/gh-only", "HEAD");
    git("checkout", "-q", "main");
    git("branch", "-q", "-D", "tmp");
    // An old branch: 40 days ago, outside the 14-day window.
    git("checkout", "-q", "-b", "old");
    const old = `${Math.floor(Date.now() / 1000) - 40 * 86400} +0000`;
    writeFileSync(join(dir, "g.txt"), "old");
    git("add", ".");
    execFileSync("git", ["commit", "-q", "-m", "Old work"], { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: old, GIT_COMMITTER_DATE: old } });
    git("checkout", "-q", "main");

    const o = (await readGitOverview(dir))!;
    expect(o.branches.find((b) => b.name === "feature/blog")).toMatchObject({ remote: "newer", subject: "Blog search", ahead: 3, current: false });
    expect(o.branches.find((b) => b.name === "gh-only")).toMatchObject({ remote: "only", ahead: 1, current: false });
    expect(o.branches.find((b) => b.name === "main")!.remote).toBeUndefined();
    expect(o.commits.some((c) => c.subject === "Old work")).toBe(false);
    // The checked-out branch keeps its local head even when GitHub has a newer copy.
    git("checkout", "-q", "feature/blog");
    const mine = (await readGitOverview(dir))!.branches.find((b) => b.name === "feature/blog")!;
    expect(mine).toMatchObject({ current: true, subject: "Blog filters" });
    expect(mine.remote).toBeUndefined();
    git("checkout", "-q", "main");
    const all = (await readGitOverview(dir, undefined, 0))!;
    expect(all.commits.find((c) => c.subject === "Old work")).toMatchObject({ lane: "old" });
  }, 30_000); // many git processes; slow on Windows runners

  it("keeps the commits of a merged branch on its own lane", async () => {
    const { dir, git } = repo();
    git("merge", "-q", "--no-ff", "-m", "Merge feature/blog", "feature/blog");
    const o = (await readGitOverview(dir))!;
    expect(o.branches.find((b) => b.name === "feature/blog")).toMatchObject({ ahead: 0, behind: 1 });
    expect(o.commits.map((c) => [c.subject, c.lane])).toEqual([
      ["Merge feature/blog", "main"],
      ["Blog filters", "feature/blog"],
      ["Blog page", "feature/blog"],
      ["Second", "main"],
      ["First", "main"],
    ]);
  });

  it("gives a branch cut halfway from another only its own commits", async () => {
    const { dir, git } = repo();
    git("checkout", "-q", "feature/blog");
    git("checkout", "-q", "-b", "feature/tags", "HEAD~1"); // cut after "Blog page"
    writeFileSync(join(dir, "e.txt"), "tags");
    git("add", ".");
    git("commit", "-q", "-m", "Tags");
    const o = (await readGitOverview(dir))!;
    expect(o.commits.filter((c) => c.lane !== "main").map((c) => [c.subject, c.lane])).toEqual([
      ["Tags", "feature/tags"],
      ["Blog filters", "feature/blog"],
      ["Blog page", "feature/blog"],
    ]);
  });

  it("keeps unpushed commits on the default branch", async () => {
    const { dir, git } = repo();
    const remote = mkdtempSync(join(tmpdir(), "rigora-remote-"));
    execFileSync("git", ["init", "-q", "--bare", remote]);
    git("remote", "add", "origin", remote);
    git("push", "-q", "origin", "main");
    writeFileSync(join(dir, "f.txt"), "local");
    git("add", ".");
    git("commit", "-q", "-m", "Not pushed");
    const o = (await readGitOverview(dir))!;
    expect(o.branches[0]).toMatchObject({ name: "main", subject: "Not pushed", ahead: 1, behind: 0 });
    expect(o.commits.find((c) => c.subject === "Not pushed")?.lane).toBe("main");
  });

  it("keeps main's history when a leftover branch points into it", async () => {
    const { dir, git } = repo();
    git("branch", "old", "HEAD~1"); // fast-forwarded long ago, never deleted
    const o = (await readGitOverview(dir))!;
    expect(o.commits.filter((c) => c.lane === "main").map((c) => c.subject)).toEqual(["Second", "First"]);
  });

  it("shows the remote's commits when main is behind, or behind and ahead", async () => {
    const { dir, git } = repo();
    const remote = mkdtempSync(join(tmpdir(), "rigora-remote-"));
    execFileSync("git", ["init", "-q", "--bare", remote]);
    git("remote", "add", "origin", remote);
    writeFileSync(join(dir, "r.txt"), "remote");
    git("add", ".");
    git("commit", "-q", "-m", "Remote1");
    git("push", "-q", "origin", "main");
    git("reset", "-q", "--hard", "HEAD~1");
    let o = (await readGitOverview(dir))!;
    expect(o.branches[0]).toMatchObject({ name: "main", subject: "Remote1", ahead: 0, behind: 0 });

    writeFileSync(join(dir, "l.txt"), "local");
    git("add", ".");
    git("commit", "-q", "-m", "Local1");
    o = (await readGitOverview(dir))!;
    expect(o.branches[0]).toMatchObject({ subject: "Local1", ahead: 1, behind: 1 });
    expect(o.commits.filter((c) => c.lane === "main").map((c) => c.subject).sort()).toEqual(["First", "Local1", "Remote1", "Second"]);
  });

  it("returns nothing outside a Git repo", async () => {
    expect(await readGitOverview(mkdtempSync(join(tmpdir(), "rigora-nogit-")))).toBeUndefined();
  });

  it("joins pull requests and CI from GitHub", async () => {
    const { dir, git } = repo();
    git("remote", "add", "origin", "git@github.com:example/shop.git");
    const calls: string[] = [];
    const run = async (args: string[]) => {
      calls.push(args.slice(0, 2).join(" "));
      if (args[0] === "pr") return prList;
      if (args[0] === "run") return JSON.stringify([{ status: "completed", conclusion: "success" }]);
      return "true\n";
    };
    const o = (await readGitOverview(dir, run))!;
    expect(o).toMatchObject({ remote: "github.com/example/shop", protected: true, github: { state: "ok" } });
    expect(o.branches.find((b) => b.name === "main")!.ci).toBe("passed");
    expect(o.branches.find((b) => b.name === "feature/blog")).toMatchObject({ ci: "failed", pr: { number: 18, ready: false, draft: false } });
    expect(calls).toEqual(["api graphql", "pr list", "pr list", "run list", "api repos/{owner}/{repo}/branches/main"]);
    expect(o.branches.every((b) => !b.preview)).toBe(true); // "true" is no deployment list
  });

  it("links a branch to the preview of its head, a commit on its lane, or its ref", async () => {
    const { dir, git } = repo();
    git("remote", "add", "origin", "git@github.com:example/shop.git");
    const blog = git("rev-parse", "feature/blog~1").trim(); // the older commit on the lane
    const node = (environment: string, commitOid: string, state: string, environmentUrl: string, ref: string | null = null) => ({ environment, commitOid, ref: ref && { name: ref }, latestStatus: { state, environmentUrl } });
    const deployments = JSON.stringify({
      data: {
        repository: {
          deployments: {
            nodes: [
              node("Preview", blog, "FAILURE", "https://failed.vercel.app"),
              node("Preview", blog, "INACTIVE", "https://blog.vercel.app"),
              node("Production", git("rev-parse", "main").trim(), "SUCCESS", "https://shop.example"),
              node("pr-9", "0".repeat(40), "SUCCESS", "https://pr-9.example", "fix/old"),
            ],
          },
        },
      },
    });
    const run = async (args: string[]) => (args[1] === "graphql" ? deployments : args[0] === "api" ? "true\n" : "[]");
    const o = (await readGitOverview(dir, run))!;
    expect(Object.fromEntries(o.branches.map((b) => [b.name, b.preview]))).toEqual({ main: undefined, "feature/blog": "https://blog.vercel.app" });
    expect(previewsOf(deployments).map((p) => [p.url, p.ref])).toEqual([
      ["https://blog.vercel.app", undefined],
      ["https://pr-9.example", "fix/old"],
    ]);
  });

  it("says why GitHub is off when gh fails", async () => {
    const { dir, git } = repo();
    git("remote", "add", "origin", "https://github.com/example/shop");
    const o = (await readGitOverview(dir, async () => Promise.reject(new Error("To get started with GitHub CLI, please run:  gh auth login"))))!;
    expect(o.github).toEqual({ state: "off", reason: "Not signed in to gh" });
  });
});

describe("helpers", () => {
  it("keeps only https previews that are up and not production", () => {
    const one = (state: string, environmentUrl: string, environment = "Preview") => JSON.stringify({ data: { repository: { deployments: { nodes: [{ environment, commitOid: "abc", ref: null, latestStatus: { state, environmentUrl } }] } } } });
    expect(previewsOf(one("SUCCESS", "https://a.vercel.app"))).toEqual([{ sha: "abc", ref: undefined, url: "https://a.vercel.app" }]);
    for (const raw of [one("SUCCESS", "http://a.example"), one("SUCCESS", "javascript:alert(1)"), one("PENDING", "https://a.example"), one("SUCCESS", "https://a.example", "production"), "true", "{}"]) expect(previewsOf(raw)).toEqual([]);
  });

  it("cuts a long diff and long lines, and says how much was left out", () => {
    const raw = `\n${Array.from({ length: 10 }, (_, i) => `+line ${i}`).join("\n")}\n+${"x".repeat(600)}\n`;
    expect(cutDiff(raw, 4)).toEqual({ text: "+line 0\n+line 1\n+line 2\n+line 3", cut: 7 });
    const { text, cut } = cutDiff(raw);
    expect(cut).toBe(0);
    expect(text.split("\n").at(-1)).toBe(`+${"x".repeat(499)}…`);
  });

  it("reads CI from the latest run of each check", async () => {
    const prs = await readGitHub("", "main", [], async (args) => (args[0] === "pr" ? prList : "false"));
    expect([...prs.prs.values()].map((p) => [p.number, p.ci, p.ready, p.draft])).toEqual([
      [18, "failed", false, false],
      [17, "passed", true, false],
      [19, "running", false, true],
    ]);
    expect(ciOf([])).toBeUndefined();
    const run = (workflowName: string, conclusion: string, startedAt: string) => ({ name: "test", workflowName, status: "COMPLETED", conclusion, startedAt });
    expect(ciOf([run("CI", "FAILURE", "1"), run("E2E", "SUCCESS", "2")])).toBe("failed"); // the same job name in two workflows
    expect(ciOf([run("CI", "FAILURE", "1"), run("CI", "SUCCESS", "2")])).toBe("passed");
  });

  it("names remotes and commit authors", () => {
    expect(remoteName("git@github.com:owner/repo.git")).toBe("github.com/owner/repo");
    expect(remoteName("https://github.com/owner/repo")).toBe("github.com/owner/repo");
    expect(remoteName("https://user:token@gitlab.com/group/sub/repo.git")).toBe("gitlab.com/group/sub/repo");
    expect(remoteName(undefined)).toBeUndefined();
    expect(whoOf("a@b.c", "Fix\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)", "a@b.c")).toBe("claude");
    expect(whoOf("A@B.c", "Fix", "a@b.c")).toBe("you");
    expect(whoOf("x@y.z", "Fix", "a@b.c")).toBe("other");
  });
});

describe("createBranch", () => {
  it("makes the branch from the given start, checks it out and keeps local changes", async () => {
    const { dir, git } = repo();
    git("checkout", "-q", "feature/blog");
    writeFileSync(join(dir, "wip.txt"), "work in progress");
    await createBranch(dir, "fix/factuur", "main");
    expect(git("branch", "--show-current").trim()).toBe("fix/factuur");
    expect(git("rev-parse", "HEAD")).toBe(git("rev-parse", "main"));
    expect(readFileSync(join(dir, "wip.txt"), "utf8")).toBe("work in progress");
  });

  it("refuses bad names and existing branches", async () => {
    const { dir } = repo();
    await expect(createBranch(dir, "bad name", "main")).rejects.toThrow("Not a valid branch name");
    await expect(createBranch(dir, "-f", "main")).rejects.toThrow("Not a valid branch name");
    await expect(createBranch(dir, "x", "--orphan")).rejects.toThrow("Not a valid branch name");
    await expect(createBranch(dir, "feature/blog", "main")).rejects.toThrow(/already exists/);
  });
});

describe("changedFiles", () => {
  it("lists files changed on the branch, uncommitted and new, and nothing on a clean main", async () => {
    const { dir, git } = repo();
    expect(await changedFiles(dir, "main")).toEqual([]);
    git("checkout", "-q", "feature/blog");
    writeFileSync(join(dir, "a.txt"), "edited");
    writeFileSync(join(dir, "new.txt"), "new");
    expect(await changedFiles(dir, "main")).toEqual(["a.txt", "c.txt", "d.txt", "new.txt"]);
    expect(await changedFiles(dir, "--output=x")).toEqual(["a.txt", "new.txt"]); // a bad base adds nothing
  });
});
