// App-wide shortcuts (plan 0035, board Instellingen › Sneltoetsen). ⌘ on macOS, Ctrl on Windows and Linux.
// A new shortcut goes in here; App.tsx handles its id and the Sneltoetsen section lists it.
export type ShortcutId = "search" | "project" | "claude" | "settings";

export interface Shortcut {
  id: ShortcutId;
  label: string;
  key: string; // KeyboardEvent.key, lower case
  shift?: boolean;
}

export const SHORTCUTS: Shortcut[] = [
  { id: "search", label: "Search", key: "k" },
  { id: "project", label: "Switch project", key: "p" },
  { id: "claude", label: "Copy for your agent", key: "c", shift: true },
  { id: "settings", label: "Settings", key: "," },
];

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

type Keys = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

export function matchShortcut(e: Keys, mac = isMac): ShortcutId | undefined {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey) return undefined;
  return SHORTCUTS.find((s) => s.key === e.key.toLowerCase() && !!s.shift === e.shiftKey)?.id;
}

export function shortcutLabel(id: ShortcutId, mac = isMac): string {
  const s = SHORTCUTS.find((x) => x.id === id)!;
  const key = s.key.toUpperCase();
  return mac ? `⌘${s.shift ? "⇧" : ""}${key}` : `Ctrl+${s.shift ? "Shift+" : ""}${key}`;
}
