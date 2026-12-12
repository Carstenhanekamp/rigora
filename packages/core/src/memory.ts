import type { Memory, MemoryItem } from "@rigora/protocol";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { writeText } from "./write.ts";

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
  return Promise.all(
    files.map(async (f) => {
      const file = join(dir, f);
      const [text, info] = await Promise.all([readFile(file, "utf8"), stat(file)]);
      const fm = frontmatter(text);
      const id = kind === "inbox" ? `inbox:${f}` : `${prefix}/${f}`;
      const title = (kind === "inbox" ? fm.description || fm.name : heading(text)) ?? f.replace(/\.md$/, "");
      const path = kind === "inbox" ? `~/.claude/projects/…/memory/${f}` : id;
      const item: MemoryItem = { id, kind, title, path, load: fm.load === "always" ? "always" : "request", size: Buffer.byteLength(text), date: info.mtimeMs, status: fm.status, step: fm.step, branch: fm.branch };
      return { item, text };
    }),
  );
}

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
    ...inbox.filter((i) => !handled.includes(i.item.id)),
  ];
  const budget = all.filter((x) => x.item.load === "always" && x.item.kind !== "inbox").reduce((n, x) => n + x.item.size, 0);
  return { items: all.map((x) => x.item), budget, advised: ADVISED_BUDGET, texts: new Map(all.map((x) => [x.item.id, x.text])) };
}

// The file behind an item that is listed, so an id can never point outside the project.
export function fileOf(root: string, item: MemoryItem): string {
  return item.kind === "inbox" ? join(inboxDir(root), item.id.slice("inbox:".length)) : join(root, ...item.id.split("/"));
}

// Only the load line changes; the rest of the file stays as written.
export function withLoad(text: string, load: MemoryItem["load"]): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return load === "always" ? `---\nload: always\n---\n\n${text}` : text;
  const lines = m[1].split(/\r?\n/).filter((l) => !/^load:/.test(l));
  if (load === "always") lines.push("load: always");
  return `---\n${lines.join("\n")}\n---${text.slice(m[0].length)}`;
}

// A note goes under "## Notities" in AGENTS.md, at the end of that section; the section is added when missing.
export function addNote(agents: string, note: string): string {
  const line = `- ${note.replace(/\s+/g, " ").trim()}`;
  const lines = agents.split("\n");
  const start = lines.findIndex((l) => /^##\s+Notities\s*$/.test(l));
  if (start < 0) return `${agents.replace(/\s*$/, "")}${agents.trim() ? "\n\n" : ""}## Notities\n\n${line}\n`;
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

// Next decision: .rigora/memory/NNNN-<slug>.md with a number one higher than the highest.
export async function logDecision(root: string, d: { title: string; context: string; decision: string; consequences?: string }, today = new Date()): Promise<string> {
  const dir = join(root, ".rigora", "memory");
  const numbers = (await readdir(dir).catch(() => [] as string[])).map((f) => Number(/^(\d+)-/.exec(f)?.[1] ?? 0));
  const n = String(Math.max(0, ...numbers) + 1).padStart(4, "0");
  const slug = d.title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "decision";
  const file = `${n}-${slug}.md`;
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const body = [`---`, `status: accepted`, `date: ${date}`, `---`, ``, `# ${n}: ${d.title.trim()}`, ``, `**Context.** ${d.context.trim()}`, ``, `**Decision.** ${d.decision.trim()}`, ...(d.consequences?.trim() ? [``, `**Consequences.** ${d.consequences.trim()}`] : []), ``].join("\n");
  await writeText(join(dir, file), body, true);
  return `.rigora/memory/${file}`;
}

