import type { Collection, DataModel, DataTable, Field, FieldChange } from "@rigora/protocol";
import { parseFile } from "./parse.ts";

// Database (plan 0010): Payload collections from the index plus Prisma models, and the difference with another branch.

export const payloadTables = (collections: Collection[]): DataTable[] =>
  collections.map((c) => ({ name: c.slug, kind: c.global ? "global" : "collection", source: "payload", file: c.file, fields: c.fields }));

// Collections in files read from another branch (git show), parsed like the index does.
export const payloadTablesOf = (files: { path: string; text: string }[]): DataTable[] => payloadTables(files.flatMap((f) => parseFile(f.path, f.text).collections));

const SCALARS = new Set(["String", "Int", "BigInt", "Float", "Decimal", "Boolean", "DateTime", "Json", "Bytes", "Unsupported"]);

// shortcut: a line parser for models and enums, not the Prisma grammar; composite types and views are skipped.
export function parsePrisma(text: string, file: string): DataTable[] {
  const blocks = [...text.replace(/\/\/.*$/gm, "").matchAll(/^\s*(model|enum)\s+(\w+)\s*\{([^}]*)\}/gm)];
  const enums = new Map(blocks.filter((b) => b[1] === "enum").map((b) => [b[2], b[3].split(/\s+/).filter((w) => /^\w+$/.test(w))]));
  const models = new Set(blocks.filter((b) => b[1] === "model").map((b) => b[2]));
  return blocks
    .filter((b) => b[1] === "model")
    .map(([, , name, body]) => ({
      name,
      kind: "model" as const,
      source: "prisma" as const,
      file,
      fields: body.split("\n").flatMap((line): Field[] => {
        const m = line.trim().match(/^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/);
        if (!m) return [];
        const [, field, type, list, optional, rest] = m;
        const out: Field = { name: field, type: SCALARS.has(type) ? type : enums.has(type) ? "enum" : models.has(type) ? "relation" : type };
        if (models.has(type)) out.relationTo = [type];
        if (enums.has(type)) out.options = enums.get(type);
        if (!list && !optional) out.required = true;
        if (/@(unique|id)\b/.test(rest)) out.unique = true;
        if (list) out.list = true;
        return [out];
      }),
    }));
}

const typeOf = (f: Field) => f.type + (f.relationTo ? ` → ${f.relationTo.join(", ")}` : "") + (f.list ? "[]" : "");

// What differs between this checkout (here) and another branch (there), per table.
export function diffTables(here: DataTable[], there: DataTable[], ref: string): NonNullable<DataModel["compare"]> {
  const key = (t: DataTable) => `${t.source}:${t.name}`;
  const other = new Map(there.map((t) => [key(t), t]));
  const changes: Record<string, FieldChange[]> = {};
  for (const t of here) {
    const o = other.get(key(t));
    if (!o) continue;
    const theirs = new Map(o.fields.map((f) => [f.name, f]));
    const list: FieldChange[] = [];
    for (const f of t.fields) {
      const g = theirs.get(f.name);
      if (!g) list.push({ field: f.name, change: "only-here", here: typeOf(f) });
      else if (typeOf(f) !== typeOf(g)) list.push({ field: f.name, change: "type", here: typeOf(f), there: typeOf(g) });
    }
    const mine = new Set(t.fields.map((f) => f.name));
    for (const g of o.fields) if (!mine.has(g.name)) list.push({ field: g.name, change: "only-there", there: typeOf(g) });
    if (list.length) changes[t.name] = list;
  }
  const mine = new Set(here.map(key));
  return { ref, changes, onlyHere: here.filter((t) => !other.has(key(t))).map((t) => t.name), onlyThere: there.filter((t) => !mine.has(key(t))) };
}
