// Payload's rich text (Lexical JSON) as Markdown and back (plan 0023). Paragraphs, headings, quotes, flat lists,
// bold, italic, strikethrough, inline code and plain links become Markdown. Every other block (images, blocks,
// tables, code, nested lists, underline) stays untouched as a `<!-- type n -->` line, and a block whose Markdown did
// not change goes back as the original node, so a save only changes what the user edited.
// shortcut: empty paragraphs (spacing) are dropped when a post is saved; keep them as kept lines if users miss them.

export type LexNode = { type: string; children?: LexNode[]; [key: string]: unknown };
export type Lexical = { root: LexNode; [key: string]: unknown };

const BOLD = 1, ITALIC = 2, STRIKE = 4, CODE = 16;
const MARKS: [number, string][] = [[STRIKE, "~~"], [ITALIC, "_"], [BOLD, "**"]]; // inside out; code is innermost
const KEPT = /^<!-- (\S+) (\d+) -->$/;
const BLOCK_START = /^(#{1,6} |>|[-*+] |\d+[.)] |<!-- )/;

const escape = (s: string) => s.replace(/[\\*_`[\]~]/g, "\\$&");
const escLines = (s: string) => s.split("\n").map((l) => (BLOCK_START.test(l) ? `\\${l}` : l)).join("\n");

// undefined: the content has something Markdown here cannot hold.
function inline(nodes: LexNode[] = []): string | undefined {
  let out = "";
  for (const n of nodes) {
    if (n.type === "linebreak") out += "\n";
    else if (n.type === "text") {
      const text = String(n.text ?? "");
      const format = Number(n.format ?? 0);
      if (format & ~(BOLD | ITALIC | STRIKE | CODE) || n.style || (format & CODE && text.includes("`"))) return undefined;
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
    return items.map((i, k) => `${n.listType === "bullet" ? "-" : `${k + 1}.`} ${escLines(i!)}`).join("\n");
  }
  const text = inline(n.children);
  if (text === undefined) return undefined;
  if (n.type === "paragraph") return text.trim() ? escLines(text) : undefined;
  if (n.type === "heading" && /^h[1-6]$/.test(String(n.tag)) && text && !text.includes("\n")) return `${"#".repeat(Number(String(n.tag)[1]))} ${escLines(text)}`;
  if (n.type === "quote" && text) return escLines(text).split("\n").map((l) => `> ${l}`).join("\n");
  return undefined;
}

// Markdown of a rich text value, and the nodes kept as `<!-- type n -->` (n counts from 1).
export function toMarkdown(value: unknown): { markdown: string; kept: LexNode[] } {
  const children = ((value as Lexical | null)?.root?.children ?? []) as LexNode[];
  const kept: LexNode[] = [];
  const blocks = children.flatMap((n) => {
    const md = block(n);
    if (md !== undefined) return [md];
    if (n.type === "paragraph" && !n.children?.length) return []; // an empty paragraph
    kept.push(n);
    return [`<!-- ${n.type.replace(/\s/g, "")} ${kept.length} -->`];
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

function parseInline(s: string, format = 0): LexNode[] {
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
    const mark = s.startsWith("**", i) ? "**" : s.startsWith("~~", i) ? "~~" : c === "_" ? "_" : undefined;
    if (mark) {
      const end = closing(s, i + mark.length, mark);
      if (end > i + mark.length) {
        flush();
        out.push(...parseInline(s.slice(i + mark.length, end), format | (mark === "**" ? BOLD : mark === "_" ? ITALIC : STRIKE)));
        i = end + mark.length;
        continue;
      }
    }
    if (c === "[") {
      const m = /^\[((?:\\.|[^\]\\])*)\]\(([^()\s]+)\)/.exec(s.slice(i));
      if (m) {
        flush();
        out.push({ type: "link", fields: { linkType: "custom", newTab: false, url: m[2] }, children: parseInline(m[1], format), ...base, version: 3 });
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

function nodeOf(kind: Kind, lines: string[], kept: LexNode[]): LexNode {
  if (kind === "kept") {
    const n = KEPT.exec(lines[0])!;
    const node = kept[Number(n[2]) - 1];
    if (node) return node;
    kind = "p"; // a comment the user typed: keep it as text
  }
  if (kind === "h") {
    const [, hashes, text] = /^(#{1,6}) (.*)$/.exec(lines[0])!;
    return { type: "heading", tag: `h${hashes.length}`, children: parseInline(text), ...base };
  }
  if (kind === "q") return { type: "quote", children: parseInline(lines.map((l) => l.replace(/^> ?/, "")).join("\n")), ...base };
  if (kind === "ul" || kind === "ol")
    return {
      type: "list",
      listType: kind === "ul" ? "bullet" : "number",
      start: 1,
      tag: kind,
      children: lines.map((l, k) => ({ type: "listitem", value: k + 1, children: parseInline(l.replace(/^([-*+]|\d+[.)]) /, "")), ...base })),
      ...base,
    };
  return { type: "paragraph", children: parseInline(lines.join("\n")), ...base, textFormat: 0, textStyle: "" };
}

// Rich text for Markdown edited from `original`. Unchanged blocks and kept lines reuse the original nodes.
export function fromMarkdown(markdown: string, original?: unknown): Lexical {
  const before = original && typeof original === "object" && (original as Lexical).root ? (original as Lexical) : undefined;
  const { kept } = toMarkdown(before);
  const same = new Map<string, LexNode[]>();
  for (const n of (before?.root.children ?? []) as LexNode[]) {
    const md = block(n);
    if (md !== undefined) same.set(md, [...(same.get(md) ?? []), n]);
  }
  const groups: { kind: Kind; lines: string[] }[] = [];
  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim()) {
      groups.push({ kind: "p", lines: [] }); // a blank line ends the block
      continue;
    }
    const kind = kindOf(line);
    const last = groups.at(-1);
    if (last?.lines.length && last.kind === kind && (kind === "p" || kind === "q" || kind === "ul" || kind === "ol")) last.lines.push(line);
    else groups.push({ kind, lines: [line] });
  }
  const children = groups
    .filter((g) => g.lines.length)
    .map((g) => same.get(g.lines.join("\n"))?.shift() ?? nodeOf(g.kind, g.lines, kept));
  return { ...(before ?? {}), root: { ...(before?.root ?? { type: "root", ...base }), children } };
}
