import type { ComponentInfo, DomainCheck, FindIssue, GitOverview, Issue, Finding, GitBranch, MemoryItem } from "@rigora/protocol";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { findabilityKey } from "./issueKeys.ts";
import { isUnfilled } from "./memory.ts";
import { writeJson } from "./write.ts";

// What hurts most comes first (plan 0068): a leak or an open door, a site that is down, a build that fails, mail, search engines, upkeep.
export function urgencyOf(i: Issue): number {
  if (i.key.startsWith("scanner:gitleaks:")) return 0;
  if (i.area === "security" || /^payload:(secret|open-write|open-create):/.test(i.key)) return 1;
  if (/^domain:(dns|ssl|registration):/.test(i.key)) return 2;
  if (i.source === "git") return 3;
  if (i.source === "domain") return 4;
  return i.source === "findability" ? 5 : 6;
}

// Every finding as one kind of object (project document 2.5). Errors first, then the most urgent, then newest first.
export function buildIssues(
  components: ComponentInfo[] | undefined,
  git: GitOverview | null | undefined,
  domains: DomainCheck[] = [],
  findings: Finding[] = [],
  findability: FindReport[] = [],
  memory?: { items: MemoryItem[]; texts: Map<string, string> },
  payload: Issue[] = [], // Payload's rules (plan 0063), from ProjectIndex.payloadIssues
): Issue[] {
  const issues: Issue[] = [...findings.map(findingIssue), ...domains.flatMap(domainIssues), ...findability.flatMap((r) => findabilityIssues(r)), ...payload];
  // A decision written down without its reason (decision 0053): the team cannot tell later why.
  for (const d of memory?.items ?? [])
    if (d.kind === "decision" && isUnfilled(memory!.texts.get(d.id)))
      issues.push({ key: `memory:unfilled:${d.id}`, source: "memory", severity: "warning", title: `Decision without a reason: ${d.title.replace(/^\d+[a-z]?:?\s+/, "")}`, place: { file: d.id }, area: "memory", at: d.date });
  for (const b of git?.branches ?? [])
    if (b.ci === "failed") issues.push(ciIssue(b));
  const byKey = new Map((components ?? []).map((c) => [`${c.file}#${c.name}`, c]));
  for (const c of components ?? []) {
    if (!c.duplicate) continue;
    const original = c.similar.map((s) => byKey.get(s.key)!).find((o) => o.usedIn.length > c.usedIn.length);
    issues.push({
      key: `index:near-duplicate:${c.file}#${c.name}`,
      source: "index",
      severity: "warning",
      title: original ? `${c.name} looks like ${original.name}` : `${c.name} looks like another component`,
      place: { file: c.file },
      area: "components",
    });
  }
  const rank = { error: 0, warning: 1 };
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity] || urgencyOf(a) - urgencyOf(b) || (b.at ?? 0) - (a.at ?? 0));
}

// The commit is in the key: ignoring one failed build does not hide the next one.
export const ciIssue = (b: GitBranch): Issue => ({
  key: `git:ci-failed:${b.name}:${b.head.slice(0, 7)}`,
  source: "git",
  severity: "error",
  title: `CI failed on ${b.name}`,
  place: { branch: b.name, url: b.pr?.url },
  area: "git",
  at: b.date,
});

const days = (at: number | undefined, now: number) => Math.floor(((at ?? now) - now) / 86_400_000);
export function domainIssues(d: DomainCheck): Issue[] {
  const out: Issue[] = [];
  // The severity is in the key: when a warning becomes an error, an ignored warning does not hide it.
  const add = (check: string, severity: Issue["severity"], title: string) =>
    out.push({ key: `domain:${check}:${severity}:${d.name}`, source: "domain", severity, title, place: { url: `https://${d.name}` }, area: "domains", at: d.checkedAt });
  if (d.dns.state === "error") add("dns", "error", `${d.name}: ${d.dns.error ?? "no DNS record"}`);
  if (d.ssl.state === "error") add("ssl", "error", `SSL of ${d.name}: ${d.ssl.error ?? "invalid"}`);
  if (d.ssl.state === "warning") add("ssl", "warning", `SSL certificate of ${d.name} expires in ${days(d.ssl.expires, d.checkedAt)} days`);
  if (d.registration.state === "error") add("registration", "error", `Registration of ${d.name}: ${d.registration.error ?? "expired"}`);
  if (d.registration.state === "warning") add("registration", "warning", `Registration of ${d.name} expires in ${days(d.registration.expires, d.checkedAt)} days`);
  const missing = [d.mail.spf === false && "SPF", d.mail.dmarc === false && "DMARC"].filter(Boolean);
  if (d.mail.state === "error") {
    add("mail", "error", missing.length ? `${missing.join(" and ")} missing on ${d.name}` : `Mail records of ${d.name}: ${d.mail.error}`);
    const records = d.fixes.filter((f) => /^(SPF|DMARC)/.test(f.title)).map((f) => f.record);
    if (records.length) out.at(-1)!.records = records;
  }
  if (d.mail.dkim === false) add("dkim", "warning", `DKIM not found on ${d.name}`);
  return out;
}

// named: more than one site is set (plan 0025), so titles carry the host. primary: the first site in the list;
// its keys stay as they were with one site.
type FindReport = { issues: FindIssue[]; site: string; checkedAt: number; named?: boolean; primary?: boolean };

// One issue per failing findability rule, with all pages it hits (plan 0020). With several sites (plan 0025)
// the host leads the title, and the other sites' keys hold it, so one rule on two sites stays two issues
// and an issue ignored on the first site stays ignored when a second is added.
export const findabilityIssues = (r: FindReport): Issue[] =>
  r.issues.filter((i) => !i.screenOnly).map((i) => ({
    key: findabilityKey(r, i),
    source: "findability",
    severity: i.severity,
    title: (r.named ? `${new URL(r.site).host}: ` : "") + (i.paths.length > 1 ? `${i.title} (${i.paths.length} pages)` : i.title),
    place: { ...(i.file ? { file: i.file } : {}), url: r.site + (i.paths.length === 1 ? i.paths[0] : "") },
    area: "findability",
    at: r.checkedAt,
  }));

// Four severities become two (memory 0014). The key matches the one the Beveiliging screen ignores with.
export const findingIssue = (f: Finding): Issue => ({
  key: `scanner:${f.key}`,
  source: "scanner",
  severity: f.severity === "critical" || f.severity === "high" ? "error" : "warning",
  title: [f.title, f.package, f.commit && `commit ${f.commit}`].filter(Boolean).join(" · "),
  place: { file: f.file, line: f.line },
  area: "security",
  ...(f.detail && f.detail !== f.title ? { detail: f.detail } : {}),
  ...(f.source === "osv" && f.package ? { package: packageOf(f) } : {}),
});

const packageOf = (f: Finding): Issue["package"] => {
  const at = f.package!.lastIndexOf("@");
  const fix = f.fix?.match(/ (?:naar|to) (\S+) (?:of nieuwer|or newer)/)?.[1]; // written by parseOsv; a saved scan has only the sentence (Dutch in scans from before plan 0064)
  return { name: f.package!.slice(0, at), version: f.package!.slice(at + 1), ...(fix ? { fix } : {}) };
};

// One row per leaked key (plan 0068): Gitleaks reports every commit that holds it, but there is one key to replace.
// shortcut: Gitleaks hides the value, so two keys of one kind in one file are one row; the row says in how many commits.
export function groupKeys(issues: Issue[]): Issue[] {
  const rows = new Map<string, Issue>();
  for (const i of issues) {
    const m = /^scanner:gitleaks:([^:]+):(.+):[^:]+:[^:]*$/.exec(i.key);
    const key = m ? `scanner:gitleaks:key:${m[1]}:${m[2]}${i.ignored ? ":ignored" : ""}` : i.key;
    const row = rows.get(key);
    const leaks = [...(row?.leaks ?? []), i];
    const title = i.title.replace(/ · commit \S+$/, "");
    rows.set(key, m ? { ...(row ?? i), key, title: leaks.length > 1 ? `${title} · ${leaks.length} commits` : title, leaks } : i);
  }
  return [...rows.values()];
}

// One row per package version and lockfile (plan 0050): 29 leaks in undici are one thing to update. Ignored leaks are a row of
// their own. The row stands where its worst leak stood; `fix` is the least it needs: below it at least one leak is open. A fix that came in several lines (15.5.7 and 16.0.7) can ask for more.
export function groupPackages(issues: Issue[]): Issue[] {
  const rows = new Map<string, Issue>();
  for (const i of issues) {
    if (!i.package) {
      rows.set(i.key, i);
      continue;
    }
    const { name, version } = i.package;
    const key = `scanner:osv:package:${i.place.file ?? ""}:${name}@${version}${i.ignored ? ":ignored" : ""}`;
    const row = rows.get(key);
    const leaks = [...(row?.leaks ?? []), i];
    const fixes = leaks.map((l) => l.package!.fix);
    rows.set(key, {
      ...(row ?? i),
      key,
      title: `${name} ${version} · ${leaks.length} ${leaks.length === 1 ? "vulnerability" : "vulnerabilities"}`,
      package: { name, version, ...(fixes.every((f) => f) ? { fix: fixes.sort((a, b) => a!.localeCompare(b!, "en", { numeric: true })).at(-1) } : {}) },
      leaks,
    });
  }
  return [...rows.values()];
}

type Ignored = { key: string; at: number; reason?: string }[];
const file = (root: string) => join(root, ".rigora", "ignored.json");

function parse(text: string): Ignored {
  const list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error("ignored.json is not a list");
  return list.filter((x) => typeof x?.key === "string");
}

// For showing: a missing or broken file means nothing is ignored.
export async function readIgnored(root: string): Promise<Ignored> {
  return readFile(file(root), "utf8").then(parse).catch(() => []);
}

// Writes run one after another, so two quick clicks never lose one. A broken file (a merge conflict, say)
// is left alone with an error instead of being replaced by a list of one.
let queue: Promise<unknown> = Promise.resolve();
export function setIgnored(root: string, key: string | string[], ignored: boolean, reason?: string): Promise<void> {
  const keys = new Set([key].flat());
  const run = queue.then(async () => {
    const text = await readFile(file(root), "utf8").catch((e) => (e.code === "ENOENT" ? "[]" : Promise.reject(e)));
    let list: Ignored;
    try {
      list = parse(text).filter((x) => !keys.has(x.key));
    } catch {
      throw new Error(`${file(root)} cannot be read; fix it first (a merge conflict, for example)`);
    }
    if (ignored) for (const k of keys) list.push({ key: k, at: Date.now(), ...(reason ? { reason: reason.slice(0, 200) } : {}) });
    await writeJson(file(root), list);
  });
  queue = run.catch(() => {});
  return run;
}

export const withIgnored = (issues: Issue[], ignored: Ignored): Issue[] => {
  const by = new Map(ignored.map((x) => [x.key, x]));
  return issues.map((i) => {
    const x = by.get(i.key);
    return { ...i, ignored: !!x, ...(x && { ignoredAt: x.at, ...(typeof x.reason === "string" && { reason: x.reason }) }) };
  });
};
