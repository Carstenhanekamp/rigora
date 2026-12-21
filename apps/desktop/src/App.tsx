import type { AppFolder, ComponentInfo, GitOverview, IndexStatus, Issue, Memory, Project } from "@rigora/protocol";
import { Button, Dialog, Palette, Panel, PanelSkeleton, PanelState, Sidebar, TopBar, type NavItem } from "@rigora/ui";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { groupNav } from "./nav.ts";
import { startNotices } from "./notifications.ts";
import { addRecent, loadRecent } from "./recent.ts";
import { filterPalette, paletteItems } from "./palette.ts";
import { applyAppearance, loadSettings, saveSettings } from "./appSettings.ts";
import { openFile, openUrl } from "./editor.ts";
import { parseMenu } from "./menu.ts";
import { isMac, matchShortcut, shortcutLabel, type ShortcutId } from "./shortcuts.ts";
import { runningText, useRunning } from "./running.ts";
import { snapshotOf, useTraySync } from "./tray.ts";
import { call, on } from "./sidecar.ts";
import { keysOf } from "@rigora/mcp/task-prompt";
import { OpenTask, progress, TaskNews, tellRunOptions, useTasks } from "./Tasks.tsx";
import { ComponentsPage, type ComponentsLoad } from "./Components.tsx";
import { BlogPage } from "./Blog.tsx";
import { ContentPage } from "./Content.tsx";
import { MediaPage } from "./Media.tsx";
import { DatabasePage } from "./Database.tsx";
import { DomainsPage } from "./Domains.tsx";
import { FindabilityPage } from "./Findability.tsx";
import { FixPage } from "./Fix.tsx";
import { WorkflowsPage } from "./Workflows.tsx";
import { HostingPage } from "./Hosting.tsx";
import { VisitorsPage } from "./Visitors.tsx";
import { SecurityPage } from "./Security.tsx";
import { ago, GitPage, type GitLoad } from "./Git.tsx";
import { IssuesPage, type IssuesLoad } from "./Issues.tsx";
import { McpPage } from "./Mcp.tsx";
import { MemoryPage, type Drafts, type MemoryLoad } from "./Memory.tsx";
import { WorkflowEditPage, type WorkflowDraft } from "./WorkflowEdit.tsx";
import { Onboarding, type Step } from "./Onboarding.tsx";
import { OverviewPage } from "./Overview.tsx";
import { PackagesPage } from "./Packages.tsx";
import { REPO, SettingsPage, type SectionId } from "./Settings.tsx";
import { StructurePage } from "./Structure.tsx";

export type State =
  | { status: "none" }
  | { status: "loading"; path: string }
  | { status: "ready"; project: Project }
  | { status: "error"; path: string; message: string };

const navItems: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="5.5" height="5.5" rx="1.5" />
        <rect x="11.5" y="3" width="5.5" height="5.5" rx="1.5" />
        <rect x="3" y="11.5" width="5.5" height="5.5" rx="1.5" />
        <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.5" />
      </svg>
    ),
  },
  {
    id: "issues",
    label: "Issues",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 3.2 17.4 16H2.6z" />
        <path d="M10 8v3.4M10 13.6v.1" />
      </svg>
    ),
  },
  {
    id: "structure",
    label: "Structure",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="5" cy="10" r="2" />
        <circle cx="15" cy="5" r="2" />
        <circle cx="15" cy="15" r="2" />
        <path d="m6.8 9 6.4-3M6.8 11l6.4 3" />
      </svg>
    ),
  },
  {
    id: "components",
    label: "Components",
    countTone: "warning",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 2.5 17.5 6.5 10 10.5 2.5 6.5z" />
        <path d="m2.5 10 7.5 4 7.5-4" />
        <path d="m2.5 13.5 7.5 4 7.5-4" />
      </svg>
    ),
  },
  {
    id: "database",
    label: "Database",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="10" cy="5" rx="6" ry="2.5" />
        <path d="M4 5v10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V5M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5" />
      </svg>
    ),
  },
  {
    id: "memory",
    label: "Memory",
    countTone: "neutral", // new notes in the inbox are not a problem
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 3.5h9.5a2 2 0 0 1 2 2V17H6a2 2 0 0 1-2-2z" />
        <path d="M4 15a2 2 0 0 1 2-2h9.5" />
      </svg>
    ),
  },
  {
    id: "workflows",
    label: "Workflows",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 5.5h9M7 10h9M7 14.5h9" />
        <path d="m3 5.5.8.8L5.2 5M3 10l.8.8L5.2 9.5M3 14.5l.8.8L5.2 14" />
      </svg>
    ),
  },
  {
    id: "git",
    label: "Git and environments",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="5.5" cy="4.5" r="2" />
        <circle cx="5.5" cy="15.5" r="2" />
        <circle cx="14.5" cy="7.5" r="2" />
        <path d="M5.5 6.5v7M14.5 9.5c0 3-3 3.5-8 4.4" />
      </svg>
    ),
  },
  {
    id: "hosting",
    label: "Hosting",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2.5" y="3" width="15" height="6" rx="1.5" />
        <rect x="2.5" y="11" width="15" height="6" rx="1.5" />
        <path d="M5.5 6h.5M5.5 14h.5" />
      </svg>
    ),
  },
  {
    id: "domains",
    label: "Domains",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="10" cy="10" r="7.5" />
        <path d="M2.5 10h15M10 2.5c2.2 2.1 3.3 4.6 3.3 7.5s-1.1 5.4-3.3 7.5c-2.2-2.1-3.3-4.6-3.3-7.5S7.8 4.6 10 2.5z" />
      </svg>
    ),
  },
  {
    id: "findability",
    label: "Findability",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="8.5" cy="8.5" r="5" />
        <path d="m12.2 12.2 4.8 4.8" />
      </svg>
    ),
  },
  {
    id: "security",
    label: "Security",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 2.5 16 5v4.8c0 3.6-2.5 6.3-6 7.7-3.5-1.4-6-4.1-6-7.7V5z" />
      </svg>
    ),
  },
  {
    id: "blog",
    label: "Blog",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13.5 3.5 16.5 6.5 8 15H5v-3z" />
        <path d="M11.5 5.5l3 3M4 17.5h12" />
      </svg>
    ),
  },
  {
    id: "content",
    label: "Content",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3.5" width="14" height="13" rx="2" />
        <path d="M3 8h14M8 8v8.5" />
      </svg>
    ),
  },
  {
    id: "media",
    label: "Media",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3.5" width="14" height="13" rx="2" />
        <circle cx="7.5" cy="8" r="1.5" />
        <path d="m17 13-4-4-7.5 7.5" />
      </svg>
    ),
  },
  {
    id: "visitors",
    label: "Visitors",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 16.5h14" />
        <path d="M5.5 13V9M10 13V5M14.5 13v-6" />
      </svg>
    ),
  },
  {
    id: "packages",
    label: "Packages",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 2.5 17 6v8l-7 3.5L3 14V6z" />
        <path d="m3 6 7 3.5L17 6M10 9.5v8" />
      </svg>
    ),
  },
  {
    id: "mcp",
    label: "MCP and AI tools",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7.5 3v4M12.5 3v4M5.5 7h9v3a4.5 4.5 0 0 1-9 0zM10 14.5v3" />
      </svg>
    ),
  },
];

// The index follows the files by itself, so its age says nothing: show the last change, and after a refresh that it looked.
function indexLine(index: IndexStatus | undefined, now: number, refresh: () => void, partly: boolean) {
  if (!index) return undefined;
  if (index.state === "indexing") return { tone: "busy", text: "Updating index…" } as const;
  const press = { onPress: refresh, action: "Reindex" };
  if (index.state === "error") return { tone: "error", text: "Index failed", detail: "Click to try again", title: index.message, ...press } as const;
  const { files, indexedAt, changedAt } = index.summary;
  const detail = now - indexedAt < 10_000 ? "checked just now" : changedAt ? `changed ${ago(changedAt, now)}` : undefined;
  if (partly) return { tone: "ok", text: "Partly read", detail: "not a Next.js project", title: "Rigora reads pages, components and data only in a Next.js project. Scans, Git and domains work. Click to reindex.", ...press } as const;
  return { tone: "ok", text: "Index up to date", detail, title: `${files.toLocaleString("en-GB")} ${files === 1 ? "file" : "files"}. Click to reindex.`, ...press } as const;
}

const stack = (p: Pick<Project, "framework" | "payload">) => (p.framework === "nextjs" ? "Next.js" : "Unknown framework") + (p.payload ? " · Payload" : "");

export function App() {
  const [recent, setRecent] = useState(loadRecent);
  const [state, setState] = useState<State>({ status: "none" });
  // First run (plan 0039): no recent projects and the onboarding was never finished or skipped.
  const [onboarding, setOnboarding] = useState<Step | undefined>(() => (recent.length === 0 && !localStorage.getItem("rigora.onboarded") ? 1 : undefined));
  const [user, setUser] = useState<string>();
  const [index, setIndex] = useState<IndexStatus>();
  const opening = useRef(0);
  const looking = useRef(0);
  const [apps, setApps] = useState<AppFolder[]>([]); // several in the picked folder: the user chooses (plan 0054)
  const [now, setNow] = useState(Date.now);
  const [page, setPage] = useState("overview");
  const [components, setComponents] = useState<ComponentsLoad>({ state: "loading" });
  const [git, setGit] = useState<GitLoad>({ state: "loading" });
  const [issues, setIssues] = useState<IssuesLoad>({ state: "loading" });
  const [memory, setMemory] = useState<MemoryLoad>({ state: "loading" });
  const [drafts, setDrafts] = useState<Drafts>({}); // unsaved edits survive a page or project switch
  const [workflowDrafts, setWorkflowDrafts] = useState<Record<string, WorkflowDraft>>({});
  const [focus, setFocus] = useState<{ route: string; component: string }>();
  const [memoryFocus, setMemoryFocus] = useState<string>(); // Aanvullen on Overzicht opens that decision
  const [at, setAt] = useState<{ issue?: string; task?: string; from?: "workflows" }>({}); // the issue or task a click opened, from any screen (plan 0068)
  const [palette, setPalette] = useState<"all" | "projects">(); // ⌘K, or ⌘P for projects only (plan 0035)
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<"scan" | "deploy" | "feature">(); // a menu-bar action the page runs once it has loaded
  const [settingsAt, setSettingsAt] = useState<{ section?: SectionId; n: number }>({ n: 0 }); // n remounts the page
  const [settingsVersion, setSettingsVersion] = useState(0); // the menu changed a setting: Instellingen reads it again

  async function openProject(picked: string) {
    const look = ++looking.current;
    setState((s) => (s.status === "ready" ? s : { status: "loading", path: picked })); // an open project stays until the choice is made
    const found = await call<AppFolder[]>("project.apps", { path: picked }).catch(() => []); // project.open says what is wrong
    if (look !== looking.current) return;
    if (found.length > 1) {
      setState((s) => (s.status === "ready" ? s : { status: "none" }));
      return setApps(found);
    }
    const path = found[0]?.path ?? picked;
    const ticket = ++opening.current;
    setState({ status: "loading", path });
    setIndex(undefined);
    try {
      const project = await call<Project>("project.open", { path });
      if (ticket !== opening.current) return; // a newer open won the race
      setRecent((list) => addRecent(list.filter((r) => path === picked || r.path !== picked), { path: project.path, name: project.name }));
      setState({ status: "ready", project });
    } catch (error) {
      if (ticket === opening.current) setState({ status: "error", path, message: (error as Error).message });
    }
  }

  const refreshIndex = () => void call("index.refresh").catch((e: Error) => setIndex({ state: "error", message: e.message }));

  async function pickFolder() {
    const path = await open({ directory: true, title: "Open project", defaultPath: loadSettings().projectsDir });
    if (typeof path === "string") await openProject(path);
  }

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => on<IndexStatus>("index.changed", (status) => (setIndex(status), setNow(Date.now()))), []);
  // Branches change outside the files the index watches: a task Claude ran in its own worktree, a push from a terminal.
  useEffect(() => on("task.ended", () => fetchGit(true)), []);
  useEffect(() => on("security.changed", () => fetchIssues()), []); // leaks checked again after a lockfile changed
  useEffect(startNotices, []);

  useEffect(() => {
    tellRunOptions().catch(() => {}); // before the project opens, because that starts waiting tasks
    if (recent[0] && loadSettings().openLast) openProject(recent[0].path);
    call<{ name?: string }>("user.get").then((u) => setUser(u.name), () => {});
  }, []);

  // The nav shows the number of near-duplicates, so components are read after every index update.
  async function fetchComponents() {
    const ticket = opening.current; // drop answers for a project that is no longer open
    try {
      const list = await call<ComponentInfo[] | null>("components.get");
      if (list && ticket === opening.current) setComponents({ state: "ready", components: list });
    } catch (error) {
      if (ticket === opening.current) setComponents({ state: "error", message: (error as Error).message });
    }
  }
  // Also after every index update, for the number of failing branches; the sidecar keeps GitHub answers a minute.
  async function fetchGit(fresh = false) {
    const ticket = opening.current;
    try {
      const overview = await call<GitOverview | null>("git.get", { fresh });
      if (ticket === opening.current) setGit({ state: "ready", git: overview });
    } catch (error) {
      if (ticket === opening.current) setGit({ state: "error", message: (error as Error).message });
    }
  }
  async function fetchMemory() {
    const ticket = opening.current;
    try {
      const m = await call<Memory | null>("memory.get");
      if (m && ticket === opening.current) setMemory({ state: "ready", memory: m });
    } catch (error) {
      if (ticket === opening.current) setMemory({ state: "error", message: (error as Error).message });
    }
  }
  async function fetchIssues() {
    const ticket = opening.current;
    try {
      const list = await call<Issue[] | null>("issues.get");
      if (list && ticket === opening.current) setIssues({ state: "ready", issues: list });
    } catch (error) {
      if (ticket === opening.current) setIssues({ state: "error", message: (error as Error).message });
    }
  }
  useEffect(() => {
    if (index?.state === "ready") {
      fetchGit();
      fetchIssues();
      fetchMemory();
    } else if (index?.state === "error") setIssues({ state: "error", message: index.message });
    else if (!index) (setGit({ state: "loading" }), setIssues({ state: "loading" }), setMemory({ state: "loading" }));
  }, [index]);

  useEffect(() => {
    if (index?.state === "ready") fetchComponents();
    else if (index?.state === "error") setComponents({ state: "error", message: index.message });
    else if (!index) setComponents({ state: "loading" });
  }, [index]);

  const project = state.status === "ready" ? state.project : undefined;
  const activity = useRunning(project?.path);
  const tasks = useTasks(project);
  useEffect(() => {
    const back = () => project && fetchGit();
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [project]);
  const duplicates = components.state === "ready" ? components.components.filter((c) => c.duplicate).length : 0;
  const failing = git.state === "ready" ? (git.git?.branches.filter((b) => b.ci === "failed").length ?? 0) : 0;
  const openIssues = issues.state === "ready" ? issues.issues.filter((i) => !i.ignored) : [];
  const domainIssues = openIssues.filter((i) => i.area === "domains");
  const securityIssues = openIssues.filter((i) => i.area === "security");
  const findabilityIssues = openIssues.filter((i) => i.area === "findability");
  // security: one per finding, as on its own screen; Issues counts a package with its leaks once.
  const counts: Record<string, Partial<NavItem>> = {
    issues: { count: openIssues.length, countTone: openIssues.some((i) => i.severity === "error") ? "error" : "warning" },
    components: { count: duplicates },
    git: { count: failing },
    domains: { count: domainIssues.length, countTone: domainIssues.some((i) => i.severity === "error") ? "error" : "warning" },
    security: { count: securityIssues.flatMap(keysOf).length, countTone: securityIssues.some((i) => i.severity === "error") ? "error" : "warning" },
    findability: { count: findabilityIssues.length, countTone: findabilityIssues.some((i) => i.severity === "error") ? "error" : "warning" },
    memory: { count: memory.state === "ready" ? memory.memory.items.filter((i) => i.kind === "inbox").length : 0 },
  };
  const nav = groupNav(navItems.map((item) => ({ ...item, ...counts[item.id] })));
  const navigate = (id: string) => (setAt({}), setFocus(undefined), setMemoryFocus(undefined), setPending(undefined), setSettingsAt((s) => ({ n: s.n })), setPage(id));
  const openIssue = (key: string) => (navigate("issues"), setAt({ issue: key }));
  const openTask = (id: string) => (navigate("fix"), setAt({ task: id, ...(page === "workflows" ? { from: page } : {}) }));
  const projects = [...(project ? [{ path: project.path, name: project.name, current: true }] : []), ...recent.filter((r) => r.path !== project?.path)];

  // Bezig (plan 0051): what the sidecar runs, and the task at Claude.
  const running = !project
    ? []
    : [
        ...activity.map((a) => ({ ...a, detail: runningText(a.since, now) })),
        ...(tasks.load.state === "ready" ? tasks.load.tasks : [])
          .filter((t) => t.state === "run" || t.state === "check")
          .map((t) => ({ id: t.id, label: t.title, detail: t.state === "check" ? "checking" : progress(t), page: "issues", task: true })),
      ];
  // The same list in the macOS menu bar (plan 0066).
  useTraySync(snapshotOf(project?.name, project && tasks.load.state === "ready" ? tasks.load.tasks : [], project ? activity.map((a) => ({ label: a.label, detail: runningText(a.since, now) })) : [], now));

  // Shortcuts work everywhere in the window; Naar Claude presses the current screen's own top-bar button, also one that only copies.
  const runShortcut = (id: ShortcutId) => {
    if (id === "search" || id === "project") (setQuery(""), setPalette(id === "search" ? "all" : "projects"));
    else if (id === "settings") navigate("settings");
    else if (!document.querySelector('[role="dialog"]')) [...document.querySelectorAll<HTMLButtonElement>("main header button")].find((b) => !b.disabled && /(to claude|copy prompt)$/i.test(b.textContent?.trim() ?? ""))?.click();
  };
  // The macOS menu bar (plan 0040): each item runs the same code as its shortcut or button.
  const runMenu = (id: string) => {
    const action = parseMenu(id);
    if (!action) return;
    if (onboarding && !["theme", "docs", "report"].includes(action.kind)) return; // the onboarding steps stay in front
    if (action.kind === "shortcut") runShortcut(action.id);
    else if (action.kind === "screen") project && navigate(action.page);
    else if (action.kind === "task") project && openTask(action.id);
    else if (action.kind === "issue") project && openIssue(action.key);
    else if (action.kind === "recent") action.path !== project?.path && openProject(action.path);
    else if (action.kind === "open") setOnboarding(2); // like Project toevoegen… in the sidebar
    else if (action.kind === "feature") project && (navigate("workflows"), setPending("feature"));
    else if (action.kind === "editor") project && void openFile(project.path, "").catch(console.error); // the folder, like Open in editor on Overzicht
    else if (action.kind === "reindex") project && refreshIndex();
    else if (action.kind === "scan" || action.kind === "deploy") project && (navigate(action.kind === "scan" ? "security" : "hosting"), setPending(action.kind));
    else if (action.kind === "docs") void openUrl(`${REPO}/tree/main/docs`).catch(console.error);
    else if (action.kind === "report") void openUrl(`${REPO}/issues/new`).catch(console.error);
    else if (action.kind === "shortcuts") (navigate("settings"), setSettingsAt((s) => ({ section: "shortcuts", n: s.n + 1 })));
    else if (action.kind === "theme") {
      const next = { ...loadSettings(), theme: action.theme }; // the same setting as Instellingen › Weergave
      saveSettings(next);
      applyAppearance(next);
      setSettingsVersion((v) => v + 1); // an open Instellingen shows the new value, without losing what is typed there
    }
  };
  const handlers = useRef({ runShortcut, runMenu });
  handlers.current = { runShortcut, runMenu };

  // On macOS the menu bar owns these keys as accelerators, so the JS handler stays off there and nothing fires twice.
  useEffect(() => {
    if (isMac) return;
    const onKey = (e: KeyboardEvent) => {
      const id = matchShortcut(e);
      if (!id) return;
      e.preventDefault();
      handlers.current.runShortcut(id);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  useEffect(() => {
    const off = listen<string>("menu", (e) => handlers.current.runMenu(e.payload));
    return () => void off.then((f) => f());
  }, []);
  // Grey out the project items and fill Recente projecten (a no-op on Windows and Linux).
  useEffect(() => {
    invoke("menu_state", { project: !!project, recent: recent.filter((r) => r.path !== project?.path).map((r) => [r.path, r.name]) }).catch(console.error);
  }, [project, recent]);

  const pickResult = (id: string) => {
    setPalette(undefined);
    const [kind, rest] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
    if (kind === "action") void pickFolder(); // the only action: Project openen…
    else if (kind === "screen") navigate(rest);
    else if (kind === "project") rest !== project?.path && openProject(rest);
    else if (kind === "route") (setFocus({ route: rest, component: "" }), setPage("structure"));
    else if (kind === "issue") openIssue(rest);
    else if (kind === "component") {
      const c = components.state === "ready" ? components.components.find((x) => `${x.file}#${x.name}` === rest) : undefined;
      if (c?.usedIn[0]) (setFocus({ route: c.usedIn[0], component: rest }), setPage("structure"));
      else navigate("components");
    }
  };
  const sources = palette === "all" && {
    screens: [...(project ? navItems : []), { id: "settings", label: "Settings" }],
    components: components.state === "ready" ? components.components : [],
    issues: issues.state === "ready" ? issues.issues : [],
  };
  const results = palette
    ? filterPalette([...paletteItems({ screens: [], ...sources, projects }), { id: "action:open", group: "Projects", label: "Open project…" }], query, palette === "all" ? 6 : 20)
    : [];

  const chooseApp = (
    <Dialog title="Which app do you want to open?" isOpen={apps.length > 0} onClose={() => setApps([])}>
      <ul className="m-0 mt-3 list-none border-t border-line p-0">
        {apps.map((a) => (
          <li key={a.path} className="border-b border-line">
            <button
              type="button"
              onClick={() => (setApps([]), void openProject(a.path))}
              className="flex min-h-12 w-full items-center gap-3 rounded-(--radius-sm) px-2 py-1.5 text-left outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent-4"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{a.name}</span>
                <span className="block truncate font-(family-name:--font-mono) text-(length:--text-sm) text-fg-2">{a.folder}</span>
              </span>
              <span className="shrink-0 text-(length:--text-sm) text-fg-2">{stack({ framework: "nextjs", payload: a.payload })}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-end">
        <Button onPress={() => setApps([])}>Cancel</Button>
      </div>
    </Dialog>
  );

  if (onboarding)
    return (
      <>
        {chooseApp}
        <Onboarding start={onboarding} state={state} index={index} onOpen={openProject} onDone={() => (localStorage.setItem("rigora.onboarded", "1"), setOnboarding(undefined), navigate("overview"))} />
      </>
    );

  return (
    <OpenTask value={openTask}>
    <div className="flex h-full gap-4 overflow-hidden p-3">
      {chooseApp}
      <TaskNews load={tasks.load} />
      <Sidebar
        project={project && { name: project.name, detail: stack(project) }}
        recent={projects}
        onOpenProject={() => setOnboarding(2)}
        onSwitchProject={openProject}
        nav={nav}
        active={page === "workflow-edit" ? "workflows" : page === "fix" ? (at.from ?? "issues") : page}
        onNavigate={navigate}
        user={user}
        onSettings={() => navigate("settings")}
        running={running.map((r) => ({ ...r, onPress: () => ("task" in r ? openTask(r.id) : navigate(r.page)) }))}
        status={project ? indexLine(index, now, refreshIndex, project.framework !== "nextjs") : undefined}
        search={{ onPress: () => (setQuery(""), setPalette("all")), shortcut: shortcutLabel("search") }}
      />
      <Palette
        isOpen={!!palette}
        onClose={() => setPalette(undefined)}
        label={palette === "projects" ? "Search for a project" : "Search"}
        query={query}
        onQueryChange={setQuery}
        items={results}
        onPick={(item) => pickResult(item.id)}
      />
      {/* Only the work area scrolls; relative keeps absolute (sr-only) text inside it, so the window itself never scrolls the sidebar away. */}
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto pr-2 pb-2">
        {page === "settings" ? (
          <SettingsPage key={settingsAt.n} section={settingsAt.section} version={settingsVersion} onOpenMcp={project && (() => navigate("mcp"))} />
        ) : project && page === "structure" ? (
          <StructurePage key={`${project.path}|${focus?.route}|${focus?.component}`} project={project} index={index} focus={focus} />
        ) : project && page === "git" ? (
          <GitPage
            key={project.path}
            project={project}
            load={git}
            onRetry={() => fetchGit(true)}
            onFetch={async () => {
              const failed = await call("git.fetch").then(() => undefined, (e: Error) => e); // offline: show what is known locally, then say so
              await Promise.all([fetchGit(true), fetchIssues()]);
              if (failed) throw failed;
            }}
          />
        ) : project && page === "issues" ? (
          <IssuesPage
            key={project.path}
            project={project}
            load={issues}
            components={components.state === "ready" ? components.components : []}
            focus={at.issue}
            onRetry={fetchIssues}
            onIgnore={async (key, ignored, reason) => {
              await call("issues.ignore", { key, ignored, reason });
              await fetchIssues();
            }}
            onOpenArea={navigate}
          />
        ) : project && page === "fix" && at.task ? (
          <FixPage key={`${project.path}|${at.task}`} project={project} id={at.task} from={at.from ? "Workflows" : "Issues"} git={git} issues={issues.state === "ready" ? issues.issues : []} onBack={() => navigate(at.from ?? "issues")} onChange={() => (fetchGit(true), fetchIssues(), refreshIndex())} />
        ) : project && page === "memory" ? (
          <MemoryPage key={project.path} project={project} load={memory} git={git} drafts={drafts} setDrafts={setDrafts} focus={memoryFocus} onRetry={fetchMemory} onChange={(m) => (setMemory({ state: "ready", memory: m }), fetchIssues())} />
        ) : project && page === "database" ? (
          <DatabasePage key={project.path} project={project} index={index} git={git} onLogin={() => navigate("content")} />
        ) : project && page === "workflows" ? (
          <WorkflowsPage key={project.path} project={project} onEdit={() => setPage("workflow-edit")} onChange={() => (fetchGit(true), fetchMemory())} requested={pending === "feature" ? () => setPending(undefined) : undefined} />
        ) : project && page === "workflow-edit" ? (
          <WorkflowEditPage
            key={project.path}
            project={project}
            draft={workflowDrafts[project.path]}
            setDraft={(d) => setWorkflowDrafts(({ [project.path]: _, ...rest }) => (d ? { ...rest, [project.path]: d } : rest))}
            onDone={() => setPage("workflows")}
          />
        ) : project && page === "security" ? (
          <SecurityPage key={project.path} project={project} issues={issues.state === "ready" ? issues.issues : []} onChange={fetchIssues} onOpenIssue={openIssue} requested={pending === "scan" ? () => setPending(undefined) : undefined} />
        ) : project && page === "hosting" ? (
          <HostingPage key={project.path} project={project} requested={pending === "deploy" ? () => setPending(undefined) : undefined} />
        ) : project && page === "domains" ? (
          <DomainsPage key={project.path} project={project} onChange={fetchIssues} />
        ) : project && page === "blog" ? (
          <BlogPage key={project.path} project={project} index={index} onContent={() => navigate("content")} />
        ) : project && page === "content" ? (
          <ContentPage key={project.path} project={project} index={index} />
        ) : project && page === "media" ? (
          <MediaPage key={project.path} project={project} index={index} />
        ) : project && page === "findability" ? (
          <FindabilityPage key={project.path} project={project} onChange={fetchIssues} onNavigate={navigate} />
        ) : project && page === "visitors" ? (
          <VisitorsPage key={project.path} project={project} />
        ) : project && page === "packages" ? (
          <PackagesPage key={project.path} project={project} />
        ) : project && page === "mcp" ? (
          <McpPage key={project.path} project={project} onNavigate={navigate} />
        ) : project && page === "overview" ? (
          <OverviewPage key={project.path} project={project} index={index} git={git} issues={issues} decisions={memory.state === "ready" ? memory.memory.items.filter((i) => i.kind === "decision") : undefined} onOpenIssues={() => navigate("issues")} onOpenIssue={openIssue} onOpenMemory={(id) => (navigate("memory"), setMemoryFocus(id))} />
        ) : project && page === "components" ? (
          <ComponentsPage
            key={project.path}
            project={project}
            load={components}
            onRetry={fetchComponents}
            onShowInGraph={(route, component) => (setFocus({ route, component }), setPage("structure"))}
          />
        ) : (
          <>
          <TopBar crumbs={["Overview"]} />
          <Panel title="Project">
            {state.status === "none" && (
              <PanelState title="No project open yet" text="Open the folder of your web app to start.">
                <Button variant="primary" onPress={pickFolder}>
                  Open project
                </Button>
              </PanelState>
            )}
            {state.status === "loading" && <PanelSkeleton />}
            {state.status === "error" && (
              <PanelState error title="Could not open the project" text={state.message}>
                <Button onPress={() => openProject(state.path)}>Try again</Button>
                <Button variant="primary" onPress={pickFolder}>
                  Choose another folder
                </Button>
              </PanelState>
            )}
          </Panel>
          </>
        )}
      </main>
    </div>
    </OpenTask>
  );
}
