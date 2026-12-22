import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolve } from "node:path";
import { API_KEYS, baseRef, keyName, liveWeb, readCiLog, readGitOverview, readKeychain } from "@rigora/adapters";
import { formatBranchScan, readBranchScan, scanBranch } from "./branchScan.ts";
import { git } from "./verifyTask.ts";
import { buildIssues, findApps, formatGap, formatMapSection, formatPath, groupKeys, groupPackages, logDecision, readIgnored, readMemory, readProject, withIgnored, writeJson, type Project } from "@rigora/core";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { activeTools, readMcpConfig } from "./tools.ts";
import { formatSecurity, readSecurity, reportFindings, scanSecurity } from "./security.ts";
import { formatDataModel, readDataModel } from "./datamodel.ts";
import { contentDraftAnswer, formatContent, formatDoc, formatRecords, readContent, readRecord, readRecords } from "./content.ts";
import { formatMedia, readMediaSummary } from "./media.ts";
import { blogDraftAnswer, blogSecret, line, formatBlog, formatPost, formatTemplates, readBlog, readPost, readTemplates } from "./blog.ts";
import { formatHosting, readHosting } from "./hosting.ts";
import { formatVisitors, readVisitors, readVisitorsConfig } from "./visitors.ts";
import { formatPackages, readPackages } from "./packages.ts";
import { kindOf, readSteps, templateOf, TEMPLATES } from "./skills.ts";
import { formatWorkflow, readWorkflow } from "./workflow.ts";
import { formatUnchecked, projectChecks } from "./projectChecks.ts";
import { formatJudged, judge, mainFolder } from "./judge.ts";
import { isIssueKey } from "./taskPrompt.ts";
import { addTask, formatTask, formatTasks, readTasks, recordCheck, reportTask, taskPrompt } from "./tasks.ts";
import { formatDomains, isStale, readDomains, refreshDomains } from "./domains.ts";
import { bingLine, formatFindability, isFindStale, readFindability, readFindabilityReports, refreshFindability } from "./findability.ts";
import { cacheDir, ProjectIndex, readPreviews } from "@rigora/index";
import type { Ci, CiLog, ComponentInfo, DataPath, GitOverview, IndexSummary, Issue, IssueArea, PathEdge, PathGap, PreviewStatus, Structure, StructureMap, Who } from "@rigora/protocol";
import { z } from "zod";

const frameworkLabel = { nextjs: "Next.js", unknown: "Unknown framework" } as const;

export function formatProjectInfo(p: Project, i: IndexSummary): string {
  const stack = frameworkLabel[p.framework] + (p.payload ? " + Payload" : "");
  return [
    `${p.name} · ${stack}`,
    `${p.fileCount.toLocaleString("en-US")} files`,
    p.path,
    `Index: ${i.routes} routes · ${i.components} components · ${i.collections} collections`,
  ].join("\n");
}

const PAGE = 50;
const GAPS = 5; // Not traced lines in one answer (AGENTS.md section 7: short answers)
// What Rigora cannot follow, at most GAPS lines, then how many more.
export const gapLines = (gaps: PathGap[]) => [...gaps.slice(0, GAPS).map(formatGap), ...(gaps.length > GAPS ? [`and ${gaps.length - GAPS} more not traced`] : [])];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Without a route: counts and the routes, PAGE at a time. With a route: what it uses or what uses it, then what
// Rigora cannot follow on it (plan 0067), only when there is something.
export function formatStructure(s: Structure, route?: string, cursor = 0, gaps: PathGap[] = []): string {
  const name = (key: string) => {
    const [file, component] = key.split("#");
    return `${component} (${file})`;
  };
  if (!route) {
    const listed = s.routes.filter((r) => r.kind !== "layout");
    const pages = listed.filter((r) => r.kind === "page").length;
    const width = Math.max(0, ...listed.map((r) => r.path.length)) + 2;
    const lines = listed.slice(cursor, cursor + PAGE).map((r) => `${r.kind.padEnd(5)} ${r.path.padEnd(width)}${r.kind === "api" ? (r.methods ?? []).join(" ") : r.file}`);
    const more = cursor + PAGE < listed.length ? [`More: cursor ${cursor + PAGE}`] : [];
    const globals = s.collections.filter((c) => c.global).length;
    const counts = [plural(pages, "route"), plural(s.components.length, "component"), plural(listed.length - pages, "API route"), plural(s.collections.length - globals, "collection")];
    if (globals) counts.push(plural(globals, "global"));
    return [counts.join(" · "), ...lines, ...more].join("\n");
  }
  const r = s.routes.find((x) => x.path === route && x.kind === "page") ?? s.routes.find((x) => x.path === route && x.kind === "api");
  if (!r) throw new Error(`No route ${route}. Call without a route for the list.`);
  if (r.kind === "api") {
    const callers = s.components.filter((c) => c.apis.includes(r.path)).map((c) => name(`${c.file}#${c.name}`));
    return [`${r.path} · api · ${(r.methods ?? []).join(" ")}`, `Collections: ${r.collections.join(", ") || "none"}`, `Fetched by: ${callers.join(", ") || "none"}`, ...gapLines(gaps)].join("\n");
  }
  const apis = r.apis.map((path) => {
    const api = s.routes.find((x) => x.path === path && x.kind === "api");
    return `${path} (${(api?.methods ?? []).join(" ")})${api?.collections.length ? ` → ${api.collections.join(", ")}` : ""}`;
  });
  return [
    `${r.path} · ${r.kind} · ${r.client ? "client" : "server"} · ${r.file}`,
    `Layouts: ${r.layouts.join(", ") || "none"}`,
    `Components: ${r.components.map(name).join(", ") || "none"}`,
    `API: ${apis.join(", ") || "none"}`,
    `Collections: ${r.collections.join(", ") || "none"}`,
    ...gapLines(gaps),
  ].join("\n");
}

// Plan 0067: the paths from a route to a collection or API route, one line each (at most 6, the index's limit).
// No path: one line saying so, then what Rigora cannot follow on the route.
export function formatPaths(found: { paths: DataPath[]; more: boolean; gaps: PathGap[] }, route: string, to: string, lines = false): string {
  if (!found.paths.length) return [`No path from ${route} to ${to}.`, ...gapLines(found.gaps)].join("\n");
  return [...found.paths.map((p) => formatPath(p, { lines })), ...(found.more ? ["More paths exist."] : [])].join("\n");
}

// Plan 0067: the pages and API routes that reach a collection or API route, each with its shortest path, PAGE at a time.
export function formatUsedBy(upstream: { route: string; path: DataPath }[], target: string, cursor = 0, lines = false): string {
  if (!upstream.length) return `No page or API route reaches ${target}.`;
  const more = cursor + PAGE < upstream.length ? [`More: cursor ${cursor + PAGE}`] : [];
  return [`${target} · reached from ${plural(upstream.length, "route")}`, ...upstream.slice(cursor, cursor + PAGE).map((u) => formatPath(u.path, { lines })), ...more].join("\n");
}

// Plan 0067, part B: the map. One line per section (`formatMapSection`, as the app), then each API route's lines
// (`/api/orders → orders`); sections and API routes PAGE at a time.
export function formatMap(m: StructureMap, cursor = 0): string {
  const name = (key: string) => key.slice(key.indexOf(":") + 1);
  // Per API route: what the handlers pages call reach, then what only handlers no page calls reach.
  const targets = (edges: PathEdge[], from: string) => new Set(edges.filter((e) => e.from === from).map((e) => e.to));
  const owned = m.sections.flatMap((s) => s.edges);
  const apis = [...new Set(m.edges.filter((e) => e.from.startsWith("api:")).map((e) => e.from))].map((from) => {
    const ownedTo = targets(owned, from);
    const free = [...targets(m.free.flatMap((g) => g.edges), from)].filter((t) => !ownedTo.has(t));
    const called = [...targets(m.edges, from)].filter((t) => !free.includes(t));
    const list = (keys: Iterable<string>) => [...keys].map(name).join(", ");
    if (!owned.some((e) => e.to === from)) return `${name(from)} (no page calls it) → ${list([...called, ...free])}`;
    const parts = [...(called.length ? [`${name(from)} → ${list(called)}`] : [name(from)]), ...(free.length ? [`handlers no page calls → ${list(free)}`] : [])];
    return parts.join("; ");
  });
  const items = [...m.sections.map((s) => ({ api: false, line: formatMapSection(s) })), ...apis.map((line) => ({ api: true, line }))];
  const page = items.slice(cursor, cursor + PAGE);
  const first = page.findIndex((i) => i.api);
  const lines = page.flatMap((i, n) => (n === first ? ["API routes:", i.line] : [i.line]));
  const more = cursor + PAGE < items.length ? [`More: cursor ${cursor + PAGE}`] : [];
  return [[plural(m.sections.length, "section"), plural(m.apis.length, "API route"), plural(m.collections.length, "collection")].join(" · "), ...lines, ...more].join("\n");
}

// Reads the project and brings its cached index up to date. No watcher here: each call updates from the cache.
async function withIndex<T>(cwd: string, path: string | undefined, use: (project: Project, index: ProjectIndex) => T): Promise<T> {
  const project = await readProject(resolve(cwd, path ?? "."));
  const index = new ProjectIndex(project.path);
  try {
    await index.update();
    return use(project, index);
  } finally {
    index.close();
  }
}

const text = (body: string) => ({ content: [{ type: "text" as const, text: body }] });
const failure = (error: unknown) => ({ isError: true, content: [{ type: "text" as const, text: (error as Error).message }] });

const reasons = { props: "same props", shape: "same JSX", name: "similar name" } as const;

// Without an id: one line per item, inbox left out (it is per computer, not the project's). With an id: its text.
export function formatMemory(m: Awaited<ReturnType<typeof readMemory>>, id?: string): string {
  const items = m.items.filter((i) => i.kind !== "inbox");
  if (id) {
    const body = items.some((i) => i.id === id) ? m.texts.get(id) : undefined;
    if (body === undefined) throw new Error(`No memory item ${id}; call without an id for the list`);
    return body;
  }
  if (!items.length) return "No memory yet: no AGENTS.md, decisions or plans.";
  const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
  return [
    `${items.filter((i) => i.kind === "decision").length} decisions · ${items.filter((i) => i.kind === "plan").length} plans · always loaded ${kb(m.budget)} of ${kb(m.advised)}`,
    ...items.map((i) => `${i.kind.padEnd(8)} ${i.load === "always" ? "always " : "request"}  ${i.id}  ${i.title}${i.step ? ` (${i.step})` : ""}`),
  ].join("\n");
}

// The always-loaded decisions and plans, for the server's instructions. AGENTS.md is left out: clients read it themselves.
export async function memoryInstructions(root: string): Promise<string | undefined> {
  const m = await readMemory(root).catch(() => undefined);
  const always = m?.items.filter((i) => i.load === "always" && (i.kind === "decision" || i.kind === "plan")) ?? [];
  const base = "Rigora knows this project's structure, components, Git and memory. Read decisions and plans with rigora_read_memory; record new decisions with rigora_log_decision.";
  return [base, AGENT_WORKFLOW, ...always.map((i) => `--- ${i.id}\n${m!.texts.get(i.id)}`)].join("\n\n");
}

// How the user's own agent works with Rigora (plan 0070): Rigora shows and judges, the agent does the work. In the server's
// instructions, not a skill, so every client gets it without installing anything.
export const AGENT_WORKFLOW = [
  "When the user asks you to fix or build something in this project:",
  "1. Look at what Rigora found first: rigora_list_issues, rigora_list_security_issues or rigora_findability.",
  '2. Open a task with rigora_task, open: a short title, issues: the keys you work on, steps: your plan. The user follows it in Rigora.',
  "3. Work on a new branch from the base branch rigora_git names; never on the base branch itself. Report each finished step with rigora_task step.",
  "4. Commit, then call rigora_check with the task. Solve what it says is open, commit, and call it again until it says ready. If it stops, solve the reason it gives; do not work around it.",
  "5. Push and open a draft pull request into the branch rigora_check compared with. Then rigora_task done, with pr, branch and changed in plain words.",
  "Never merge or deploy: the user does that in Rigora.",
].join("\n");

// Without a name: counts and one line per component, PAGE at a time. With a name: its props, use and look-alikes.
// Plan 0018: whether the live preview in the app renders. Screens are not previewed; untried components say nothing.
const previewReasons = { screen: "screen", async: "async server component", private: "not exported", build: "build failed", render: "render failed", timeout: "render timed out", pending: "last render did not finish (it may have frozen the app)" } as const;
function previewText(c: ComponentInfo, p: PreviewStatus | undefined, long: boolean): string | undefined {
  const status: PreviewStatus | undefined = c.screen ? undefined : c.async ? { ok: false, code: "async" } : !c.exported ? { ok: false, code: "private" } : p;
  if (!status) return undefined;
  if (status.ok) return long ? `renders with ${JSON.stringify(c.example.props)} (props from ${c.example.from === "usage" ? "a use" : "the type"})` : "renders";
  return `no preview, ${previewReasons[status.code]}${long && status.detail ? `: ${status.detail}` : ""}`;
}

export function formatComponents(list: ComponentInfo[], name?: string, duplicates = false, cursor = 0, previews: Record<string, PreviewStatus> = {}): string {
  const key = (c: ComponentInfo) => `${c.file}#${c.name}`;
  if (name) {
    const matches = list.filter((c) => c.name === name || key(c) === name);
    if (matches.length === 0) throw new Error(`No component ${name}. Call without a name for the list.`);
    return matches
      .map((c) =>
        [
          `${c.name} · ${c.screen ? "screen" : "component"} · ${c.file}`,
          `Props: ${c.propTypes.join("; ") || "none"}`,
          ...(c.variants.length ? [`Variants: ${c.variants.join(", ")}`] : []),
          `Used in: ${c.usedIn.join(", ") || "no page"}`,
          ...(c.similar.length ? [`Looks like: ${c.similar.map((s) => `${s.key.split("#")[1]} (${s.key.split("#")[0]}, ${reasons[s.reason]})`).join(", ")}`] : []),
          ...(previewText(c, previews[key(c)], true) ? [`Preview: ${previewText(c, previews[key(c)], true)}`] : []),
        ].join("\n"),
      )
      .join("\n\n");
  }
  const screens = list.filter((c) => c.screen).length;
  const dupes = list.filter((c) => c.duplicate).length;
  const listed = duplicates ? list.filter((c) => c.duplicate) : list;
  const page = listed.slice(cursor, cursor + PAGE);
  const width = Math.max(0, ...page.map((c) => c.name.length));
  const lines = page.map((c) => `${c.name.padEnd(width)}  ${c.file}  ${c.screen ? "screen " + c.usedIn[0] : `used in ${c.usedIn.length}`}${c.duplicate ? "  near-duplicate" : ""}${previewText(c, previews[key(c)], false) ? `  ${previewText(c, previews[key(c)], false)}` : ""}`);
  const more = cursor + PAGE < listed.length ? [`More: cursor ${cursor + PAGE}`] : [];
  return [`${plural(list.length - screens, "component")} · ${plural(screens, "screen")} · ${plural(dupes, "near-duplicate")}`, ...lines, ...more].join("\n");
}

const ciText: Record<Ci, string> = { passed: "CI passed", failed: "CI failed", running: "CI running" };
const whoText: Record<Who, string> = { you: "you", claude: "Claude Code", other: "" };
export function age(ms: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - ms) / 60_000));
  return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
}

export function formatCiLog(branch: string, log: CiLog | undefined): string {
  if (!log) return `The latest CI run on ${branch} did not fail.`;
  const head = `${log.workflow}${log.job ? ` / ${log.job}` : ""} failed on ${branch}: ${log.url}`;
  return log.lines.length ? [head, "", ...log.lines].join("\n") : `${head}\nNo failed step in the log (cancelled or timed out); open the run.`;
}

// Without a branch: counts and one line per branch. With a branch: its pull request and recent commits.
export function formatGit(o: GitOverview, branch?: string, now = Date.now()): string {
  const by = (who: Who, author: string) => whoText[who] || author;
  if (branch) {
    const b = o.branches.find((x) => x.name === branch);
    if (!b) throw new Error(`No branch "${branch}". Branches: ${o.branches.map((x) => x.name).join(", ")}`);
    const lines = [`${b.name} · ${b.ahead} ahead, ${b.behind} behind ${o.defaultBranch}${b.ci ? ` · ${ciText[b.ci]}` : ""}`];
    if (b.pr) lines.push(`PR #${b.pr.number} ${b.pr.title}${b.pr.draft ? " (draft)" : b.pr.ready ? " (ready to merge)" : ""}  ${b.pr.url}`);
    if (b.preview) lines.push(`Preview ${b.preview}`);
    const commits = o.commits.filter((c) => c.lane === b.name).slice(0, 20);
    if (!commits.length) lines.push(`Last commit: ${b.head.slice(0, 7)}  ${b.subject}  ${by(b.who, b.author)}  ${age(b.date, now)}`);
    for (const c of commits) lines.push(`${c.hash.slice(0, 7)}  ${c.subject}  ${by(c.who, c.author)}  ${age(c.date, now)}`);
    return lines.join("\n");
  }
  const prs = o.branches.filter((b) => b.pr).length;
  const failing = o.branches.filter((b) => b.ci === "failed").length;
  const head = [
    `${o.defaultBranch}${o.protected ? " (protected)" : ""}`,
    `${o.branches.length} ${o.branches.length === 1 ? "branch" : "branches"}`,
    plural(prs, "open PR"),
    o.github.state === "ok" && `${failing} failing`,
  ]
    .filter(Boolean)
    .join(" · ");
  const lines = [o.remote ? `${o.remote} · ${head}` : head];
  if (o.github.state === "off") lines.push(`GitHub: ${o.github.reason}`);
  const MAX = 10;
  for (const b of o.branches.slice(0, MAX))
    lines.push(
      [b.name, `${b.subject} (${age(b.date, now)}, ${by(b.who, b.author)})`, b.ci && ciText[b.ci], b.pr && `PR #${b.pr.number}${b.pr.ready ? " ready" : ""}`, b.preview && `preview ${b.preview}`].filter(Boolean).join("  "),
    );
  if (o.branches.length > MAX) lines.push(`… ${o.branches.length - MAX} more, newest first; ask for one with branch`);
  return lines.join("\n");
}

const areaText: Record<IssueArea, string> = { structure: "Structure", components: "Components", database: "Database", git: "Git", domains: "Domains", security: "Security", findability: "Findability", memory: "Memory" };

const FIX = 120; // a fix in full only when one issue is listed; the Send to Claude prompt always has all of it
// Counts, then one line per issue: severity, title, place, the screen it belongs to.
export function formatIssues(all: Issue[], severity?: Issue["severity"], ignored = false, unchecked?: string): string {
  const open = all.filter((i) => !i.ignored);
  const errors = open.filter((i) => i.severity === "error").length;
  const head = `${plural(errors, "error")} · ${plural(open.length - errors, "warning")} · ${all.length - open.length} ignored`;
  const list = all.filter((i) => !!i.ignored === ignored && (!severity || i.severity === severity));
  const place = (i: Issue) => [i.place.file && (i.place.line ? `${i.place.file}:${i.place.line}` : i.place.file), i.place.branch, i.place.url].filter(Boolean).join("  ");
  const lines = list.slice(0, PAGE).map((i) => `${i.severity.padEnd(7)}  ${i.title}  ${place(i)}${i.package?.fix ? `  needs at least ${i.package.fix}` : ""}  → ${areaText[i.area]}${i.fix ? `\n         fix: ${list.length === 1 || i.fix.length <= FIX ? i.fix : `${i.fix.slice(0, FIX)}…`}` : ""}`);
  if (list.length > PAGE) lines.push(`… ${list.length - PAGE} more; narrow with severity`);
  return [head, ...(unchecked ? [unchecked] : []), ...(lines.length ? lines : [ignored ? "Nothing ignored." : unchecked ? "No open issues in what was checked." : "No open issues."])].join("\n");
}

// cwd: the folder a relative or missing path is read from (the user's project, not this repo).
// readGit: replaced in tests, where the fixture sits inside this repo. active: the tools of the profile; all when left out.
// instructions: the project's always-loaded memory, sent to every client when it connects.
export function createMcpServer(cwd = process.env.INIT_CWD ?? process.cwd(), readGit = readGitOverview, active?: Set<string>, instructions?: string): McpServer {
  const server = new McpServer({ name: "rigora", version: "0.0.0" }, { instructions });
  // Only the tools of the active profile are registered, and every call is noted for the MCP screen.
  const register = ((name: string, config: unknown, handler: (...args: unknown[]) => unknown) => {
    if (active && !active.has(name)) return;
    return (server.registerTool as Function).call(server, name, config, (...args: unknown[]) => {
      recordCall(server.server.getClientVersion()?.name ?? "unknown", name);
      return handler(...args);
    });
  }) as unknown as McpServer["registerTool"];

  register(
    "rigora_project_info",
    {
      description: "Name, framework, file count and index counts (routes, components, collections) of a project folder. Defaults to the current folder.",
      inputSchema: { path: z.string().optional().describe("Project folder; defaults to the current folder") },
    },
    async ({ path }) => {
      try {
        return text(await withIndex(cwd, path, (project, index) => formatProjectInfo(project, index.summary())));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_get_structure",
    {
      description:
        "Structure of a Next.js app: without a route, the counts and the list of page and API routes; with a route, its layouts, the components it renders, the API routes and Payload collections it reaches (for an API route: its collections and which components fetch it), and what Rigora cannot trace. With route and to: how data flows from the page to a collection or API route, hop by hop (→ a hop, ⇢ browser to server). With collection alone: every page and API route that reaches it. With map alone: the whole app as sections (pages by first URL segment), one line each with the API routes and collections it reaches, then each API route's lines.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        route: z.string().optional().describe('Route path, for example "/products/[slug]" or "/api/orders"'),
        to: z.string().optional().describe('With route: a collection slug or API route, for example "orders" or "/api/orders"; gives the data paths'),
        collection: z.string().optional().describe("Without route: a collection slug or API route; gives the pages and API routes that reach it"),
        lines: z.boolean().optional().describe("Only with to or collection: file:line after each hop"),
        map: z.boolean().optional().describe("Alone: the map of the whole app, one line per section"),
        cursor: z.number().int().min(0).optional().describe("Where the route list, the collection list or the map continues, from a previous answer"),
      },
    },
    async ({ path, route, to, collection, lines, map, cursor }) => {
      try {
        if (map && (route || collection)) throw new Error("Give map alone, without route or collection.");
        if (to && !route) throw new Error("to needs a route.");
        if (collection && route) throw new Error("Give collection alone, or route with to.");
        return text(
          await withIndex(cwd, path, (_project, index) => {
            if (map) return formatMap(index.map(), cursor);
            if (collection) return formatUsedBy(index.paths({ collection }).upstream, collection, cursor, lines);
            const s = index.structure();
            if (!route) return formatStructure(s, undefined, cursor);
            if (!s.routes.some((r) => r.path === route && r.kind !== "layout")) throw new Error(`No route ${route}. Call without a route for the list.`);
            return to ? formatPaths(index.paths({ route, target: to }), route, to, lines) : formatStructure(s, route, cursor, index.gaps(route));
          }),
        );
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_list_components",
    {
      description:
        "React components and screens of the app, to reuse what exists: without a name, the list with where each is used, which look like copies and whether the app's live preview renders them; with a name, its props with types, variants, the pages that use it, its look-alikes and why a preview fails.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        name: z.string().optional().describe('Component name, or "file#Name" when the name is not unique'),
        duplicates: z.boolean().optional().describe("Only near-duplicates"),
        cursor: z.number().int().min(0).optional().describe("Where the list continues, from a previous answer"),
      },
    },
    async ({ path, name, duplicates, cursor }) => {
      try {
        return text(await withIndex(cwd, path, (_project, index) => formatComponents(index.componentInfo(), name, duplicates, cursor, readPreviews(index.root))));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_list_issues",
    {
      description:
        "Everything in the project that needs attention, in one list: failing CI, components that copy another, domain problems, decisions without a reason, Payload config risks (open write access, a secret in the code, uploads without alt text, no drafts), and more as checks are added. Errors first, the most urgent on top. Names the checks that did not run, because an empty list says nothing about those. Ignored issues are left out unless asked for.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        severity: z.enum(["error", "warning"]).optional().describe("Only errors or only warnings"),
        ignored: z.boolean().optional().describe("List the ignored issues instead"),
      },
    },
    async ({ path, severity, ignored }) => {
      try {
        const [project, components, payload, indexedAt] = await withIndex(cwd, path, (project, index) => [project, index.componentInfo(), index.payloadIssues(), index.indexedAt] as const); // the index closes when this returns
        const overview = await readGit(project.path).catch(() => undefined);
        const domains = await readDomains(project.path);
        const security = await readSecurity(project.path);
        const reports = await readFindabilityReports(project.path);
        const issues = groupKeys(groupPackages(withIgnored(buildIssues(components, overview, domains.checks, security.runs.flatMap((r) => r.findings), reports, await readMemory(project.path), await payload), await readIgnored(project.path))));
        return text(formatIssues(issues, severity, ignored, ignored ? undefined : formatUnchecked(projectChecks({ project, indexedAt, git: overview, security, domains, reports, issues }))));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_git",
    {
      description:
        "Branches, open pull requests and CI of the project's Git repository: without a branch, one line per branch with its last commit, CI, pull request and preview address; with a branch, its pull request and last 20 commits; with a branch and ci_log, the error lines of its latest failed CI run.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        branch: z.string().optional().describe("Branch name for its commits"),
        ci_log: z.boolean().optional().describe("With branch: the log excerpt of the latest failed CI run instead of the commits"),
      },
    },
    async ({ path, branch, ci_log }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        if (ci_log) {
          if (!branch) return failure(new Error("ci_log needs a branch"));
          return text(formatCiLog(branch, await readCiLog(project.path, branch)));
        }
        const overview = await readGit(project.path);
        if (!overview) return failure(new Error(`${project.path} is not a Git repository with commits`));
        return text(formatGit(overview, branch));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_read_memory",
    {
      description:
        "The project's memory: without an id, one line per item (AGENTS.md, decisions in .rigora/memory, plans in .rigora/plans) with its id, title and whether it is always loaded; with an id, that item's Markdown.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        id: z.string().optional().describe('Item id from the list, for example ".rigora/memory/0003-payload.md"'),
      },
    },
    async ({ path, id }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        return text(formatMemory(await readMemory(project.path), id));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_log_decision",
    {
      description: "Records a decision as a new Markdown file in .rigora/memory (one file per decision, numbered). Use it after a real choice between options, with the reason.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        title: z.string().min(3).describe("Short title, for example \"Invoices as a Payload collection\""),
        context: z.string().min(1).describe("Why a choice was needed"),
        decision: z.string().min(1).describe("What was chosen, and why"),
        consequences: z.string().optional().describe("What follows from it"),
      },
    },
    async ({ path, title, context, decision, consequences }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        return text(`Saved ${await logDecision(project.path, { title, context, decision, consequences })}`);
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_get_db_schema",
    {
      description:
        "The app's data model, read only, from Payload collections, Prisma schemas and Supabase migrations: without a table, one line per table with its field count and relations; with a table, its fields with type and rules (relation, options, unique, required) and, for Supabase, its row level security policies. With compare, the differences with that branch (fields, tables or policies only on one side, changed types or conditions), for checking a migration.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        table: z.string().optional().describe('Collection slug, Prisma model or Supabase table, for example "orders"'),
        compare: z.string().optional().describe('Branch to compare with, for example "staging" or "main"'),
      },
    },
    async ({ path, table, compare }) => {
      try {
        const [project, collections] = await withIndex(cwd, path, (project, index) => [project, index.structure().collections] as const);
        return text(formatDataModel(await readDataModel(project.path, collections, compare), table));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_blog",
    {
      description:
        "Blog posts of the project's own Payload, read through its running local dev server: without post, one line per post with status, date, slug and title; with post (slug or id), its excerpt, meta description, SEO and GEO checks, updatedAt and the body as Markdown; with templates, the templates for new posts. Read only. Uses the login from Rigora's Blog screen when there is one, else shows what Payload shows anyone.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        post: z.string().optional().describe('Slug or id of one post, for example "facturen-automatisch-versturen"'),
        templates: z.boolean().optional().describe("List the templates for new posts instead"),
      },
    },
    async ({ path, post, templates }) => {
      try {
        const [project, collections] = await withIndex(cwd, path, (project, index) => [project, index.structure().collections] as const);
        if (templates) return text(formatTemplates(await readTemplates(project.path)));
        const secret = await blogSecret(project.path);
        const blog = await readBlog(project.path, collections, secret);
        if (!post || blog.state !== "ready") return text(formatBlog(blog));
        const found = blog.posts.find((p) => p.slug === post || p.id === post);
        if (!found) return text(`No post ${post}. Call without post for the list.`);
        return text(formatPost(await readPost(project.path, collections, found.id, secret)));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_blog_draft",
    {
      description:
        "Write a blog draft in the project's own Payload, through its local dev server, with the login from Rigora's Blog screen. Without post: a new draft from a template (see rigora_blog with templates). With post (slug or id) and base (its updatedAt from rigora_blog): saves the given fields as a new draft version; a published post's live version stays as it is. body is the whole text as Markdown; keep `<!-- type n -->` lines as they are, each alone on its line. Never publishes: going live needs a click on Rigora's Blog screen.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        post: z.string().optional().describe("Slug or id of the post to edit; leave out for a new draft"),
        base: z.string().optional().describe("The post's updatedAt as last read; required when editing, so a newer save is never overwritten"),
        template: z.string().optional().describe('Template for a new draft, for example "how-to"; default "artikel"'),
        title: z.string().optional(),
        slug: z.string().optional(),
        excerpt: z.string().optional(),
        description: z.string().optional().describe("Meta description"),
        body: z.string().optional().describe("The whole body as Markdown"),
        extra: z
          .record(z.string(), z.union([z.string(), z.number(), z.array(z.union([z.string(), z.number()])), z.null()]))
          .optional()
          .describe("Category, tags or author when editing, by field name as rigora_blog shows them under Fields: ids of related records, select values or tags; not the featured image"),
      },
    },
    async ({ path, ...input }) => {
      try {
        const [project, collections] = await withIndex(cwd, path, (project, index) => [project, index.structure().collections] as const);
        return text(await blogDraftAnswer(project.path, collections, input, await blogSecret(project.path)));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_content",
    {
      description:
        "Records of the project's own Payload CMS, read through its running local dev server. Without collection: one line per collection with its record count. With collection (slug): 50 records per page, newest first (a global: its one document), one short line each (id, title and up to three fields). With collection and id: that record with every field and its full updatedAt. With media: the photos of an upload collection (collection, else the first): counts of unused files, files without alt text and large files, then 50 per page (id, file name, size, how often used). Read only. Uses the login from Rigora's Content or Blog screen when there is one, else shows what Payload shows anyone.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        collection: z.string().optional().describe('Collection slug, for example "customers"'),
        page: z.number().int().min(1).optional().describe("Page of 50, default 1"),
        search: z.string().optional().describe("Words in the record's title field"),
        id: z.string().optional().describe("One record's id: all its fields"),
        media: z.boolean().optional().describe("The media library: files of an upload collection and where they are used"),
      },
    },
    async ({ path, collection, page, search, id, media }) => {
      try {
        const [project, all] = await withIndex(cwd, path, (project, index) => [project, index.structure().collections] as const);
        const collections = all.filter((c) => !c.auth && c.slug !== "users"); // no accounts through MCP
        const secret = await blogSecret(project.path);
        const content = await readContent(project.path, collections, "local", secret, undefined, true);
        // The usage also reads accounts (an avatar is a use), but answers only counts.
        if (media && content.state === "ready") return text(formatMedia(await readMediaSummary(project.path, all, "local", { collection }, secret), page, !!secret));
        if (!collection || content.state !== "ready") return text(formatContent(content));
        const c = content.collections.find((x) => x.slug === collection);
        if (!c) return text(`No collection ${collection}. Known: ${content.collections.map((x) => x.slug).join(", ")}.`);
        if (c.global || id) return text(formatDoc(c, await readRecord(project.path, collections, "local", { collection, id: c.global ? collection : id! }, secret)));
        return text(formatRecords(c, await readRecords(project.path, collections, "local", { collection, page, search }, secret), search));
      } catch (error) {
        return failure(new Error(line((error as Error).message, 400))); // Payload's error text is untrusted
      }
    },
  );

  register(
    "rigora_content_draft",
    {
      description:
        "Save changed fields of one record (or a global) of the project's own Payload as a new draft version, through its local dev server, with the login from Rigora's Content screen. Only for collections with drafts; the live version stays as it is. Read the record first with rigora_content (collection and id) and pass its updatedAt as base. Rich text is Markdown. Never publishes, creates or deletes: that needs a click on Rigora's Content screen.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        collection: z.string().describe("Collection or global slug"),
        id: z.string().optional().describe("The record's id; not for a global"),
        base: z.string().describe("The record's updatedAt as last read, so a newer save is never overwritten"),
        values: z.record(z.string(), z.unknown()).describe("Field name to new value, only the fields to change"),
      },
    },
    async ({ path, ...input }) => {
      try {
        const [project, collections] = await withIndex(cwd, path, (project, index) => [project, index.structure().collections] as const);
        return text(await contentDraftAnswer(project.path, collections, input, await blogSecret(project.path)));
      } catch (error) {
        return failure(new Error(line((error as Error).message, 400)));
      }
    },
  );

  register(
    "rigora_check_domains",
    {
      description:
        "The project's domains: per domain where DNS points, days until the SSL certificate and the registration expire, and whether SPF, DKIM and DMARC are set; then the exact DNS records to add. Only reads; Rigora never changes DNS. Results are at most a day old unless fresh is set.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        fresh: z.boolean().optional().describe("Check again now instead of using today's result"),
      },
    },
    async ({ path, fresh }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        const known = await readDomains(project.path);
        return text(formatDomains(fresh || isStale(known) ? await refreshDomains(project.path) : known));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_workflow",
    {
      description:
        "The workflow (Design, Build, Check, Test, Ship) per running feature: without a feature, one line per feature with its branch, step and failing checks; with a feature (branch, plan path or title), its steps and the checklist of the current step, with the last lines of a failing check. Features come from the plans in .rigora/plans/.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        feature: z.string().optional().describe('Branch, plan path or part of the title, for example "feat/blog"'),
      },
    },
    async ({ path, feature }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        const overview = await readGit(project.path).catch(() => undefined);
        const edit = feature ? undefined : await readSteps(project.path);
        const kind = edit && templateOf(edit.steps, edit.catalog, kindOf(project));
        const template = !edit?.steps.length ? undefined : kind ? TEMPLATES.find((t) => t.id === kind)!.label : "none, own checks";
        return text(formatWorkflow(await readWorkflow(project.path, overview), feature, template));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_task",
    {
      description:
        'Tasks in Rigora, where the user follows your work. open: start a task of your own for what the user asked, with issues and steps; the answer gives its id. Without task: the open tasks, one line each. With task only: its full prompt. Report progress on the task you work on: step with the number of finished steps, done (with pr URL or number, branch and changed) or failed with the reason. Call rigora_check before done. If the answer says the task was stopped, stop working on it.',
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        task: z.string().optional().describe('Task id, for example "t3k9x"'),
        open: z.string().max(200).optional().describe("Open a new task with this short title, for the work the user asked you to do"),
        issues: z.array(z.string().max(300)).max(50).optional().describe("With open: the issue keys from rigora_list_issues this task solves"),
        start: z.boolean().optional().describe("You start the task"),
        steps: z.array(z.string().max(80)).max(8).optional().describe("Your steps, a few words each"),
        step: z.number().int().min(0).optional().describe("How many steps are finished"),
        done: z.boolean().optional().describe("The task is finished"),
        pr: z.string().max(200).optional().describe("Pull request URL or number"),
        branch: z.string().max(200).optional().describe("Branch you work on"),
        failed: z.string().max(200).optional().describe("The task failed: why, in one line"),
        changed: z.array(z.string().max(300)).max(8).optional().describe("With done: what is different now, what stays the same and why this way, in short sentences for someone who does not read code"),
        deploy: z.array(z.string().max(300)).max(8).optional().describe("With done: what a person must do before this goes live, such as a migration, file rights or a new environment variable. One line each"),
      },
    },
    async ({ path, task, open, issues, ...report }) => {
      try {
        // From a worktree too: tasks belong to the project's main folder, as for rigora_check.
        const folder = resolve(cwd, path ?? ".");
        const project = await readProject(await mainFolder(folder).catch(() => folder));
        const client = server.server.getClientVersion()?.name || "MCP client";
        if (open !== undefined) {
          if (task) throw new Error("open makes a new task; leave out task");
          const keys = (issues ?? []).filter(isIssueKey);
          const made = await addTask(project.path, open, keys.length ? `${open}\n\nIssues: ${keys.join(", ")}` : open, keys);
          const { task: t } = await reportTask(project.path, made.id, { ...report, start: true }, client);
          return text(`${formatTask(t)}\nUse task "${t.id}" for steps, rigora_check and done.`);
        }
        if (!task) return text(formatTasks(await readTasks(project.path)));
        const updates = Object.values(report).some((v) => v !== undefined);
        if (!updates) {
          const found = (await readTasks(project.path)).find((t) => t.id === task);
          if (!found) throw new Error(`No task ${task}. Without task, rigora_task lists the open tasks.`);
          return text(`${formatTask(found)}${found.deploy?.length ? `\nBefore the deploy: ${found.deploy.join("; ")}` : ""}\n\n${taskPrompt(found)}`);
        }
        const { task: t, closed } = await reportTask(project.path, task, report, client);
        if (closed === "stopped") return text(`${t.id} was stopped by the user. Stop working on it and say so.`);
        if (closed === "finished") return text(`${formatTask(t)}\nThis task is finished; nothing changed. For more work, open a new task.`);
        return text(formatTask(t));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_check",
    {
      description:
        "Rigora checks your work before you call it done: install, lint, typecheck, tests and build on your last commit, compared with the branch your pull request goes into, and whether the issues you fixed are gone. Commit first. It stops instead of passing when the work cannot be judged, for example a branch that did not start from its base. Takes minutes. With task, the result shows on that task in Rigora.",
      inputSchema: {
        path: z.string().optional().describe("The folder you work in; defaults to the current folder"),
        task: z.string().optional().describe("Task id from rigora_task, to show the result there"),
        issues: z.array(z.string().max(300)).max(50).optional().describe("Issue keys from rigora_list_issues that this work fixes; defaults to the task's"),
        large: z.boolean().optional().describe("The user wants a change of more than 300 files"),
      },
    },
    async ({ path, task, issues, large }) => {
      try {
        const folder = resolve(cwd, path ?? ".");
        const root = await mainFolder(folder);
        const known = task ? (await readTasks(root)).find((t) => t.id === task) : undefined;
        if (task && !known) throw new Error(`No task ${task}. Without task, rigora_task lists the open tasks.`);
        const judged = await judge(folder, { issues: [...new Set([...(known?.issues ?? []), ...(issues ?? [])])], large });
        if (known) await recordCheck(root, known.id, judged);
        return text(formatJudged(judged));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_list_security_issues",
    {
      description:
        "Security findings of the project: leaked secrets in the Git history (Gitleaks), vulnerable dependencies (OSV-Scanner), code issues (Semgrep CE) and what AI audits reported. Counts per severity, then one line per open finding, worst first. scan runs the installed scanners again first (can take minutes). branch: what is new and what is fixed on that branch compared with the base branch, from clean copies of both (scans when the branch has a newer commit, or with scan).",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        scan: z.boolean().optional().describe("Run the installed scanners again first"),
        all: z.boolean().optional().describe("Also list findings ignored as false positives"),
        branch: z.string().max(200).optional().describe("A branch to compare with the base branch"),
      },
    },
    async ({ path, scan, all, branch }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        if (branch) {
          const last = await readBranchScan(project.path, branch);
          const tip = await git(project.path, ["rev-parse", "--verify", "--quiet", `${await baseRef(project.path, branch)}^{commit}`]).then((r) => r.stdout.trim(), () => "");
          return text(formatBranchScan(!scan && last && last.commit === tip ? last : await scanBranch(project.path, branch)));
        }
        const overview = scan ? await scanSecurity(project.path) : await readSecurity(project.path);
        return text(formatSecurity(overview, new Set((await readIgnored(project.path)).map((i) => i.key)), all));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_report_security_findings",
    {
      description:
        "Report what a security audit found, so it shows on Rigora's Security screen and Issues page: after Claude Code's /security-review, the Cloudflare security-audit skill, or issues fetched from Aikido. Each report replaces that source's previous one; report an empty list when nothing was found. Never include secret values.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        source: z.enum(["security-review", "cloudflare-audit", "aikido"]),
        findings: z
          .array(
            z.object({
              title: z.string().max(200).describe("Short, in the user's language"),
              severity: z.enum(["critical", "high", "medium", "low"]),
              file: z.string().optional().describe("Path relative to the project"),
              line: z.number().int().positive().optional(),
              rule: z.string().max(100).optional().describe("Stable id, so the same finding keeps its status across reports"),
              detail: z.string().max(1000).optional(),
              fix: z.string().max(500).optional(),
            }),
          )
          .max(200),
      },
    },
    async ({ path, source, findings }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        const run = await reportFindings(project.path, source, findings);
        return text(`Saved ${run.findings.length} findings from ${source}${run.resolved.length ? `; ${run.resolved.length} from the last report are gone (resolved)` : ""}.`);
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_hosting",
    {
      description:
        "Where the project's environments run (production, staging, previews): host, branch and the last deploy from GitHub Deployments, plus readiness (build, Node version, env variables in .env.example, health route, tunnel). Without environment, one line each and one for a running move between hosts; with one, its readiness list and last deploy log.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        environment: z.string().optional().describe('"production", "staging" or "preview"'),
      },
    },
    async ({ path, environment }) => {
      try {
        const project = await readProject(resolve(cwd, path ?? "."));
        const overview = await readGit(project.path).catch(() => undefined);
        return text(formatHosting(await readHosting(project.path, overview?.defaultBranch), environment));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_findability",
    {
      description:
        "How findable the live site is for search engines and AI answers: health and GEO score, then one line per problem (title length, meta description, H1, canonical, sitemap, robots.txt, structured data, AI crawlers, speed) with the pages it hits and the file to change. With page, that page's rules. With several sites (set in Rigora, at most 5), one line per site first; site picks one, default the first. Reads the live site; results are at most a day old unless fresh is set (a crawl takes up to a minute). When the site's AI test questions were tested in Rigora, one line with how often AI answers mentioned it; this tool never runs those tests.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        site: z.string().optional().describe('One of the configured sites, as URL or host, for example "docs.example.com"'),
        page: z.string().optional().describe('Page path, for example "/blog/hello"'),
        fresh: z.boolean().optional().describe("Crawl the site again now"),
      },
    },
    async ({ path, site, page, fresh }) => {
      try {
        const [project, routes] = await withIndex(cwd, path, (project, index) => [project, index.structure().routes] as const);
        const known = await readFindability(project.path, site);
        // PageSpeed only on fresh: the automatic daily crawl sends nothing to Google. With the user's own key when set in Instellingen.
        const web = fresh ? liveWeb(undefined, await readKeychain(API_KEYS.pagespeed)) : undefined;
        const o = fresh || isFindStale(known) ? await refreshFindability(project.path, routes, web, !!fresh, known.custom ? known.site : undefined) : known;
        const bing = o.site && !page ? await bingLine(o.site, readKeychain) : undefined;
        return text(formatFindability(o, page, Date.now(), await readFindabilityReports(project.path), bing));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_visitors",
    {
      description:
        "Visitor numbers of the project's site from the user's own Rybbit: visitors, pageviews, sessions, bounce rate and visit duration, then the top pages and sources. When Rybbit is not connected, which analytics script the code has.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        days: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional().describe("Period, default 7"),
      },
    },
    async ({ path, days }) => {
      try {
        const [project, layouts] = await withIndex(cwd, path, (project, index) => [project, [...new Set(index.structure().routes.flatMap((r) => r.layouts))]] as const);
        const config = await readVisitorsConfig(project.path);
        const key = config ? await readKeychain(keyName(config.url)) : undefined;
        return text(formatVisitors(await readVisitors(project.path, layouts, key, days), !!config && !key));
      } catch (error) {
        return failure(error);
      }
    },
  );

  register(
    "rigora_packages",
    {
      description:
        "Recipes of the quick installer (sitemap and robots.txt, llms.txt, Playwright, Rybbit, plus the project's own from .rigora/recipes/, marked project) and which ones the project already has. Without id, one line each; with an id, exactly what installing it would change. Read-only: installing is a click in Rigora.",
      inputSchema: {
        path: z.string().optional().describe("Project folder; defaults to the current folder"),
        id: z.string().optional().describe('Recipe id, for example "playwright"'),
      },
    },
    async ({ path, id }) => {
      try {
        return text(await withIndex(cwd, path, async (project, index) => formatPackages(await readPackages(project.path, index.structure().routes), id)));
      } catch (error) {
        return failure(error);
      }
    },
  );

  return server;
}

// `rigora mcp [folder]`: the folder comes from the client's launch config; without it, where the client started us.
export async function startMcpServer(folder = process.argv[3]): Promise<void> {
  // A folder that is not there (or Cursor's ${workspaceFolder} left as is) must not quietly become another project.
  if (folder && !existsSync(folder)) throw new Error(`rigora mcp: folder not found: ${folder}`);
  const started = folder ?? process.env.INIT_CWD ?? process.cwd();
  // The same folder as the app opens (decision 0078), so tasks, memory and settings match. Several apps: the tools take a path.
  const apps = await findApps(started).catch(() => []);
  const cwd = apps.length === 1 ? apps[0].path : started;
  const active = activeTools(await readMcpConfig(cwd));
  await createMcpServer(cwd, readGitOverview, active, await memoryInstructions(cwd)).connect(new StdioServerTransport());
}

export type Calls = Record<string, { tool: string; at: number }>; // by client name
export const callsFile = () => join(cacheDir(), "mcp-calls.json");
export const readCalls = (): Promise<Calls> => readFile(callsFile(), "utf8").then((t) => JSON.parse(t) as Calls).catch(() => ({}));

// Best effort: a lost note only makes "last call" older on the MCP screen.
let writing: Promise<unknown> = Promise.resolve();
function recordCall(client: string, tool: string) {
  writing = writing.then(async () => writeJson(callsFile(), { ...(await readCalls()), [client]: { tool, at: Date.now() } })).catch(() => {});
}

export { claudeState, connectClient, loginClaude, mcpTools, readMcpOverview, readMcpTools } from "./clients.ts";
export { AUDITS, formatSecurity, leaksOutdated, onScan, placeOf, readSecurity, reportFindings, scanAgain, scanLeaks, scanOne, scanSecurity, SEVERITIES, sourceName } from "./security.ts";
export { formatDataModel, readDataModel } from "./datamodel.ts";
export { contentTargets, findLive, linkLive } from "./payloadPlaces.ts";
export { deleteRecord, duplicateRecord, listMediaOf, readChoicesOf, readContent, readMediaOf, readRecord, readRecords, readSample, readVersions, restoreRecordVersion, saveRecord, uploadMedia } from "./content.ts";
export { deleteMedia, readLibrary, readMediaFile, readUsage, saveMediaAlt } from "./media.ts";
export { createDraft, formatBlog, formatPost, listMedia, readBlog, readChoices, readMedia, readPost, readTemplates, saveAlt, savePost } from "./blog.ts";
export { applyStaging, deployToStaging, planStaging, type StagingChoice, type StagingPlan, type StagingStep } from "./staging.ts";
export { folderOf, readSteps, renderSkill, saveSteps, templateSteps } from "./skills.ts";
export { addEnvironment, finishMove, formatHosting, KINDS, kindLabel, markMoveStep, MOVE_STEPS, moveDns, readHosting, readHosts, readMove, removeEnvironment, startMove, stopMove, TARGETS, targetLabel } from "./hosting.ts";
export { ciYaml, readCi, writeCi } from "./ci.ts";
export { formatWorkflow, readWorkflow, runChecks, runChecksOnce, startFeature, STEPS, stepLabel, syncAgents } from "./workflow.ts";
export { connectVisitors, disconnectVisitors, formatVisitors, providerLabel, readVisitors } from "./visitors.ts";
export { formatDomains, isStale, readDomains, refreshDomains, setDomain } from "./domains.ts";
export { aiUsed } from "./aiUsage.ts";
export { bingLine, cleanQuestions, cleanSites, currentReport, formatFindability, isFindStale, MAX_QUESTIONS, MAX_SITES, readBing, readFindability, readFindabilityReports, refreshFindability, setKeyword, setQuestions, setSites, sitesOf, sourcesOf, testAi } from "./findability.ts";
export { addRecipe, formatPackages, installRecipe, projectRecipes, readPackages, RECIPES, retryExec } from "./packages.ts";
export { startPackageFix } from "./packageFix.ts";
export { readBranchScan, scanBranch } from "./branchScan.ts";
export { addTask, formatTasks, readTasks, reportTask, shownTasks, stopTask, taskPrompt } from "./tasks.ts";
export { mergeTask, readPull } from "./mergeTask.ts";
export { checkMerges } from "./checkMerged.ts";
export { readLive, readPlaces } from "./places.ts";
export { projectChecks } from "./projectChecks.ts";
export { syncPulls } from "./mergedTasks.ts";
export { readMcpConfig, setDefaultProfile, setTool, updateMcpConfig, writeMcpConfig, PROFILES } from "./tools.ts";
