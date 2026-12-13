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
    c("seo", title >= 30 && title <= 60 ? "ok" : "warn", `Titel ${title} tekens${title > 60 ? ", wordt afgekapt in Google" : title < 30 ? ", kort" : ""}`),
    c("seo", !description ? "bad" : description >= 50 && description <= 155 ? "ok" : "warn", !description ? "Meta-description ontbreekt" : `Meta-description ${description} tekens${description < 50 ? ", mag langer" : description > 155 ? ", te lang" : ""}`),
    c("seo", h1 ? "bad" : "ok", h1 ? `${h1 + 1} H1-koppen; de titel is al de H1` : "Eén H1-kop"),
    c("seo", internal >= 2 ? "ok" : "warn", `${internal} ${internal === 1 ? "interne link" : "interne links"} in de tekst${internal < 2 ? ", minstens 2" : ""}`),
    c("geo", intro && intro <= 60 ? "ok" : "warn", intro && intro <= 60 ? "Kernantwoord in de eerste alinea" : "Geen kort antwoord bovenaan"),
    c("geo", h2.length && questions * 2 >= h2.length ? "ok" : "warn", `${questions} van ${h2.length} koppen zijn vragen`),
    c("geo", lists ? "ok" : "warn", lists ? "Lijsten met stappen of punten" : "Geen lijsten"),
    c("geo", numbers >= 3 ? "ok" : "warn", numbers >= 3 ? "Concrete cijfers en termijnen" : "Weinig concrete cijfers"),
    c("geo", external ? "ok" : "warn", external ? `${external} externe ${external === 1 ? "bron" : "bronnen"}` : "Geen externe bronnen"),
  ];
}

// 100 minus 18 per problem and 7 per warning, as on the board.
export const blogScore = (checks: BlogCheck[], group: BlogCheck["group"]) =>
  Math.max(0, 100 - checks.filter((k) => k.group === group).reduce((a, k) => a + (k.state === "bad" ? 18 : k.state === "warn" ? 7 : 0), 0));
