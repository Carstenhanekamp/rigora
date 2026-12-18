import type { BlogCheck, BlogFields } from "@rigora/protocol";

// Page checks of a post (board Blog, "Zoekmachines en AI"), on its fields and Markdown body. No Node imports:
// the Blog screen runs these while the user types.

export function blogChecks(f: BlogFields): BlogCheck[] {
  const lines = f.body.split("\n");
  const h2 = lines.filter((l) => /^## /.test(l));
  const questions = h2.filter((l) => /\?\s*$/.test(l)).length;
  const h1 = lines.filter((l) => /^# /.test(l)).length;
  const links = [...f.body.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
  const internal = links.filter((u) => u.startsWith("/")).length;
  const external = links.filter((u) => /^https?:\/\//.test(u)).length;
  const lists = lines.some((l) => /^([-*+]|\d+[.)]) /.test(l));
  const numbers = (f.body.match(/\d+/g) ?? []).length;
  const firstParagraph = f.body.split(/\n\s*\n/).find((b) => b.trim() && !/^(#|>|[-*+] |\d+[.)] |<!--)/.test(b.trim())) ?? f.excerpt ?? "";
  const intro = firstParagraph.split(/\s+/).filter(Boolean).length;
  const title = f.title.trim().length;
  const description = (f.description || f.excerpt || "").trim().length; // Payload sites usually fall back to the excerpt
  const c = (group: BlogCheck["group"], state: BlogCheck["state"], text: string): BlogCheck => ({ group, state, text });
  return [
    c("seo", title >= 30 && title <= 60 ? "ok" : "warn", `Title ${title} characters${title > 60 ? ", cut off in Google" : title < 30 ? ", short" : ""}`),
    c("seo", !description ? "bad" : description >= 50 && description <= 155 ? "ok" : "warn", !description ? "Meta description missing" : `Meta description ${description} characters${description < 50 ? ", could be longer" : description > 155 ? ", too long" : ""}`),
    c("seo", h1 ? "bad" : "ok", h1 ? `${h1 + 1} H1 headings; the title is already the H1` : "One H1 heading"),
    c("seo", internal >= 2 ? "ok" : "warn", `${internal} ${internal === 1 ? "internal link" : "internal links"} in the text${internal < 2 ? ", at least 2" : ""}`),
    c("geo", intro && intro <= 60 ? "ok" : "warn", intro && intro <= 60 ? "Core answer in the first paragraph" : "No short answer at the top"),
    c("geo", h2.length && questions * 2 >= h2.length ? "ok" : "warn", `${questions} of ${h2.length} headings are questions`),
    c("geo", lists ? "ok" : "warn", lists ? "Lists of steps or points" : "No lists"),
    c("geo", numbers >= 3 ? "ok" : "warn", numbers >= 3 ? "Concrete numbers and time frames" : "Few concrete numbers"),
    c("geo", external ? "ok" : "warn", external ? `${external} external ${external === 1 ? "source" : "sources"}` : "No external sources"),
  ];
}

// 100 minus 18 per problem and 7 per warning, as on the board.
export const blogScore = (checks: BlogCheck[], group: BlogCheck["group"]) =>
  Math.max(0, 100 - checks.filter((k) => k.group === group).reduce((a, k) => a + (k.state === "bad" ? 18 : k.state === "warn" ? 7 : 0), 0));
