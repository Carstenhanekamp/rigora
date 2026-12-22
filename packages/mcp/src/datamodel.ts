import { prismaPath, schemaFilesAt, supabasePath } from "@rigora/adapters";
import { accessOf, diffTables, parsePrisma, parseSupabase, payloadTables, payloadTablesOf } from "@rigora/index";
import type { Collection, DataModel, DataTable, Field, Policy } from "@rigora/protocol";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

type File = { path: string; text: string };

async function schemaFiles(root: string): Promise<File[]> {
  const list = async (dir: string[]) => (await readdir(join(root, ...dir)).catch(() => [] as string[])).map((f) => [...dir, f].join("/"));
  const paths = (await Promise.all([[], ["prisma"], ["prisma", "schema"], ["supabase", "migrations"]].map(list))).flat().filter((p) => prismaPath.test(p) || supabasePath.test(p));
  return Promise.all(paths.map(async (path) => ({ path, text: await readFile(join(root, ...path.split("/")), "utf8").catch(() => "") })));
}
const schemaTables = (files: File[]) => [...parsePrisma(files.filter((f) => prismaPath.test(f.path))), ...parseSupabase(files.filter((f) => supabasePath.test(f.path)))];

// The data model of this checkout (Payload from the index, Prisma and Supabase migrations from disk), and with compare the difference with that branch.
// shortcut: on the other branch every file with CollectionConfig counts, also in folders the index skips (a nested app); rare.
export async function readDataModel(root: string, collections: Collection[], compare?: string): Promise<DataModel> {
  const tables = [...payloadTables(collections), ...schemaTables(await schemaFiles(root))];
  if (!compare) return { tables };
  const files = await schemaFilesAt(root, compare);
  const there = [...payloadTablesOf(files.filter((f) => !prismaPath.test(f.path) && !supabasePath.test(f.path))), ...schemaTables(files)];
  return { tables, compare: diffTables(tables, there, compare) };
}

export const rulesOf = (f: Field): string[] =>
  [f.relationTo && `→ ${f.relationTo.join(", ")}`, f.options && f.options.join(" | "), f.list && "list", f.unique && "unique", f.required && "required"].filter((x): x is string => !!x);

const CONDITION = 200; // characters of a policy's condition; the whole one is in its file
const conditionOf = (name: string, text?: string) => (text ? `  ${name} (${text.length > CONDITION ? `${text.slice(0, CONDITION)}…` : text})` : "");
function accessLines(t: DataTable): string[] {
  if (!t.policies) return [];
  const state = t.rls === undefined ? "not known, a do block or event trigger in the migrations sets it" : !t.rls ? "off" : t.policies.length ? "on" : "on, without policies: no access through the API, only for the server";
  return [`Row level security: ${state}`, ...t.policies.map((p: Policy) => `${p.name}  ${accessOf(p)}${conditionOf("using", p.using)}${conditionOf("with check", p.check)}  ${p.file}`)];
}

// Without a table: one line per table. With a table: its fields. With a comparison: the differences after that.
export function formatDataModel(m: DataModel, table?: string): string {
  const diff = m.compare;
  const diffLines = (name?: string) =>
    !diff
      ? []
      : [
          ...Object.entries(diff.changes)
            .filter(([t]) => !name || t === name)
            .flatMap(([t, list]) => list.map((c) => `${t}.${c.field}  ${c.change === "only-here" ? `only here (${c.here})` : c.change === "only-there" ? `only on ${diff.ref} (${c.there})` : c.access && c.here === c.there ? `other condition on ${diff.ref} (${c.here})` : `${c.here} here, ${c.there} on ${diff.ref}`}`)),
          ...(name ? [] : [...diff.onlyHere.map((t) => `${t}  table only here`), ...diff.onlyThere.map((t) => `${t.name}  table only on ${diff.ref} (${t.file})`)]),
        ];
  if (table) {
    const t = m.tables.find((x) => x.name === table) ?? diff?.onlyThere.find((x) => x.name === table);
    if (!t) return `No table ${table}. Tables: ${m.tables.map((x) => x.name).join(", ")}`;
    const width = Math.max(...t.fields.map((f) => f.name.length)) + 2;
    const changes = diffLines(t.name);
    return [`${t.name} (${t.source} ${t.kind}, ${t.file})`, ...t.fields.map((f) => `${f.name.padEnd(width)}${f.type}${rulesOf(f).length ? `  ${rulesOf(f).join(", ")}` : ""}`), ...accessLines(t), ...(changes.length ? [`Differences with ${diff!.ref}:`, ...changes] : [])].join("\n");
  }
  if (!m.tables.length && !diff?.onlyThere.length) return "No data model found: no Payload collections, Prisma schema or Supabase migrations in this project.";
  const width = Math.max(...m.tables.map((t) => t.name.length)) + 2;
  const counts = (["payload", "prisma", "supabase"] as const).map((s) => [{ payload: "Payload", prisma: "Prisma", supabase: "Supabase" }[s], m.tables.filter((t) => t.source === s).length] as const).filter(([, n]) => n);
  const MAX = 60; // a short answer; the rest per table
  const lines = m.tables.slice(0, MAX).map((t) => {
    const rel = [...new Set(t.fields.flatMap((f) => f.relationTo ?? []))];
    return `${t.name.padEnd(width)}${t.kind.padEnd(11)}${String(t.fields.length).padStart(3)} fields${rel.length ? `  → ${rel.join(", ")}` : ""}${t.rls === false ? "  RLS off" : ""}  ${t.file}`;
  });
  if (m.tables.length > MAX) lines.push(`… ${m.tables.length - MAX} more; ask with table for one.`);
  const changes = diffLines();
  if (changes.length > MAX) changes.splice(MAX, changes.length, `… more differences; ask with table for one.`);
  return [`${m.tables.length} tables (${counts.map((c) => c.join(" ")).join(", ")}). Read only.`, ...lines, ...(diff ? [changes.length ? `Differences with ${diff.ref}:` : `No differences with ${diff.ref}.`, ...changes] : [])].join("\n");
}
