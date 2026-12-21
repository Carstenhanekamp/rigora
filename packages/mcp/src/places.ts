import { ghRun, readDeployments, readFolder, type Run } from "@rigora/adapters";
import type { ClaudeTask, GitOverview, GitPlaces } from "@rigora/protocol";
import { git } from "./verifyTask.ts";

// Where the newest work is (plan 0068). Live comes only from GitHub's deployments; without them Rigora does not guess.
export async function readPlaces(root: string, o: GitOverview, gh: Run = ghRun): Promise<GitPlaces | undefined> {
  const base = o.defaultBranch;
  const folder = await readFolder(root, base);
  if (!folder) return undefined;
  const [head, date, ...subject] = await git(root, ["log", "-1", "--format=%H%n%ct%n%s", `refs/remotes/origin/${base}`]).then((r) => r.stdout.trim().split("\n"), () => []);
  const title = subject.join(" ");
  const pull = Number(/^Merge pull request #(\d+)|\(#(\d+)\)$/.exec(title)?.slice(1).find(Boolean)) || undefined;
  const live = o.github.state === "ok" ? await readDeployments(root, gh).then((d) => d.latest.get("production"), () => undefined) : undefined;
  return {
    base,
    folder,
    ...(head ? { main: { head, subject: title, date: Number(date) * 1000, ...(pull ? { pull } : {}) } } : {}),
    ...(live ? { production: { sha: live.sha, state: live.state, at: live.at, ...(live.url ? { url: live.url } : {}), current: !!head && head.startsWith(live.sha) && live.state === "success" } } : {}),
  };
}

// Which merged tasks are in the version that is live now. Not in the answer: Rigora cannot tell.
export async function readLive(root: string, tasks: ClaudeTask[], gh: Run = ghRun): Promise<Record<string, boolean>> {
  const live = await readDeployments(root, gh).then((d) => d.latest.get("production"), () => undefined);
  if (live?.state !== "success") return {};
  const known = await git(root, ["rev-parse", "--verify", "--quiet", `${live.sha}^{commit}`]).then((r) => r.stdout.trim(), () => "");
  if (!known) return {};
  const result: Record<string, boolean> = {};
  // Exit code 1 says no; any other failure (an unknown commit) says nothing.
  for (const t of tasks) if (t.merged) await git(root, ["merge-base", "--is-ancestor", t.merged, known]).then(() => (result[t.id] = true), (e: { code?: number }) => e.code === 1 && (result[t.id] = false));
  return result;
}
