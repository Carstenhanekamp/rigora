// Payload's rich text (Lexical JSON) as Markdown and back (plan 0023). Paragraphs, headings, quotes, flat lists,
// bold, italic, inline code and plain links become Markdown. Every other block (images, blocks, tables, code,
// nested lists, underline, strikethrough) stays untouched as a `<!-- type n -->` line. A block whose Markdown did
// not change goes back as the original node with the empty paragraphs after it, so a save only changes what the
// user edited; a rebuilt block keeps its alignment and indent, a rebuilt link its id and fields.

export type LexNode = { type: string; children?: LexNode[]; [key: string]: unknown };
export type Lexical = { root: LexNode; [key: string]: unknown };

const BOLD = 1, ITALIC = 2, CODE = 16;
const MARKS: [number, string][] = [[ITALIC, "_"], [BOLD, "**"]]; // inside out; code is innermost
const KEPT = /^<!-- (\S+) (\d+) -->$/;
const PLACEHOLDER = /(?<!\\)<!-- \S+ \d+ -->/;
const BLOCK_START = /^(#{1,6} |>|[-*+] |\d+[.)] |<!-- )/;

const escape = (s: string) => s.replace(/[\\*_`[\]]/g, "\\$&").replace(/<!--/g, "\\<!--");
const escLines = (s: string) => s.split("\n").map((l) => (BLOCK_START.test(l) ? `\\${l}` : l)).join("\n");
const isEmpty = (n: LexNode) => n.type === "paragraph" && !n.children?.length;

// undefined: the content has something Markdown here cannot hold.
function inline(nodes: LexNode[] = []): string | undefined {
  let out = "";
  for (const n of nodes) {
    if (n.type === "linebreak") out += "\n";
    else if (n.type === "text") {
      const text = String(n.text ?? "");
      const format = Number(n.format ?? 0);
      if (format & ~(BOLD | ITALIC | CODE) || n.style || (format & CODE && text.includes("`"))) return undefined;
      let s = format & CODE ? `\`${text}\`` : escape(text);
      for (const [bit, mark] of MARKS) if (format & bit) s = mark + s + mark;
      out += s;
    } else if (n.type === "link" || n.type === "autolink") {
      const f = (n.fields ?? {}) as { url?: string; newTab?: boolean; linkType?: string };
      const label = inline(n.children);
      if (label === undefined || !f.url || /[\s()]/.test(f.url) || f.newTab || (f.linkType && f.linkType !== "custom")) return undefined;
      out += `[${label}](${f.url})`;
    } else return undefined;
  }
  return out;
}

function block(n: LexNode): string | undefined {
  if (n.type === "list" && (n.listType === "bullet" || n.listType === "number") && n.children?.length) {
    const items = n.children.map((li) => (li.type === "listitem" && !li.children?.some((c) => c.type === "list") ? inline(li.children) : undefined));
    if (items.some((i) => i === undefined || !i.trim() || i.includes("\n"))) return undefined;
    const start = Number(n.start ?? 1) || 1;
    return items.map((i, k) => `${n.listType === "bullet" ? "-" : `${start + k}.`} ${escLines(i!)}`).join("\n");
  }
  const text = inline(n.children);
  if (text === undefined) return undefined;
  if (n.type === "paragraph") return text.trim() ? escLines(text) : undefined;
  if (n.type === "heading" && /^h[1-6]$/.test(String(n.tag)) && text && !text.includes("\n")) return `${"#".repeat(Number(String(n.tag)[1]))} ${escLines(text)}`;
  if (n.type === "quote" && text) return escLines(text).split("\n").map((l) => `> ${l}`).join("\n");
  return undefined;
}

const keptLine = (n: LexNode, i: number) => `<!-- ${n.type.replace(/\s/g, "")} ${i} -->`;

// Markdown of a rich text value, and the nodes kept as `<!-- type n -->` (n counts from 1). Empty paragraphs are left out.
export function toMarkdown(value: unknown): { markdown: string; kept: LexNode[] } {
  const children = ((value as Lexical | null)?.root?.children ?? []) as LexNode[];
  const kept: LexNode[] = [];
  const blocks = children.flatMap((n) => {
    const md = block(n);
    if (md !== undefined) return [md];
    if (isEmpty(n)) return [];
    kept.push(n);
    return [keptLine(n, kept.length)];
  });
  return { markdown: blocks.join("\n\n"), kept };
}

const base = { direction: "ltr", format: "", indent: 0, version: 1 };
const textNode = (text: string, format: number): LexNode => ({ type: "text", text, format, detail: 0, mode: "normal", style: "", version: 1 });

// Where `mark` closes, skipping escaped characters; -1 when it does not.
function closing(s: string, from: number, mark: string) {
  for (let j = from; j < s.length; j++) {
    if (s[j] === "\\") j++;
    else if (s.startsWith(mark, j)) return j;
  }
  return -1;
}

// links: the original link nodes per URL, so a rebuilt link keeps its id and extra fields.
function parseInline(s: string, links: Map<string, LexNode[]>, format = 0): LexNode[] {
  const out: LexNode[] = [];
  let buf = "";
  const flush = () => (buf && out.push(textNode(buf, format)), (buf = ""));
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (c === "\n") {
      flush();
      out.push({ type: "linebreak", version: 1 });
      i++;
      continue;
    }
    if (c === "`") {
      const end = s.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push(textNode(s.slice(i + 1, end), format | CODE));
        i = end + 1;
        continue;
      }
    }
    const mark = s.startsWith("**", i) ? "**" : c === "_" ? "_" : undefined;
    if (mark) {
      const end = closing(s, i + mark.length, mark);
      if (end > i + mark.length) {
        flush();
        out.push(...parseInline(s.slice(i + mark.length, end), links, format | (mark === "**" ? BOLD : ITALIC)));
        i = end + mark.length;
        continue;
      }
    }
    if (c === "[") {
      const m = /^\[((?:\\.|[^\]\\])*)\]\(([^()\s]+)\)/.exec(s.slice(i));
      if (m) {
        flush();
        const { children: _, ...old } = links.get(m[2])?.shift() ?? { type: "link", ...base, version: 3 };
        out.push({ ...old, type: "link", fields: { linkType: "custom", newTab: false, ...(old.fields as object), url: m[2] }, children: parseInline(m[1], links, format) });
        i += m[0].length;
        continue;
      }
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

type Kind = "h" | "q" | "ul" | "ol" | "kept" | "p";
const kindOf = (l: string): Kind => (/^#{1,6} /.test(l) ? "h" : l.startsWith(">") ? "q" : /^[-*+] /.test(l) ? "ul" : /^\d+[.)] /.test(l) ? "ol" : KEPT.test(l) ? "kept" : "p");

// A heading level the editor allows: the nearest one, else h1 becomes h2 (the title is the page's H1).
function headingTag(level: number, allowed?: string[]) {
  const levels = (allowed ?? []).map((t) => Number(t.slice(1))).filter((n) => n >= 1 && n <= 6);
  if (!levels.length) return `h${Math.max(2, level)}`;
  return `h${levels.reduce((best, n) => (Math.abs(n - level) < Math.abs(best - level) || (Math.abs(n - level) === Math.abs(best - level) && n > best) ? n : best))}`;
}

function nodeOf(kind: Kind, lines: string[], kept: LexNode[], links: Map<string, LexNode[]>, headings?: string[]): LexNode {
  if (kind === "kept") return kept[Number(KEPT.exec(lines[0])![2]) - 1];
  if (kind === "h") {
    const [, hashes, text] = /^(#{1,6}) (.*)$/.exec(lines[0])!;
    return { type: "heading", tag: headingTag(hashes.length, headings), children: parseInline(text, links), ...base };
  }
  if (kind === "q") return { type: "quote", children: parseInline(lines.map((l) => l.replace(/^> ?/, "")).join("\n"), links), ...base };
  if (kind === "ul" || kind === "ol") {
    const start = kind === "ol" ? Number(/^\d+/.exec(lines[0])![0]) : 1;
    return {
      type: "list",
      listType: kind === "ul" ? "bullet" : "number",
      start,
      tag: kind,
      children: lines.map((l, k) => ({ type: "listitem", value: start + k, children: parseInline(l.replace(/^([-*+]|\d+[.)]) /, ""), links), ...base })),
      ...base,
    };
  }
  return { type: "paragraph", children: parseInline(lines.join("\n"), links), ...base, textFormat: 0, textStyle: "" };
}

// Placeholders must be the original ones, each once and alone on its line, so a save never loses a node
// or publishes a literal comment.
function checkPlaceholders(lines: string[], kept: LexNode[]) {
  const seen = new Set<number>();
  for (const line of lines) {
    const m = KEPT.exec(line);
    if (!m) {
      const stray = PLACEHOLDER.exec(line);
      if (stray) throw new Error(`Zet ${stray[0]} op een eigen regel.`);
      continue;
    }
    const n = Number(m[2]);
    const node = kept[n - 1];
    if (!node || keptLine(node, n) !== line) throw new Error(`${line} is geen blok uit deze post. Zet de regel terug zoals hij was of haal hem weg.`);
    if (seen.has(n)) throw new Error(`${line} staat er twee keer in; een blok uit Payload kan maar één keer voorkomen.`);
    seen.add(n);
  }
}

function linksOf(nodes: LexNode[] = [], into = new Map<string, LexNode[]>()) {
  for (const n of nodes) {
    const url = (n.fields as { url?: string } | undefined)?.url;
    if ((n.type === "link" || n.type === "autolink") && url) into.set(url, [...(into.get(url) ?? []), n]);
    linksOf(n.children, into);
  }
  return into;
}

const LAYOUT = ["direction", "format", "indent"] as const;

// Rich text for Markdown edited from `original`. Unchanged blocks and kept lines reuse the original nodes.
// headings: the levels the collection's editor allows (`enabledHeadingSizes`), when known. Throws on a broken placeholder.
export function fromMarkdown(markdown: string, original?: unknown, headings?: string[]): Lexical {
  const before = original && typeof original === "object" && (original as Lexical).root ? (original as Lexical) : undefined;
  const all = (before?.root.children ?? []) as LexNode[];
  const { kept } = toMarkdown(before);
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  checkPlaceholders(lines, kept);

  // Empty paragraphs (spacing) travel with the block before them.
  const blocks: LexNode[] = [];
  const after = new Map<LexNode | undefined, LexNode[]>();
  for (const n of all) {
    if (isEmpty(n)) after.set(blocks.at(-1), [...(after.get(blocks.at(-1)) ?? []), n]);
    else blocks.push(n);
  }
  const same = new Map<string, LexNode[]>();
  for (const n of blocks) {
    const md = block(n);
    if (md !== undefined) same.set(md, [...(same.get(md) ?? []), n]);
  }

  const groups: { kind: Kind; lines: string[] }[] = [];
  for (const line of lines) {
    if (!line.trim()) {
      groups.push({ kind: "p", lines: [] }); // a blank line ends the block
      continue;
    }
    const kind = kindOf(line);
    const last = groups.at(-1);
    if (last?.lines.length && last.kind === kind && (kind === "p" || kind === "q" || kind === "ul" || kind === "ol")) last.lines.push(line);
    else groups.push({ kind, lines: [line] });
  }
  const links = linksOf(all);
  const children = groups
    .filter((g) => g.lines.length)
    .map((g, i) => {
      const reused = same.get(g.lines.join("\n"))?.shift();
      if (reused) return reused;
      const node = nodeOf(g.kind, g.lines, kept, links, headings);
      const twin = blocks[i]; // the block that stood here keeps its alignment and indent
      return g.kind !== "kept" && twin?.type === node.type ? { ...node, ...Object.fromEntries(LAYOUT.filter((k) => k in twin).map((k) => [k, twin[k]])) } : node;
    })
    .flatMap((n) => [n, ...(after.get(n) ?? [])]);
  return { ...(before ?? {}), root: { ...(before?.root ?? { type: "root", ...base }), children: [...(after.get(undefined) ?? []), ...children] } };
}
