import { RESUME, RUN_DEFAULTS, runOptionsOf, type Resume, type RunOptions } from "@rigora/mcp/task-prompt";
import type { McpProfile } from "@rigora/protocol";

// Settings of the app on this computer (plan 0035), in the webview's storage like the recent projects.
// Project settings live in .rigora/config.json; keys in the OS keychain.
export type Theme = "light" | "dark" | "system";

export interface AppSettings extends RunOptions {
  theme: Theme;
  reduceMotion?: boolean; // unset: follow the OS
  projectsDir?: string; // where Project openen starts
  openLast: boolean; // open the last project at start
  resume: Resume; // where Verder in Claude Code goes
  profile: McpProfile; // for projects without a profile of their own
  aiLimit: number; // requests of the AI test questions per month (decision 0077)
}

const key = "rigora.settings";
export const DEFAULTS: AppSettings = { theme: "light", openLast: true, profile: "build", resume: "desktop", aiLimit: 200, ...RUN_DEFAULTS };
export const MAX_AI_LIMIT = 10_000;
export const isAiLimit = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_AI_LIMIT;

export function parseSettings(raw: string | null): AppSettings {
  let v: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw ?? "{}");
    if (parsed && typeof parsed === "object") v = parsed;
  } catch {}
  return {
    theme: ["light", "dark", "system"].includes(v.theme as string) ? (v.theme as Theme) : DEFAULTS.theme,
    ...(typeof v.reduceMotion === "boolean" && { reduceMotion: v.reduceMotion }),
    ...(typeof v.projectsDir === "string" && v.projectsDir && { projectsDir: v.projectsDir }),
    openLast: typeof v.openLast === "boolean" ? v.openLast : DEFAULTS.openLast,
    profile: ["design", "build", "ship"].includes(v.profile as string) ? (v.profile as McpProfile) : DEFAULTS.profile,
    resume: RESUME.find((r) => r === v.resume) ?? DEFAULTS.resume,
    aiLimit: isAiLimit(v.aiLimit) ? v.aiLimit : DEFAULTS.aiLimit,
    ...runOptionsOf(v),
  };
}

export const loadSettings = () => parseSettings(localStorage.getItem(key));
export const saveSettings = (s: AppSettings) => localStorage.setItem(key, JSON.stringify(s));

export const resolveTheme = (theme: Theme, osDark: boolean): "light" | "dark" => (theme === "system" ? (osDark ? "dark" : "light") : theme);
export const resolveMotion = (reduceMotion: boolean | undefined, osReduce: boolean) => reduceMotion ?? osReduce;

const darkQuery = () => matchMedia("(prefers-color-scheme: dark)");
const motionQuery = () => matchMedia("(prefers-reduced-motion: reduce)");

// Sets data-theme and data-motion on <html>; tokens.css and styles.css do the rest.
export function applyAppearance(s = loadSettings()) {
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(s.theme, darkQuery().matches);
  if (resolveMotion(s.reduceMotion, motionQuery().matches)) root.dataset.motion = "reduce";
  else delete root.dataset.motion;
}

// Once at start: apply, and again when the OS switches while the app follows it.
export function watchAppearance() {
  applyAppearance();
  for (const q of [darkQuery(), motionQuery()]) q.addEventListener("change", () => applyAppearance());
}
