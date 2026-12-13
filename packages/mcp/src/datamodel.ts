import { prismaPath, schemaFilesAt } from "@rigora/adapters";
import { diffTables, parsePrisma, payloadTables, payloadTablesOf } from "@rigora/index";
import type { Collection, DataModel, DataTable, Field } from "@rigora/protocol";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

async function prismaTables(root: string): Promise<DataTable[]> {
  const list = async (dir: string[]) => (await readdir(join(root, ...dir)).catch(() => [] as string[])).map((f) => [...dir, f].join("/"));
  const paths = [...(await list([])), ...(await list(["prisma"])), ...(await list(["prisma", "schema"]))].filter((p) => prismaPath.test(p));
  return parsePrisma(await Promise.all(paths.map(async (path) => ({ path, text: await readFile(join(root, ...path.split("/")), "utf8").catch(() => "") }))));
}

// The data model of this checkout (Payload from the index, Prisma from disk), and with compare the difference with that branch.
// shortcut: on the other branch every file with CollectionConfig counts, also in folders the index skips (a nested app); rare.
export async function readDataModel(root: string, collections: Collection[], compare?: string): Promise<DataModel> {
  const tables = [...payloadTables(collections), ...(await prismaTables(root))];
  if (!compare) return { tables };
  const files = await schemaFilesAt(root, compare);
  const prisma = files.filter((f) => f.path.endsWith(".prisma"));
  const there = [...payloadTablesOf(files.filter((f) => !f.path.endsWith(".prisma"))), ...parsePrisma(prisma)];
  return { tables, compare: diffTables(tables, there, compare) };
}

export const rulesOf = (f: Field): string[] =>
  [f.relationTo && `→ ${f.relationTo.join(", ")}`, f.options && f.options.join(" | "), f.list && "list", f.unique && "unique", f.required && "required"].filter((x): x is string => !!x);

// Without a table: one line per table. With a table: its fields. With a comparison: the differences after that.
export function formatDataModel(m: DataModel, table?: string): string {
  const diff = m.compare;
  const diffLines = (name?: string) =>
    !diff
      ? []
      : [
          ...Object.entries(diff.changes)
            .filter(([t]) => !name || t === name)
            .flatMap(([t, list]) => list.map((c) => `${t}.${c.field}  ${c.change === "only-here" ? `only here (${c.here})` : c.change === "only-there" ? `only on ${diff.ref} (${c.there})` : `${c.here} here, ${c.there} on ${diff.ref}`}`)),
          ...(name ? [] : [...diff.onlyHere.map((t) => `${t}  table only here`), ...diff.onlyThere.map((t) => `${t.name}  table only on ${diff.ref} (${t.file})`)]),
        ];
  if (table) {
    const t = m.tables.find((x) => x.name === table) ?? diff?.onlyThere.find((x) => x.name === table);
    if (!t) return `No table ${table}. Tables: ${m.tables.map((x) => x.name).join(", ")}`;
    const width = Math.max(...t.fields.map((f) => f.name.length)) + 2;
    const changes = diffLines(t.name);
    return [`${t.name} (${t.source} ${t.kind}, ${t.file})`, ...t.fields.map((f) => `${f.name.padEnd(width)}${f.type}${rulesOf(f).length ? `  ${rulesOf(f).join(", ")}` : ""}`), ...(changes.length ? [`Differences with ${diff!.ref}:`, ...changes] : [])].join("\n");
  }
  if (!m.tables.length && !diff?.onlyThere.length) return "No data model found: no Payload collections or Prisma schema in this project.";
  const width = Math.max(...m.tables.map((t) => t.name.length)) + 2;
  const count = (s: string) => m.tables.filter((t) => t.source === s).length;
  const MAX = 60; // a short answer; the rest per table
  const lines = m.tables.slice(0, MAX).map((t) => {
    const rel = [...new Set(t.fields.flatMap((f) => f.relationTo ?? []))];
    return `${t.name.padEnd(width)}${t.kind.padEnd(11)}${String(t.fields.length).padStart(3)} fields${rel.length ? `  → ${rel.join(", ")}` : ""}  ${t.file}`;
  });
  if (m.tables.length > MAX) lines.push(`… ${m.tables.length - MAX} more; ask with table for one.`);
  const changes = diffLines();
  if (changes.length > MAX) changes.splice(MAX, changes.length, `… more differences; ask with table for one.`);
  return [`${m.tables.length} tables (Payload ${count("payload")}, Prisma ${count("prisma")}). Read only.`, ...lines, ...(diff ? [changes.length ? `Differences with ${diff.ref}:` : `No differences with ${diff.ref}.`, ...changes] : [])].join("\n");
}
