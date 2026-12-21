import type { Theme } from "./appSettings.ts";
import { SHORTCUTS, type ShortcutId } from "./shortcuts.ts";

// The macOS menu bar (plan 0040, src-tauri/src/menu.rs) sends one `menu` event with the clicked item's id.
// App.tsx runs the same action as the shortcut or button; an unknown id does nothing.
export type MenuAction =
  | { kind: "shortcut"; id: ShortcutId }
  | { kind: "screen"; page: string }
  | { kind: "theme"; theme: Theme }
  | { kind: "recent"; path: string }
  | { kind: "task"; id: string } // a row in the menu bar panel (plan 0068)
  | { kind: "issue"; key: string }
  | { kind: "open" | "feature" | "editor" | "reindex" | "scan" | "deploy" | "shortcuts" | "docs" | "report" };

const SCREENS = ["overview", "issues", "git", "findability"];
const THEMES: Theme[] = ["light", "dark", "system"];
const PLAIN = ["open", "feature", "editor", "reindex", "scan", "deploy", "shortcuts", "docs", "report"] as const;

export function parseMenu(id: string): MenuAction | undefined {
  const colon = id.indexOf(":");
  const [head, rest] = colon < 0 ? [id, ""] : [id.slice(0, colon), id.slice(colon + 1)];
  if (head === "screen" && SCREENS.includes(rest)) return { kind: "screen", page: rest };
  if (head === "theme" && THEMES.includes(rest as Theme)) return { kind: "theme", theme: rest as Theme };
  if (head === "recent" && rest) return { kind: "recent", path: rest };
  if (head === "task" && rest) return { kind: "task", id: rest };
  if (head === "issue" && rest) return { kind: "issue", key: rest };
  if (colon >= 0) return undefined;
  const shortcut = SHORTCUTS.find((s) => s.id === id);
  if (shortcut) return { kind: "shortcut", id: shortcut.id };
  const plain = PLAIN.find((p) => p === id);
  return plain && { kind: plain };
}
