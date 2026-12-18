import { exampleNames, ghRun, type Run } from "@rigora/adapters";
import type { HostTarget } from "@rigora/protocol";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { addEnvironment, isUrl, TARGETS } from "./hosting.ts";

// Staging wizard (plan 0015): what it would do, and doing it after the user's click.

export interface StagingPlan {
  defaultBranch: string;
  sha?: string;
  exists: boolean; // the staging branch is already on GitHub
  checks: string[]; // check names on the default branch's latest commit
  protected: boolean;
  env: { plain: string[]; secret: string[]; database: string[]; example?: string };
}
export interface StagingStep {
  id: "branch" | "target" | "env" | "protect";
  label: string;
  state: "done" | "skipped" | "manual" | "error";
  detail: string;
}

const DATABASE = /(DATABASE|^DB_|_DB$|POSTGRES|MYSQL|MONGO|REDIS|SUPABASE_URL|_URI$|CONNECTION_STRING)/i;
const SECRET = /(SECRET|PASS|PWD|_PW$|TOKEN|PRIVATE|KEY|DSN|WEBHOOK|SALT|CREDENTIAL|AUTH|CERT|PEM|_SK$|SERVICE_ACCOUNT|SIGNING)/i;
// Only names that are clearly not secret are copied; anything unknown gets a new value (4.2: secrets are never copied by default).
const PLAIN = /(^|_)(HOST|HOSTNAME|PORT|NAME|REGION|BUCKET|DOMAIN|SITE_URL|BASE_URL|APP_URL|SERVER_URL|PUBLIC_URL|ENV|MODE|LEVEL|LOCALE|LANG|TIMEZONE|TZ|FROM|EMAIL|ID|ENABLED|DISABLED|FLAG|VERSION|PATH|DIR)$/i;
export function groupEnv(names: string[]): Omit<StagingPlan["env"], "example"> {
  const env = { plain: [] as string[], secret: [] as string[], database: [] as string[] };
  for (const n of [...new Set(names)].sort()) (DATABASE.test(n) ? env.database : SECRET.test(n) ? env.secret : n.startsWith("NEXT_PUBLIC_") || PLAIN.test(n) ? env.plain : env.secret).push(n);
  return env;
}

const enc = encodeURIComponent;
// gh -F reads "@file" from disk and turns true/false/null/numbers into JSON values: such check names are left out.
// It also fills in {owner}, {repo} and {branch}, so names with braces are left out too.
const safeField = (name: string) => !!name && !name.startsWith("@") && !/[{}]/.test(name) && !/^(true|false|null|-?\d+(\.\d+)?)$/.test(name);
const json = async (run: Run, args: string[], root: string) => JSON.parse(await run(args, root));

export async function planStaging(root: string, defaultBranch: string, branch = "staging", run: Run = ghRun): Promise<StagingPlan> {
  const example = [".env.example", ".env.sample", ".env.template", ".env.local.example"].find((f) => existsSync(join(root, f)));
  const names = example ? exampleNames(await readFile(join(root, example), "utf8")) : [];
  // Required checks come from the last pull request: jobs that only run on a push to main (deploy, release) would never pass on a PR.
  // The last merged one: a newer Dependabot or abandoned PR may have run fewer checks.
  const prHead = json(run, ["api", `repos/{owner}/{repo}/pulls?state=closed&base=${enc(defaultBranch)}&sort=updated&direction=desc&per_page=30`], root).then(
    (p: { merged_at?: string | null; head?: { sha?: string } }[]) => p.filter((x) => x.merged_at).sort((a, b) => Date.parse(b.merged_at!) - Date.parse(a.merged_at!))[0]?.head?.sha,
    () => undefined,
  );
  const [head, exists, checks] = await Promise.all([
    json(run, ["api", `repos/{owner}/{repo}/branches/${enc(defaultBranch)}`], root),
    run(["api", `repos/{owner}/{repo}/branches/${enc(branch)}`, "--silent"], root).then(() => true, () => false),
    prHead.then((sha) =>
      sha
        ? json(run, ["api", `repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100`], root).then((r: { check_runs?: { name: string }[] }) => [...new Set((r.check_runs ?? []).map((c) => c.name).filter(safeField))].sort(), () => [] as string[])
        : ([] as string[]),
    ),
  ]);
  // "protected" on the branch is visible without admin rights; the protection endpoint is not.
  return { defaultBranch, sha: head?.commit?.sha, exists, checks, protected: head?.protected === true, env: { ...groupEnv(names), ...(example ? { example } : {}) } };
}

// gh prints GitHub's message on failure; keep the first line, short.
const reason = (e: unknown) => {
  const text = String((e as { stderr?: string }).stderr || (e as Error).message || e);
  const m = /"message":\s*"([^"]+)"/.exec(text) ?? /gh: (.+)/.exec(text);
  return (m?.[1] ?? text.split("\n")[0]).slice(0, 200);
};

export interface StagingChoice {
  branch: string;
  target: HostTarget;
  url?: string;
  protect: boolean;
  review: boolean;
}

export async function applyStaging(root: string, plan: StagingPlan, choice: StagingChoice, run: Run = ghRun): Promise<StagingStep[]> {
  if (!/^[\w./-]+$/.test(choice.branch) || choice.branch === plan.defaultBranch) throw new Error("Choose a branch name other than the main branch");
  if (!TARGETS.includes(choice.target)) throw new Error("Choose a hosting target");
  if (choice.url && !isUrl(choice.url)) throw new Error("The address must start with https:// or http://"); // before anything changes on GitHub
  const steps: StagingStep[] = [];
  // 1. Branch on GitHub, from the default branch's commit; the working tree stays as it is.
  if (!plan.sha) steps.push({ id: "branch", label: "Branch", state: "error", detail: `no commit found on ${plan.defaultBranch}` });
  else
    steps.push(
      await run(["api", "-X", "POST", "repos/{owner}/{repo}/git/refs", "-f", `ref=refs/heads/${choice.branch}`, "-f", `sha=${plan.sha}`], root).then(
        (): StagingStep => ({ id: "branch", label: "Branch", state: "done", detail: `${choice.branch} made from ${plan.defaultBranch} · ${plan.sha!.slice(0, 7)}` }),
        (e): StagingStep => (/already exists/i.test(reason(e)) ? { id: "branch", label: "Branch", state: "skipped", detail: `${choice.branch} already exists` } : { id: "branch", label: "Branch", state: "error", detail: reason(e) }),
      ),
    );
  // 2. Host target in the config.
  steps.push(
    await addEnvironment(root, { kind: "staging", target: choice.target, branch: choice.branch, ...(choice.url ? { url: choice.url } : {}) }).then(
      (): StagingStep => ({ id: "target", label: "Hosting target", state: "done", detail: "saved in .rigora/config.json" }),
      (e): StagingStep => ({ id: "target", label: "Hosting target", state: "error", detail: (e as Error).message }),
    ),
  );
  // 3. Env variables: by hand on the host, secrets new.
  const { plain, secret, database } = plan.env;
  steps.push(
    plain.length + secret.length + database.length
      ? { id: "env", label: "Environment", state: "manual", detail: `set at the host: ${plain.length} to copy, ${secret.length} new secrets, ${database.length} for a separate database` }
      : { id: "env", label: "Environment", state: "manual", detail: plan.env.example ? `${plan.env.example} is empty` : "no .env.example; set the variables at the host yourself" },
  );
  // 4. Protect the default branch: pull requests only, green checks, no force push.
  if (!choice.protect) steps.push({ id: "protect", label: "Protection", state: "skipped", detail: "not chosen" });
  else {
    // gh -F: typed fields (true, false, null, numbers), nested with [key], arrays with [].
    const fields = [
      ...(plan.checks.length ? ["required_status_checks[strict]=true", ...plan.checks.map((c) => `required_status_checks[contexts][]=${c}`)] : ["required_status_checks=null"]),
      "enforce_admins=true", // also for admins: a solo owner and an AI with their token are admins
      `required_pull_request_reviews[required_approving_review_count]=${choice.review ? 1 : 0}`,
      "required_pull_request_reviews[dismiss_stale_reviews]=true",
      "restrictions=null",
      "allow_force_pushes=false",
      "allow_deletions=false",
    ].flatMap((f) => ["-F", f]);
    steps.push(
      await run(["api", "-X", "PUT", `repos/{owner}/{repo}/branches/${enc(plan.defaultBranch)}/protection`, ...fields, "--silent"], root).then(
        (): StagingStep => ({ id: "protect", label: "Protection", state: "done", detail: `${plan.defaultBranch} only through a PR${plan.checks.length ? ` with ${plan.checks.length} green checks` : ""}${choice.review ? " and a review" : ""}` }),
        (e): StagingStep => ({ id: "protect", label: "Protection", state: "error", detail: /not found|404|must have admin/i.test(reason(e)) ? "You have no admin rights on this repository" : reason(e) }),
      ),
    );
  }
  return steps;
}

// Uitrollen naar staging: merge a branch into the staging branch on GitHub; the host deploys that push. Runs only on the user's click.
export async function deployToStaging(root: string, staging: string, head: string, run: Run = ghRun): Promise<string> {
  if (![staging, head].every((b) => /^\w[\w./-]*$/.test(b))) throw new Error("Invalid branch name");
  if (staging === head) throw new Error("Choose a branch other than staging");
  try {
    const out = await run(["api", "-X", "POST", "repos/{owner}/{repo}/merges", "-f", `base=${staging}`, "-f", `head=${head}`, "-f", `commit_message=Deploy to staging: ${head}`], root);
    // 201 returns the merge commit, 204 (already contained) returns nothing.
    return out.trim() ? `${head} is on ${staging}; the host is deploying now` : `${staging} already contains ${head}`;
  } catch (e) {
    const why = reason(e);
    if (/conflict|409/i.test(why)) throw new Error(`${head} conflicts with ${staging}. Let Claude solve this in a pull request.`);
    if (/not found|404/i.test(why)) throw new Error(`Branch ${head} or ${staging} is not on GitHub`);
    throw new Error(why);
  }
}
