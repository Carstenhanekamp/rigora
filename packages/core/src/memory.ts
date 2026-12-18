import type { Memory, MemoryItem } from "@rigora/protocol";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { slugOf } from "./slug.ts";
import { writeText } from "./write.ts";

// A decision without its reason yet; the app and the issues list show it. Files from before plan 0064 have the Dutch one.
export const UNFILLED = "[TO FILL IN]";
export const OLD_UNFILLED = "[NOG INVULLEN]";
export const isUnfilled = (text: string | undefined) => !!text && (text.includes(UNFILLED) || text.includes(OLD_UNFILLED));

export const ADVISED_BUDGET = 8 * 1024; // project document 7.2: under 8 KB; Codex cuts AGENTS.md at 32 KiB

// Frontmatter is simple `key: value` lines between two `---` lines at the top.
export function frontmatter(text: string): Record<string, string> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const pairs = m[1].split(/\r?\n/).map((l) => /^([\w-]+):\s*(.*)$/.exec(l)).filter((x) => x !== null);
  return Object.fromEntries(pairs.map(([, key, value]) => [key, value.replace(/^["']|["']$/g, "")]));
}

const heading = (text: string) => /^#\s+(.+)$/m.exec(text)?.[1].trim();

// Claude Code keeps its auto memory per project folder, with every other character as "-".
export const inboxDir = (root: string) => join(homedir(), ".claude", "projects", root.replace(/[^a-zA-Z0-9]/g, "-"), "memory");

async function readItems(dir: string, kind: MemoryItem["kind"], prefix: string): Promise<{ item: MemoryItem; text: string }[]> {
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".md") && f !== "MEMORY.md").sort();
  const read = await Promise.all(
    files.map(async (f) => {
      const file = join(dir, f);
      // One file that cannot be read (a folder named x.md, no permission) is left out, not the whole memory.
      const got = await Promise.all([readFile(file, "utf8"), stat(file)]).catch(() => undefined);
      if (!got) return undefined;
      const [text, info] = got;
      const fm = frontmatter(text);
      const id = kind === "inbox" ? `inbox:${f}` : `${prefix}/${f}`;
      const title = (kind === "inbox" ? fm.description || fm.name : heading(text)) ?? f.replace(/\.md$/, "");
      const path = kind === "inbox" ? `~/.claude/projects/…/memory/${f}` : id;
      const item: MemoryItem = { id, kind, title, path, load: fm.load === "always" ? "always" : "request", size: Buffer.byteLength(text), date: info.mtimeMs, status: fm.status, step: fm.step, branch: fm.branch };
      return { item, text };
    }),
  );
  return read.filter((x) => x !== undefined);
}

// An inbox note with its version: handled notes stay hidden until Claude Code changes them.
export const inboxKey = (item: MemoryItem) => `${item.id}@${Math.round(item.date)}`;

// handled: inbox files already moved to AGENTS.md or ignored on this computer.
export async function readMemory(root: string, handled: string[] = []): Promise<Memory & { texts: Map<string, string> }> {
  const agentsFile = join(root, "AGENTS.md");
  const agents = await Promise.all([readFile(agentsFile, "utf8"), stat(agentsFile)]).catch(() => undefined);
  const [decisions, plans, inbox] = await Promise.all([
    readItems(join(root, ".rigora", "memory"), "decision", ".rigora/memory"),
    readItems(join(root, ".rigora", "plans"), "plan", ".rigora/plans"),
    readItems(inboxDir(root), "inbox", ""),
  ]);
  const all = [
    ...(agents ? [{ item: { id: "AGENTS.md", kind: "agents", title: "AGENTS.md", path: "AGENTS.md", load: "always", size: Buffer.byteLength(agents[0]), date: agents[1].mtimeMs } as MemoryItem, text: agents[0] }] : []),
    ...decisions,
    ...plans,
    ...inbox.filter((i) => !handled.includes(inboxKey(i.item))),
  ];
  const budget = all.filter((x) => x.item.load === "always" && x.item.kind !== "inbox").reduce((n, x) => n + x.item.size, 0);
  return { items: all.map((x) => x.item), budget, advised: ADVISED_BUDGET, texts: new Map(all.map((x) => [x.item.id, x.text])) };
}

// The file behind an item that is listed, so an id can never point outside the project.
export function fileOf(root: string, item: MemoryItem): string {
  return item.kind === "inbox" ? join(inboxDir(root), item.id.slice("inbox:".length)) : join(root, ...item.id.split("/"));
}

// Edits work on LF text and give the file its own line endings back, so a CRLF file stays CRLF.
const keepEol = (text: string, change: (lf: string) => string) => {
  const out = change(text.replace(/\r\n/g, "\n"));
  return text.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out;
};

// Only the load line changes; the rest of the file stays as written.
export const withLoad = (text: string, load: MemoryItem["load"]) => keepEol(text, (t) => withLoadLf(t, load));
function withLoadLf(text: string, load: MemoryItem["load"]): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return load === "always" ? `---\nload: always\n---\n\n${text}` : text;
  const lines = m[1].split(/\r?\n/).filter((l) => !/^load:/.test(l));
  if (load === "always") lines.push("load: always");
  return `---\n${lines.join("\n")}\n---${text.slice(m[0].length)}`;
}

// A note goes under "## Notes" (or the older "## Notities") in AGENTS.md, at the end of that section; the section is added when missing.
export const addNote = (agents: string, note: string) => keepEol(agents, (t) => addNoteLf(t, note));
function addNoteLf(agents: string, note: string): string {
  const line = `- ${note.replace(/\s+/g, " ").trim()}`;
  const lines = agents.split("\n");
  const start = lines.findIndex((l) => /^##\s+(Notes|Notities)\s*$/.test(l));
  if (start < 0) return `${agents.replace(/\s*$/, "")}${agents.trim() ? "\n\n" : ""}## Notes\n\n${line}\n`;
  let end = lines.findIndex((l, i) => i > start && /^#{1,2}\s/.test(l));
  if (end < 0) end = lines.length;
  while (end > start + 1 && !lines[end - 1].trim()) end--;
  lines.splice(end, 0, line);
  return lines.join("\n");
}

export const noteOf = (text: string) => {
  const fm = frontmatter(text);
  return fm.description || text.replace(/^---[\s\S]*?\n---/, "").split("\n").find((l) => l.trim() && !l.startsWith("#"))?.trim() || fm.name || "";
};

const dateOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// NNNN-<slug>.md in .rigora/<folder> with a number one higher than the highest; returns the project path.
async function writeNumbered(root: string, folder: "memory" | "plans", title: string, body: (n: string) => string): Promise<string> {
  const dir = join(root, ".rigora", folder);
  const slug = slugOf(title) || (folder === "memory" ? "decision" : "plan");
  // Two writers at once: the number is taken by whoever writes first, the other tries the next one.
  for (let attempt = 0; attempt < 20; attempt++) {
    const numbers = (await readdir(dir).catch(() => [] as string[])).map((f) => Number(/^(\d+)[a-z]?-/.exec(f)?.[1] ?? 0));
    const n = String(Math.max(0, ...numbers) + 1).padStart(4, "0");
    const file = `${n}-${slug}.md`;
    try {
      await writeText(join(dir, file), body(n), true);
      // Another writer took the same number: give way and try again after a short random wait.
      if ((await readdir(dir)).filter((f) => f.startsWith(`${n}-`)).length === 1) return `.rigora/${folder}/${file}`;
      await rm(join(dir, file));
      await new Promise((r) => setTimeout(r, Math.random() * 30));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error(`No free number found in .rigora/${folder}`);
}

// Next decision, written by an AI tool through rigora_log_decision.
export const logDecision = (root: string, d: { title: string; context: string; decision: string; consequences?: string }, today = new Date()): Promise<string> =>
  writeNumbered(root, "memory", d.title, (n) =>
    [`---`, `status: accepted`, `date: ${dateOf(today)}`, `---`, ``, `# ${n}: ${d.title.trim()}`, ``, `**Context.** ${d.context.trim()}`, ``, `**Decision.** ${d.decision.trim()}`, ...(d.consequences?.trim() ? [``, `**Consequences.** ${d.consequences.trim()}`] : []), ``].join("\n"),
  );

// Nieuw in Geheugen and Nieuwe feature (plan 0037): a decision or plan to fill in. The placeholders mark what is missing.
export function newMemoryFile(root: string, kind: "decision" | "plan", title: string, branch?: string, today = new Date()): Promise<string> {
  const name = title.replace(/\s+/g, " ").trim();
  if (!name) throw new Error("Give a title");
  return kind === "decision"
    ? writeNumbered(root, "memory", name, (n) => [`---`, `date: ${dateOf(today)}`, `---`, ``, `# ${n} ${name}`, ``, `## Choice`, ``, UNFILLED, ``, `## Options`, ``, `- ${UNFILLED}`, ``].join("\n"))
    : writeNumbered(root, "plans", name, (n) =>
        [`---`, `status: draft`, `step: design`, ...(branch ? [`branch: ${branch}`] : []), `---`, ``, `# Plan ${n}: ${name}`, ``, `## Goal`, ``, UNFILLED, ``, `## Steps`, ``, `1. ${UNFILLED}`, ``, `## Done when`, ``, UNFILLED, ``].join("\n"),
      );
}
