import { describe, expect, it } from "vitest";
import { matchShortcut, shortcutLabel } from "./shortcuts.ts";

const ev = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });

describe("matchShortcut", () => {
  it("uses ⌘ on macOS and Ctrl elsewhere", () => {
    expect(matchShortcut(ev("k", { metaKey: true }), true)).toBe("search");
    expect(matchShortcut(ev("k", { ctrlKey: true }), true)).toBeUndefined();
    expect(matchShortcut(ev("k", { ctrlKey: true }), false)).toBe("search");
    expect(matchShortcut(ev("k", { metaKey: true }), false)).toBeUndefined();
  });
  it("needs shift exactly when the shortcut has it", () => {
    expect(matchShortcut(ev("C", { metaKey: true, shiftKey: true }), true)).toBe("claude");
    expect(matchShortcut(ev("c", { metaKey: true }), true)).toBeUndefined(); // ⌘C stays copy
    expect(matchShortcut(ev("P", { metaKey: true, shiftKey: true }), true)).toBeUndefined();
  });
  it("ignores plain keys and Alt", () => {
    expect(matchShortcut(ev("k"), true)).toBeUndefined();
    expect(matchShortcut(ev(",", { metaKey: true, altKey: true }), true)).toBeUndefined();
    expect(matchShortcut(ev(",", { metaKey: true }), true)).toBe("settings");
  });
});

describe("shortcutLabel", () => {
  it("writes the keys per platform", () => {
    expect(shortcutLabel("claude", true)).toBe("⌘⇧C");
    expect(shortcutLabel("claude", false)).toBe("Ctrl+Shift+C");
    expect(shortcutLabel("settings", true)).toBe("⌘,");
  });
});
