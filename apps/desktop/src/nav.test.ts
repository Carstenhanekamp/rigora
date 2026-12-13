import { describe, expect, it } from "vitest";
import { groupNav } from "./nav.ts";

const item = (id: string) => ({ id, label: id, icon: null });

describe("groupNav", () => {
  it("puts items in board order, skips empty sections and keeps unknown items", () => {
    const groups = groupNav(["mcp", "security", "new-page", "issues", "overview"].map(item));
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Project", ["overview", "issues"]],
      ["Bouwen en uitrollen", ["security"]],
      ["AI en koppelingen", ["mcp"]],
      [undefined, ["new-page"]],
    ]);
  });
});
