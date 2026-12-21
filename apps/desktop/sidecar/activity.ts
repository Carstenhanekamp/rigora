import type { Activity } from "@rigora/protocol";

// What runs now (plan 0051), per project, for the Bezig card and for a page the user comes back to.
type Running = Activity & { root: string };
const running = new Set<Running>();
let changed: (root: string, failed?: { id: string; message: string }) => void = () => {};
export const onActivity = (listener: typeof changed) => void (changed = listener);

// Two of the same (a lockfile rescan during Scan nu) are one row, since the first began.
export const activityOf = (root?: string): Activity[] => {
  const rows = new Map<string, Activity>();
  for (const { root: r, ...a } of running) if (r === root && !rows.has(a.id)) rows.set(a.id, a);
  return [...rows.values()];
};

// Returns the function that ends it. Shows after half a second, so quick actions do not flash.
export function begin(root: string, a: Omit<Activity, "since">): (error?: Error) => void {
  const item: Running = { ...a, root, since: Date.now() };
  const timer = setTimeout(() => (running.add(item), changed(root)), 500);
  return (error) => {
    clearTimeout(timer);
    if (running.delete(item)) changed(root, error && { id: a.id, message: error.message });
  };
}

// Calls that take long, by method: their row and the page it opens.
export const LONG: Record<string, Omit<Activity, "id" | "since">> = {
  "findability.check": { label: "Crawling the site", page: "findability" },
  "findability.aitest": { label: "AI test", page: "findability" },
  "domains.check": { label: "Checking domains", page: "domains" },
  "workflow.run": { label: "Running checks", page: "workflows" },
  "security.setup": { label: "Installing scanners", page: "security" },
  "security.install": { label: "Installing scanner", page: "security" },
  "packages.install": { label: "Installing package", page: "packages" },
  "packages.retry": { label: "Installing package", page: "packages" },
  "git.fetch": { label: "Fetching from GitHub", page: "git" },
  "git.update": { label: "Updating your folder", page: "git" },
  "tasks.merge": { label: "Merging", page: "issues" },
  "staging.apply": { label: "Setting up staging", page: "hosting" },
  "staging.deploy": { label: "Deploying to staging", page: "hosting" },
  "mcp.login": { label: "Signing in to Claude Code", page: "mcp" },
};

// The same long call with the same parameters runs once; a second one waits for the first one's answer.
const calls = new Map<string, Promise<unknown>>();
export function once(root: string, method: string, params: unknown, run: () => Promise<unknown>): Promise<unknown> {
  // A crawl counts per site: the one the page starts by itself must not run next to the one with speed the user started.
  const key = JSON.stringify([root, method, method === "findability.check" ? ((params as { site?: string })?.site ?? null) : params]);
  const known = method !== "mcp.login" && calls.get(key); // a closed browser tab leaves the old sign-in waiting: a click opens a new one
  if (known) return known;
  const end = begin(root, { id: method, ...LONG[method] });
  const done = (error?: Error) => (calls.delete(key), end(error));
  const call = run().then(
    (result) => (done(), result),
    (error: Error) => {
      done(error);
      throw error;
    },
  );
  calls.set(key, call);
  return call;
}
