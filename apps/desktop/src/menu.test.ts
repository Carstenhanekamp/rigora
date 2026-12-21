import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMenu } from "./menu.ts";

describe("parseMenu", () => {
  it("maps the shortcut items to the existing shortcut actions", () => {
    expect(parseMenu("search")).toEqual({ kind: "shortcut", id: "search" });
    expect(parseMenu("project")).toEqual({ kind: "shortcut", id: "project" });
    expect(parseMenu("claude")).toEqual({ kind: "shortcut", id: "claude" });
    expect(parseMenu("settings")).toEqual({ kind: "shortcut", id: "settings" });
  });
  it("reads screens, themes and recent projects", () => {
    expect(parseMenu("screen:git")).toEqual({ kind: "screen", page: "git" });
    expect(parseMenu("theme:system")).toEqual({ kind: "theme", theme: "system" });
    expect(parseMenu("recent:/Users/a/site")).toEqual({ kind: "recent", path: "/Users/a/site" });
    expect(parseMenu("recent:C:\\sites\\a")).toEqual({ kind: "recent", path: "C:\\sites\\a" });
    expect(parseMenu("task:tabc123")).toEqual({ kind: "task", id: "tabc123" });
    expect(parseMenu("issue:git:ci-failed:main:abc1234")).toEqual({ kind: "issue", key: "git:ci-failed:main:abc1234" });
    expect(parseMenu("scan")).toEqual({ kind: "scan" });
    expect(parseMenu("feature")).toEqual({ kind: "feature" });
    expect(parseMenu("editor")).toEqual({ kind: "editor" });
  });
  it("ignores anything else", () => {
    for (const id of ["", "screen:settings", "screen:", "theme:blue", "recent:", "task:", "issue:", "copy", "quit", "scan:now", "open:x"]) expect(parseMenu(id)).toBeUndefined();
  });
  it("knows every id the Rust menu sends", () => {
    const rust = readFileSync(new URL("../src-tauri/src/menu.rs", import.meta.url), "utf8");
    const ids = [...rust.matchAll(/item\("([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(15);
    for (const id of ids) expect(parseMenu(id), id).toBeDefined();
  });
});
