import type { CheckId, CheckRow, DomainsOverview, FindabilityReport, GitOverview, Issue, Project, SecurityOverview } from "@rigora/protocol";
import { AUDITS } from "./security.ts";
import { CHECK_LABEL, checkOf } from "./taskPrompt.ts";

// Every check with what it did (plan 0068), so "no issues" is only said when all of them ran.
export function projectChecks(o: { project: Pick<Project, "framework">; indexedAt?: number; git?: GitOverview; security: SecurityOverview; domains: DomainsOverview; reports: FindabilityReport[]; issues: Issue[] }): CheckRow[] {
  const found = (id: CheckId) => o.issues.filter((i) => !i.ignored && checkOf(i.key) === id).length;
  const row = (id: CheckId, rest: Omit<CheckRow, "id" | "issues">): CheckRow => ({ id, issues: found(id), ...rest });
  const scanner = (id: "osv" | "gitleaks" | "semgrep") => {
    const run = o.security.runs.find((r) => r.source === id);
    if (run) return row(id, run.error ? { state: "failed", at: run.ranAt, note: run.error } : { state: "ran", at: run.ranAt });
    return row(id, { state: "never", ...(o.security.installed[id] ? {} : { missing: true }) });
  };
  const ci = o.git?.branches.filter((b) => b.ci) ?? [];
  const audits = o.security.runs.filter((r) => AUDITS.includes(r.source));
  const pages = o.reports.filter((r) => r.total && r.total > r.pages.length);
  return [
    row("code", !o.indexedAt ? { state: "never" } : o.project.framework === "nextjs" ? { state: "ran", at: o.indexedAt } : { state: "part", at: o.indexedAt, note: "not a Next.js project: pages and data are not read" }),
    scanner("osv"),
    row("ci", ci.length ? { state: "ran", at: Math.max(...ci.map((b) => b.date)) } : { state: "never", note: !o.git ? "no Git repository" : o.git.github.state === "off" ? o.git.github.reason : "no checks on GitHub" }),
    scanner("gitleaks"),
    scanner("semgrep"),
    row("pages", o.reports.length ? { state: "ran", at: Math.min(...o.reports.map((r) => r.checkedAt)), ...(pages[0] ? { note: `${pages[0].pages.length} of ${pages[0].total} pages` } : {}) } : { state: "never" }),
    row("domains", !o.domains.names.length ? { state: "never", note: "no domain yet" } : o.domains.checks.length < o.domains.names.length ? { state: "never" } : { state: "ran", at: o.domains.checkedAt }),
    row("review", audits.length ? { state: "ran", at: Math.max(...audits.map((r) => r.ranAt ?? 0)) } : { state: "never" }),
  ];
}

// For a client: the checks an empty list says nothing about.
export function formatUnchecked(rows: CheckRow[]): string | undefined {
  const open = rows.filter((r) => r.state !== "ran");
  return open.length ? `Not checked: ${open.map((r) => `${CHECK_LABEL[r.id]}${r.state === "failed" ? ` (failed: ${r.note})` : r.note ? ` (${r.note})` : ""}`).join("; ")}.` : undefined;
}
