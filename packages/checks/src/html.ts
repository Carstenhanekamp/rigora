// What the rules need from a page's HTML. shortcut: a regex scan, not a full parser; it reads well-formed
// pages as Next.js serves them. Upgrade to a parser when real pages give wrong results.

export interface PageFacts {
  title?: string;
  description?: string;
  robots?: string; // meta robots content
  canonical?: string; // absolute
  viewport: boolean;
  h1: number;
  headings: string[]; // h2 and h3 text
  images: number;
  imagesWithoutAlt: number; // alt="" counts as set: a decorative image
  internal: string[]; // paths linked from the content (main, else body without header, nav and footer)
  external: number; // links from the content to other sites
  lists: boolean;
  numbers: boolean; // digits in the content's paragraphs
  schema: string[]; // JSON-LD @types
  article?: { author: boolean; published: boolean; modified: boolean };
  insecure: number; // http:// images, scripts, styles and frames
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const codePoint = (m: string, n: number) => (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m); // &#xFFFFFFF; stays as written
export const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? codePoint(m, e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (entities[e.toLowerCase()] ?? m),
  );
// A start tag's attributes, with ">" allowed inside quotes.
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;
export const sameHost = (a: string, b: string) => a.toLowerCase().replace(/^www\./, "") === b.toLowerCase().replace(/^www\./, "");
const text = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

export function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.replace(/^<[\w-]+/, "").replace(/\/?>$/, "").matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}
const tags = (html: string, name: string) => [...html.matchAll(new RegExp(`<${name}\\b${ATTRS}>`, "gi"))].map((m) => attrs(m[0]));
const inner = (html: string, name: string) => [...html.matchAll(new RegExp(`<${name}\\b${ATTRS}>([\\s\\S]*?)</${name}>`, "gi"))].map((m) => m[1]);

const ARTICLE = ["Article", "BlogPosting", "NewsArticle", "TechArticle"];

function jsonLd(scripts: string[]) {
  const types: string[] = [];
  let article: PageFacts["article"];
  const walk = (node: any) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const t = [node["@type"]].flat().filter((x): x is string => typeof x === "string");
    types.push(...t);
    if (t.some((x) => ARTICLE.includes(x))) article = { author: !!node.author, published: !!node.datePublished, modified: !!node.dateModified };
    walk(node["@graph"]);
  };
  for (const s of scripts)
    try {
      walk(JSON.parse(s));
    } catch {} // broken JSON-LD counts as none
  return { types: [...new Set(types)], article };
}

export function scanHtml(html: string, url: string): PageFacts {
  const clean = html.replace(/<!--[\s\S]*?-->/g, "");
  const ld = [...clean.matchAll(new RegExp(`(<script\\b${ATTRS}>)([\\s\\S]*?)</script>`, "gi"))].filter((m) => /application\/ld\+json/i.test(attrs(m[1]).type ?? "")).map((m) => m[2]);
  const doc = clean.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, "");
  const head = /<head\b[\s\S]*?<\/head>/i.exec(doc)?.[0] ?? doc;
  const meta = (key: string) => tags(head, "meta").find((m) => (m.name ?? m.property)?.toLowerCase() === key)?.content;
  const base = new URL(url);
  const canonicalHref = tags(head, "link").find((l) => l.rel?.toLowerCase().split(/\s+/).includes("canonical"))?.href;
  const content = inner(doc, "main")[0] ?? (inner(doc, "body")[0] ?? doc).replace(/<(header|nav|footer)\b[\s\S]*?<\/\1>/gi, "");
  const internal: string[] = [];
  let external = 0;
  for (const a of tags(content, "a")) {
    if (!a.href || /^(#|mailto:|tel:|javascript:)/i.test(a.href)) continue;
    const to = URL.canParse(a.href, url) ? new URL(a.href, base) : undefined;
    if (!to || !/^https?:$/.test(to.protocol)) continue;
    if (sameHost(to.hostname, base.hostname)) internal.push(to.pathname.replace(/(.)\/$/, "$1"));
    else external++;
  }
  const images = tags(doc, "img");
  const { types, article } = jsonLd(ld);
  const resources = [...tags(doc, "img").map((t) => t.src), ...tags(html, "script").map((t) => t.src), ...tags(doc, "iframe").map((t) => t.src), ...tags(head, "link").filter((l) => /stylesheet/i.test(l.rel ?? "")).map((l) => l.href)];
  const published = !!(meta("article:published_time") || /<time\b/i.test(content));
  const author = !!(meta("author") || meta("article:author"));
  return {
    title: inner(head, "title").map(text)[0] || undefined,
    description: meta("description")?.trim() || undefined,
    robots: meta("robots"),
    canonical: canonicalHref && URL.canParse(canonicalHref, url) ? new URL(canonicalHref, base).href : undefined,
    viewport: !!meta("viewport"),
    h1: inner(doc, "h1").length,
    headings: [...doc.matchAll(new RegExp(`<h([23])\\b${ATTRS}>([\\s\\S]*?)</h\\1>`, "gi"))].map((m) => text(m[2])),
    images: images.length,
    imagesWithoutAlt: images.filter((i) => !("alt" in i)).length,
    internal,
    external,
    lists: /<(ul|ol)\b/i.test(content),
    numbers: inner(content, "p").some((p) => /\d/.test(text(p))),
    schema: types,
    article: article ? { ...article, author: article.author || author, published: article.published || published } : meta("og:type") === "article" ? { author, published, modified: false } : undefined,
    insecure: base.protocol === "https:" ? resources.filter((r) => r?.startsWith("http://")).length : 0,
  };
}
