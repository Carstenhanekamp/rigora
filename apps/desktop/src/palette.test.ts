import { describe, expect, it } from "vitest";
import { filterPalette, paletteItems, type PaletteItem } from "./palette.ts";

const items: PaletteItem[] = [
  { id: "issue:1", group: "Issues", label: "Afbeelding zonder alt-tekst", detail: "app/blog/page.tsx" },
  { id: "screen:git", group: "Schermen", label: "Git en omgevingen" },
  { id: "route:/blog", group: "Routes", label: "/blog" },
  { id: "c:Hero", group: "Componenten", label: "BlogHero", detail: "components/BlogHero.tsx" },
  { id: "c:Card", group: "Componenten", label: "Card", detail: "components/blog/Card.tsx" },
  { id: "screen:blog", group: "Schermen", label: "Blog" },
];

const ids = (q: string, per?: number) => filterPalette(items, q, per).map((i) => i.id);

describe("filterPalette", () => {
  it("keeps group order and ranks label starts before contains before detail", () => {
    expect(ids("blog")).toEqual(["screen:blog", "route:/blog", "c:Hero", "c:Card", "issue:1"]);
  });
  it("needs every word, in label or detail", () => {
    expect(ids("card blog")).toEqual(["c:Card"]);
    expect(ids("GIT omg")).toEqual(["screen:git"]);
    expect(ids("nothing")).toEqual([]);
  });
  it("shows the first items per group for an empty query", () => {
    expect(ids("", 1)).toEqual(["screen:git", "route:/blog", "c:Hero", "issue:1"]);
  });
});

describe("paletteItems", () => {
  it("derives routes from components and skips screens and ignored issues", () => {
    const list = paletteItems({
      screens: [{ id: "git", label: "Git" }],
      projects: [{ path: "/p/a", name: "a" }],
      components: [
        { name: "Hero", file: "c/Hero.tsx", screen: false, usedIn: ["/b", "/a"] },
        { name: "Page", file: "app/page.tsx", screen: true, usedIn: ["/a"] },
      ],
      issues: [
        { key: "x", title: "Open", place: { url: "https://example.com" } },
        { key: "y", title: "Weg", ignored: true, place: {} },
      ],
    });
    expect(list.map((i) => [i.id, i.detail])).toEqual([
      ["screen:git", undefined],
      ["project:/p/a", "/p/a"],
      ["route:/a", undefined],
      ["route:/b", undefined],
      ["component:c/Hero.tsx#Hero", "c/Hero.tsx"],
      ["issue:x", "https://example.com"],
    ]);
  });
});
