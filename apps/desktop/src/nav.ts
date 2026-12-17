import type { NavItem, NavSection } from "@rigora/ui";

// Section headings and order from the Main board. A new page goes in by adding its id here.
const sections: { label: string; ids: string[] }[] = [
  { label: "Project", ids: ["overview", "issues", "structure", "components", "database", "memory"] },
  { label: "Bouwen en uitrollen", ids: ["workflows", "git", "hosting", "domains", "security"] },
  { label: "Groei en content", ids: ["findability", "visitors", "blog", "content", "media", "packages"] }, // Vindbaarheid, Bezoekers, Blog, Content, Media, Pakketten
  { label: "AI en koppelingen", ids: ["mcp"] },
];

// Puts the items in their sections in board order. Empty sections are left out; an item
// with no section lands in a last group without a heading, so a new page never disappears.
export function groupNav(items: NavItem[]): NavSection[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const grouped: NavSection[] = sections.map((s) => ({ label: s.label, items: s.ids.flatMap((id) => byId.get(id) ?? []) }));
  const placed = new Set(sections.flatMap((s) => s.ids));
  grouped.push({ items: items.filter((item) => !placed.has(item.id)) });
  return grouped.filter((s) => s.items.length > 0);
}
