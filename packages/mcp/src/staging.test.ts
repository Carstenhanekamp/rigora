import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readEnvironments } from "./hosting.ts";
import { applyStaging, deployToStaging, groupEnv, planStaging } from "./staging.ts";

it("groups env names: secrets are never plain", () => {
  expect(
    groupEnv(["PAYLOAD_SECRET", "DATABASE_URI", "NEXT_PUBLIC_SITE_URL", "SMTP_HOST", "SMTP_PASS", "STRIPE_KEY", "RESEND_API_KEY", "REDIS_URL", "SITE_NAME", "SMTP_HOST", "OPENAI_APIKEY", "APP_KEYS", "STRIPE_SK", "AZURE_CONNECTION_STRING", "SMTP_URL", "MAIL_PW", "WHATEVER", "SMTP_PORT"]),
  ).toEqual({
    plain: ["NEXT_PUBLIC_SITE_URL", "SITE_NAME", "SMTP_HOST", "SMTP_PORT"],
    secret: ["APP_KEYS", "MAIL_PW", "OPENAI_APIKEY", "PAYLOAD_SECRET", "RESEND_API_KEY", "SMTP_PASS", "SMTP_URL", "STRIPE_KEY", "STRIPE_SK", "WHATEVER"],
    database: ["AZURE_CONNECTION_STRING", "DATABASE_URI", "REDIS_URL"],
  });
});

it("plans and sets up staging through gh, with the rules it sends", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-stg-"));
  writeFileSync(join(root, ".env.example"), "DATABASE_URI=\nPAYLOAD_SECRET=\nSITE_NAME=x\n");
  const calls: string[][] = [];
  const run = async (args: string[]) => {
    calls.push(args);
    const path = args.find((a) => a.startsWith("repos/")) ?? "";
    if (path.endsWith("branches/main")) return JSON.stringify({ commit: { sha: "3f9c2a1aaaa" }, protected: false });
    if (path.includes("/pulls?")) return JSON.stringify([{ merged_at: null, head: { sha: "abandoned" } }, { merged_at: "2026-12-10T10:00:00Z", head: { sha: "prhead" } }, { merged_at: "2026-12-01T10:00:00Z", head: { sha: "older" } }]);
    if (path.endsWith("branches/staging")) throw Object.assign(new Error("fail"), { stderr: 'gh: Branch not found (HTTP 404)' });
    if (path.includes("commits/prhead/check-runs")) return JSON.stringify({ check_runs: [{ name: "build" }, { name: "guard" }, { name: "build" }, { name: "@/etc/passwd" }, { name: "true" }, { name: "x {owner}" }] });
    if (path.endsWith("git/refs")) return "{}";
    if (path.endsWith("/protection")) throw Object.assign(new Error("fail"), { stderr: '{"message":"Upgrade to GitHub Pro or make this repository public to enable this feature.","status":"403"}' });
    throw new Error(`unexpected ${args.join(" ")}`);
  };
  const plan = await planStaging(root, "main", "staging", run);
  expect(plan).toEqual({ defaultBranch: "main", sha: "3f9c2a1aaaa", exists: false, checks: ["build", "guard"], protected: false, env: { plain: ["SITE_NAME"], secret: ["PAYLOAD_SECRET"], database: ["DATABASE_URI"], example: ".env.example" } });

  await expect(applyStaging(root, plan, { branch: "main", target: "vercel", protect: false, review: false }, run)).rejects.toThrow("andere branchnaam");
  await expect(applyStaging(root, plan, { branch: "staging", target: "vercel", url: "staging.example.nl", protect: false, review: false }, run)).rejects.toThrow("https://");
  expect(calls.some((c) => c.includes("POST"))).toBe(false); // refused before anything changed
  const steps = await applyStaging(root, plan, { branch: "staging", target: "homeserver", url: "https://staging.example.nl", protect: true, review: true }, run);
  expect(steps.map((s) => `${s.id}:${s.state}:${s.detail}`)).toEqual([
    "branch:done:staging gemaakt vanaf main · 3f9c2a1",
    "target:done:opgeslagen in .rigora/config.json",
    "env:manual:bij de host zetten: 1 overnemen, 1 nieuwe geheimen, 1 voor een aparte database",
    "protect:error:Upgrade to GitHub Pro or make this repository public to enable this feature.",
  ]);
  expect(calls.find((c) => c.includes("POST"))).toEqual(["api", "-X", "POST", "repos/{owner}/{repo}/git/refs", "-f", "ref=refs/heads/staging", "-f", "sha=3f9c2a1aaaa"]);
  const put = calls.find((c) => c.includes("PUT"))!;
  expect(put.filter((a, i) => put[i - 1] === "-F")).toEqual([
    "required_status_checks[strict]=true",
    "required_status_checks[contexts][]=build",
    "required_status_checks[contexts][]=guard",
    "enforce_admins=true",
    "required_pull_request_reviews[required_approving_review_count]=1",
    "required_pull_request_reviews[dismiss_stale_reviews]=true",
    "restrictions=null",
    "allow_force_pushes=false",
    "allow_deletions=false",
  ]);
  expect(await readEnvironments(root)).toEqual([{ kind: "staging", target: "homeserver", branch: "staging", url: "https://staging.example.nl" }]);

  // Again: the branch exists now, so that step is skipped.
  const again = await applyStaging(root, plan, { branch: "staging", target: "homeserver", protect: false, review: false }, async (args) => {
    if (args.includes("POST")) throw Object.assign(new Error("fail"), { stderr: '{"message":"Reference already exists"}' });
    return "{}";
  });
  expect(again.map((s) => `${s.id}:${s.state}`)).toEqual(["branch:skipped", "target:done", "env:manual", "protect:skipped"]);
});

it("deploys a branch to staging through a GitHub merge", async () => {
  const calls: string[][] = [];
  const answer = (out: string | Error) => async (args: string[]) => {
    calls.push(args);
    if (out instanceof Error) throw out;
    return out;
  };
  expect(await deployToStaging("/x", "staging", "rigora/abc", answer('{"sha":"1"}'))).toBe("rigora/abc staat op staging; de host rolt nu uit");
  expect(calls[0]).toEqual(["api", "-X", "POST", "repos/{owner}/{repo}/merges", "-f", "base=staging", "-f", "head=rigora/abc", "-f", "commit_message=Uitrollen naar staging: rigora/abc"]);
  expect(await deployToStaging("/x", "staging", "main", answer(""))).toBe("staging bevat main al");
  await expect(deployToStaging("/x", "staging", "feat", answer(Object.assign(new Error("x"), { stderr: '{"message":"Merge conflict","status":"409"}' })))).rejects.toThrow("botst met staging");
  await expect(deployToStaging("/x", "staging", "--help", answer(""))).rejects.toThrow("Ongeldige");
  await expect(deployToStaging("/x", "staging", "staging", answer(""))).rejects.toThrow("andere branch");
  expect(calls).toHaveLength(3);
});
