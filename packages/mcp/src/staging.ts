import { exampleNames, ghRun, type Run } from "@rigora/adapters";
import type { HostTarget } from "@rigora/protocol";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { addEnvironment } from "./hosting.ts";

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

const DATABASE = /(DATABASE|^DB_|_DB$|POSTGRES|MYSQL|MONGO|REDIS|SUPABASE_URL|_URI$)/;
const SECRET = /(SECRET|PASSWORD|PASSWD|(^|_)PASS($|_)|TOKEN|PRIVATE|(^|_)KEY$|API_KEY|_KEY_|DSN|WEBHOOK|SALT|CREDENTIAL|AUTH)/;
export function groupEnv(names: string[]): Omit<StagingPlan["env"], "example"> {
  const env = { plain: [] as string[], secret: [] as string[], database: [] as string[] };
  for (const n of [...new Set(names)].sort()) (n.startsWith("NEXT_PUBLIC_") ? env.plain : DATABASE.test(n) ? env.database : SECRET.test(n) ? env.secret : env.plain).push(n);
  return env;
}

const enc = encodeURIComponent;
// gh -F reads "@file" from disk and turns true/false/null/numbers into JSON values: such check names are left out.
const safeField = (name: string) => !!name && !name.startsWith("@") && !/^(true|false|null|-?\d+(\.\d+)?)$/.test(name);
const json = async (run: Run, args: string[], root: string) => JSON.parse(await run(args, root));

export async function planStaging(root: string, defaultBranch: string, branch = "staging", run: Run = ghRun): Promise<StagingPlan> {
  const example = [".env.example", ".env.sample", ".env.template", ".env.local.example"].find((f) => existsSync(join(root, f)));
  const names = example ? exampleNames(await readFile(join(root, example), "utf8")) : [];
  const [head, exists, checks, isProtected] = await Promise.all([
    json(run, ["api", `repos/{owner}/{repo}/branches/${enc(defaultBranch)}`], root),
    run(["api", `repos/{owner}/{repo}/branches/${enc(branch)}`, "--silent"], root).then(() => true, () => false),
    json(run, ["api", `repos/{owner}/{repo}/commits/${enc(defaultBranch)}/check-runs?per_page=100`], root).then((r: { check_runs?: { name: string }[] }) => [...new Set((r.check_runs ?? []).map((c) => c.name).filter(safeField))].sort(), () => [] as string[]),
    run(["api", `repos/{owner}/{repo}/branches/${enc(defaultBranch)}/protection`, "--silent"], root).then(() => true, () => false),
  ]);
  return { defaultBranch, sha: head?.commit?.sha, exists, checks, protected: isProtected, env: { ...groupEnv(names), ...(example ? { example } : {}) } };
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
  if (!/^[\w./-]+$/.test(choice.branch) || choice.branch === plan.defaultBranch) throw new Error("Kies een andere branchnaam dan de hoofdbranch");
  const steps: StagingStep[] = [];
  // 1. Branch on GitHub, from the default branch's commit; the working tree stays as it is.
  if (!plan.sha) steps.push({ id: "branch", label: "Branch", state: "error", detail: `geen commit gevonden op ${plan.defaultBranch}` });
  else
    steps.push(
      await run(["api", "-X", "POST", "repos/{owner}/{repo}/git/refs", "-f", `ref=refs/heads/${choice.branch}`, "-f", `sha=${plan.sha}`], root).then(
        (): StagingStep => ({ id: "branch", label: "Branch", state: "done", detail: `${choice.branch} gemaakt vanaf ${plan.defaultBranch} · ${plan.sha!.slice(0, 7)}` }),
        (e): StagingStep => (/already exists/i.test(reason(e)) ? { id: "branch", label: "Branch", state: "skipped", detail: `${choice.branch} bestaat al` } : { id: "branch", label: "Branch", state: "error", detail: reason(e) }),
      ),
    );
  // 2. Host target in the config.
  steps.push(
    await addEnvironment(root, { kind: "staging", target: choice.target, branch: choice.branch, ...(choice.url ? { url: choice.url } : {}) }).then(
      (): StagingStep => ({ id: "target", label: "Hostingdoel", state: "done", detail: "opgeslagen in .rigora/config.json" }),
      (e): StagingStep => ({ id: "target", label: "Hostingdoel", state: "error", detail: (e as Error).message }),
    ),
  );
  // 3. Env variables: by hand on the host, secrets new.
  const { plain, secret, database } = plan.env;
  steps.push(
    plain.length + secret.length + database.length
      ? { id: "env", label: "Omgeving", state: "manual", detail: `bij de host zetten: ${plain.length} overnemen, ${secret.length} nieuwe geheimen, ${database.length} voor een aparte database` }
      : { id: "env", label: "Omgeving", state: "manual", detail: plan.env.example ? `${plan.env.example} is leeg` : "geen .env.example; zet de variabelen zelf bij de host" },
  );
  // 4. Protect the default branch: pull requests only, green checks, no force push.
  if (!choice.protect) steps.push({ id: "protect", label: "Bescherming", state: "skipped", detail: "niet gekozen" });
  else {
    // gh -F: typed fields (true, false, null, numbers), nested with [key], arrays with [].
    const fields = [
      ...(plan.checks.length ? ["required_status_checks[strict]=true", ...plan.checks.map((c) => `required_status_checks[contexts][]=${c}`)] : ["required_status_checks=null"]),
      "enforce_admins=false",
      `required_pull_request_reviews[required_approving_review_count]=${choice.review ? 1 : 0}`,
      "required_pull_request_reviews[dismiss_stale_reviews]=true",
      "restrictions=null",
      "allow_force_pushes=false",
      "allow_deletions=false",
    ].flatMap((f) => ["-F", f]);
    steps.push(
      await run(["api", "-X", "PUT", `repos/{owner}/{repo}/branches/${enc(plan.defaultBranch)}/protection`, ...fields, "--silent"], root).then(
        (): StagingStep => ({ id: "protect", label: "Bescherming", state: "done", detail: `${plan.defaultBranch} alleen via een PR${plan.checks.length ? ` met ${plan.checks.length} groene checks` : ""}${choice.review ? " en een review" : ""}` }),
        (e): StagingStep => ({ id: "protect", label: "Bescherming", state: "error", detail: reason(e) }),
      ),
    );
  }
  return steps;
}
