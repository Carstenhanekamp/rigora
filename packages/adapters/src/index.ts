import type { GitOverview } from "@rigora/protocol";
import { readGit, remoteName } from "./git.ts";
import { GhMissing, readGitHub, type Run } from "./github.ts";

export { envNamesIn, exampleNames, HEALTH, kindOf, liveProbe, projectFacts, readDeployments, readiness, targetFromFiles, targetOfBot, type Cname, type FoundDeploys, type Probe, type ProjectFacts } from "./hosting.ts";
export { candidatePorts, devScript, frameBlocked, pagePath, projectProbe, stopMessage, urlInOutput } from "./devserver.ts";
export { CHECK_SCRIPTS, failReason, installOf, killTree, packageManager, placeOf, runPackage, runScript, scriptsOf, TEST_SCRIPTS, type RunScript, type ScriptResult } from "./scripts.ts";
export { assetFor, installScanner, parseGitleaks, parseOsv, parseSemgrep, runScanner, scannerPath, SCANNERS, toolsDir, type Asset, type Exec, type Scanner } from "./scanners.ts";
export { baseRef, changedFiles, cloneError, cloneRepo, createBranch, cutDiff, fetchedAt, fetchRemote, GIT_PERIODS, prismaPath, readBranchDiff, readCommitDiff, readCommitFiles, readFolder, readGit, remoteName, repoName, repoUrl, schemaFilesAt, supabasePath, updateFolder, whoOf } from "./git.ts";
export { apexOf, checkDomain, checkDomains, domainOf, liveNet, NO_RECORD, providerOf, targetOf, type Net } from "./domains.ts";
export { API_KEYS, testKey, type KeyService } from "./keys.ts";
export { crawlSite, liveWeb, MAX_PAGES, speedOf, type Web } from "./crawl.ts";
export { AI_MODELS, AI_PROVIDERS, askAi, judgeAnswer, parseAnswer, type AiFetch } from "./aitest.ts";
export { BING_DAYS, BING_KEY, bingStats } from "./bing.ts";
export { cleanValue, findScripts, keyName, liveRybbit, readKeychain, readRybbit, VISITOR_PERIODS, type RybbitGet } from "./visitors.ts";
export { ciExcerpt, ciOf, findBin, GhMissing, ghRun, previewsOf, readCiLog, readGitHub, type Preview, type Run } from "./github.ts";

// gh answers are slow (several calls); keep each for ttl ms. Local Git is read fresh every time.
export function cachedRun(run: Run, ttl = 60_000): Run & { clear: () => void } {
  const cache = new Map<string, { at: number; out: Promise<string> }>();
  const cached = (args: string[], cwd: string) => {
    const key = JSON.stringify([cwd, args]);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.out;
    const entry = { at: Date.now(), out: run(args, cwd) };
    entry.out.catch(() => cache.get(key) === entry && cache.delete(key)); // never keep a failure
    cache.set(key, entry);
    return entry.out;
  };
  return Object.assign(cached, { clear: () => cache.clear() });
}

// Local Git plus GitHub when the remote is on GitHub and gh is installed and signed in.
export async function readGitOverview(root: string, run?: Run, days?: number): Promise<GitOverview | undefined> {
  const local = await readGit(root, days);
  if (!local) return undefined;
  const remote = remoteName(local.remoteUrl);
  let github: GitOverview["github"] = { state: "ok" };
  let isProtected: boolean | undefined;
  if (!remote?.startsWith("github.com/")) github = { state: "off", reason: remote ? "No GitHub remote" : "No remote" };
  else {
    try {
      const withRuns = local.branches.filter((b) => b.name === local.defaultBranch || b.name === "staging").map((b) => b.name);
      const gh = await readGitHub(root, local.defaultBranch, withRuns, run);
      for (const b of local.branches) {
        b.pr = gh.prs.get(b.name);
        if (!b.pr && b.name !== local.defaultBranch && gh.merged.has(b.head)) b.merged = gh.merged.get(b.head);
        b.ci = b.pr?.ci ?? gh.ci.get(b.name);
        const own = new Set([b.head, ...local.commits.filter((c) => c.lane === b.name).map((c) => c.hash)]);
        b.preview = gh.previews.find((p) => p.ref === b.name || own.has(p.sha))?.url;
      }
      isProtected = gh.protected;
    } catch (error) {
      github = { state: "off", reason: error instanceof GhMissing ? "GitHub CLI (gh) not found" : /auth|login/i.test(String((error as Error).message)) ? "Not signed in to gh" : "GitHub not reachable" };
    }
  }
  return { remote, defaultBranch: local.defaultBranch, protected: isProtected, branches: local.branches, commits: local.commits, before: local.before, github };
}
export { fromMarkdown, toMarkdown, type Lexical, type LexNode } from "./lexical.ts";
export { devUrl, missingCollections, payloadApi, PayloadError, publicHost, secretOf, type Http, type PayloadDoc, type PayloadSecret, type PayloadVersion } from "./payload.ts";
