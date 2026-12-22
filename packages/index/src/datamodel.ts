import type { Collection, DataModel, DataTable, Field, FieldChange, Policy } from "@rigora/protocol";
import { parseFile } from "./parse.ts";

// Database (plans 0010 and 0072): Payload collections from the index, Prisma models and Supabase migrations, and the difference with another branch.

export const payloadTables = (collections: Collection[]): DataTable[] =>
  collections.map((c) => ({ name: c.slug, kind: c.global ? "global" : "collection", source: "payload", file: c.file, fields: c.fields, ...(c.auth ? { auth: true } : {}) }));

// Collections in files read from another branch (git show), parsed like the index does.
export const payloadTablesOf = (files: { path: string; text: string }[]): DataTable[] => payloadTables(files.flatMap((f) => parseFile(f.path, f.text).collections));

const SCALARS = new Set(["String", "Int", "BigInt", "Float", "Decimal", "Boolean", "DateTime", "Json", "Bytes", "Unsupported"]);

// `//` comments, but not inside a string such as @default("https://…").
const uncomment = (text: string) => text.replace(/^((?:[^"\n/]|"[^"\n]*"|\/(?!\/))*)\/\/.*$/gm, "$1");

// All files of one schema together: a relation or enum may live in another file (prisma/schema/*.prisma).
// shortcut: a line parser for models and enums, not the Prisma grammar; composite types and views are skipped.
export function parsePrisma(files: { path: string; text: string }[]): DataTable[] {
  // A block ends at a line that is only `}`, so a `}` in @default("{}") does not end it.
  const blocks = files.flatMap((f) => [...uncomment(f.text).matchAll(/^\s*(model|enum)\s+(\w+)\s*\{([\s\S]*?)^\s*\}/gm)].map((b) => [b[1], b[2], b[3], f.path] as const));
  const enums = new Map(blocks.filter((b) => b[0] === "enum").map((b) => [b[1], b[2].split("\n").map((l) => l.trim().split(/\s+/)[0]).filter((w) => /^\w+$/.test(w))]));
  const models = new Set(blocks.filter((b) => b[0] === "model").map((b) => b[1]));
  return blocks
    .filter((b) => b[0] === "model")
    .map(([, name, body, file]) => ({
      name,
      kind: "model" as const,
      source: "prisma" as const,
      file,
      fields: body.split("\n").flatMap((line): Field[] => {
        const m = line.trim().match(/^(\w+)\s+(\w+)(?:\([^)]*\))?(\[\])?(\?)?(.*)$/);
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

// One piece of SQL: a comment (of a block comment only its start), a $$ body, a string, a quoted name, or other text.
const SQL = /--[^\n]*|\/\*|\$([a-z_]\w*)?\$[\s\S]*?\$\1\$|e'[^'\\]*(?:(?:\\[\s\S]|'')[^'\\]*)*'|'[^']*(?:''[^']*)*'|"[^"]*(?:""[^"]*)*"|[^-/$'"(),;e[\]]+|[\s\S]/gi;
function* tokens(sql: string) {
  const next = new RegExp(SQL);
  for (let m; (m = next.exec(sql)); ) {
    if (m[0] === "/*") {
      // Postgres nests block comments; one that never ends takes the rest.
      const marks = /\/\*|\*\//g;
      marks.lastIndex = m.index;
      let depth = 0;
      let mark: RegExpExecArray | null;
      while ((mark = marks.exec(sql)) && (depth += mark[0] === "/*" ? 1 : -1));
      next.lastIndex = mark ? marks.lastIndex : sql.length;
    }
    yield m[0];
  }
}

// Statements (;) or the parts of a list (,), without comments. A comma inside (…) or […] does not split.
function splitSql(sql: string, sep: ";" | ","): string[] {
  const out = [""];
  let depth = 0;
  for (const t of tokens(sql)) {
    if (t.startsWith("--") || t.startsWith("/*")) out[out.length - 1] += " ";
    else if (t === sep && (sep === ";" || !depth)) out.push("");
    else {
      if (t === "(" || t === "[") depth++;
      else if (t === ")" || t === "]") depth--;
      out[out.length - 1] += t;
    }
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

// The SQL with every string as '' and every outer (…) as its number in groups, so a keyword in a condition or a default is never matched.
function outline(sql: string): { flat: string; groups: string[] } {
  const groups: string[] = [];
  let flat = "";
  let depth = 0;
  for (const t of tokens(sql)) {
    if (t === "(" && !depth++) flat += `(${groups.push("") - 1})`;
    else if (t === ")" && depth && !--depth) continue;
    else if (depth) groups[groups.length - 1] += t;
    else flat += t.length > 1 && /^(e?'|\$)/i.test(t) ? "''" : t.startsWith('"') ? t : t.replace(/\s+/g, " ");
  }
  return { flat, groups };
}

const ID = String.raw`(?:"(?:[^"]|"")+"|[\p{L}_][\p{L}\w$]*)`;
const NAME = String.raw`${ID}(?:\s*\.\s*${ID})?`;
const sql = (s: TemplateStringsArray, ...parts: string[]) => new RegExp(String.raw(s, ...parts).replace(/ /g, "\\s+"), "iu"); // a space is any white space

// Postgres' own spelling of a name: lower case unless quoted, without the default schema.
const nameOf = (s: string) =>
  (s.match(/"(?:[^"]|"")*"|[^".\s]+/g) ?? [])
    .map((p) => (p.startsWith('"') ? p.slice(1, -1).replace(/""/g, '"') : p.toLowerCase()))
    .join(".")
    .replace(/^public\./, "");
const namesOf = (list: string) => splitSql(list, ",").map(nameOf);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

const CREATE_TABLE = sql`^create (?:unlogged )?table (if not exists )?(${NAME})\s*\((\d+)\)`;
const DROP_TABLE = sql`^drop table (?:if exists )?(${NAME}(?:\s*,\s*${NAME})*)`;
const DROP_SCHEMA = sql`^drop schema (?:if exists )?(${ID})`;
const ALTER_TABLE = sql`^alter table (?:if exists )?(?:only )?(${NAME}) ([^]*)$`;
const CREATE_ENUM = sql`^create type (${NAME}) as enum\s*\((\d+)\)`;
const ALTER_TYPE = sql`^alter type (${NAME}) ([^]*)$`;
const UNIQUE_INDEX = sql`^create unique index (?:concurrently )?(?:if not exists )?(?:(${ID}) )?on (?:only )?(${NAME})(?: using ${ID})?\s*\((\d+)\)([^]*)$`;
const DROP_INDEX = sql`^drop index (?:concurrently )?(?:if exists )?(${NAME}(?:\s*,\s*${NAME})*)`;
const POLICY = sql`^(create|alter|drop) policy (?:if exists )?(${ID}) on (${NAME})([^]*)$`;
const IS_CONSTRAINT = sql`^(?:constraint|primary key|unique|check|foreign key|exclude|like)\b`;
const CONSTRAINT = sql`^(?:constraint (${ID}) )?(primary key|unique|foreign key)(?: nulls (?:not )?distinct)?\s*(?:\((\d+)\)|using index (${ID}))(?:\s*references (${NAME}))?`;
const COLUMN = sql`^(${ID}) ([^]+)$`;
const TYPE_END = sql` (?:constraint|not null|null|default|primary key|unique|references|check|generated|collate|storage|compression|using)\b`;
const REFERENCES = sql`(?:constraint (${ID}) )?references (${NAME})`;

type Column = { type: string; list: boolean; required: boolean; unique: Set<string>; relations: Map<string, string> }; // unique and relations by constraint name, so dropping one works
type SqlTable = { file: string; columns: Map<string, Column>; rls: boolean; policies: Map<string, Policy> };

const rename = <T>(map: Map<string, T>, from: string, to: string) => new Map([...map].map(([k, v]) => [k === from ? to : k, v]));

// The tables that the migrations in supabase/migrations add up to, with their row level security.
// shortcut: the statements that shape tables, enums and policies, not the Postgres grammar; what a `do` block or a function does, partitions,
// `like` and `create table as` are not read.
export function parseSupabase(files: { path: string; text: string }[]): DataTable[] {
  let tables = new Map<string, SqlTable>();
  let enums = new Map<string, string[]>();
  const indexes = new Map<string, string[]>();
  const blocks: string[] = []; // `do` blocks and event triggers that set access

  const setType = (c: Column, text: string, groups: string[]) => {
    const full = oneLine(text.split(TYPE_END)[0].replace(/\((\d+)\)/g, (_, i) => `(${groups[Number(i)]})`));
    const base = full.replace(/(\s*\[\d*\])+$| array$/i, "");
    c.list = base !== full;
    c.type = sql`^${NAME}$`.test(base) ? nameOf(base) : base.toLowerCase();
  };
  const addColumn = (table: string, t: SqlTable, text: string, ifMissing = false) => {
    const { flat, groups } = outline(text);
    const [, id, rest] = flat.match(COLUMN) ?? [];
    if (!id || (ifMissing && t.columns.has(nameOf(id)))) return;
    const name = nameOf(id);
    const short = table.split(".").pop();
    const c: Column = { type: "", list: false, required: false, unique: new Set(), relations: new Map() };
    setType(c, rest, groups);
    const primary = sql` primary key\b`.test(rest);
    c.required = primary || sql` not null\b`.test(rest) || sql` as identity\b`.test(rest) || /serial\d?$/.test(c.type);
    if (primary) c.unique.add(`${short}_pkey`);
    if (sql` unique\b`.test(rest)) c.unique.add(nameOf(rest.match(sql` constraint (${ID}) unique\b`)?.[1] ?? `"${short}_${name}_key"`));
    const ref = rest.match(REFERENCES);
    if (ref) c.relations.set(ref[1] ? nameOf(ref[1]) : `${short}_${name}_fkey`, nameOf(ref[2]));
    t.columns.set(name, c);
  };
  const addConstraint = (table: string, t: SqlTable, text: string) => {
    const { flat, groups } = outline(text);
    const m = flat.match(CONSTRAINT);
    if (!m) return;
    const kind = m[2].toLowerCase();
    const names = m[3] ? namesOf(groups[Number(m[3])]) : (indexes.get(nameOf(m[4])) ?? []);
    const short = table.split(".").pop();
    const id = m[1] ? nameOf(m[1]) : kind.startsWith("primary") ? `${short}_pkey` : `${short}_${names.join("_")}_${kind === "unique" ? "key" : "fkey"}`;
    for (const c of names.flatMap((n) => t.columns.get(n) ?? [])) {
      if (kind.startsWith("primary")) c.required = true;
      if (kind.startsWith("foreign")) m[5] && c.relations.set(id, nameOf(m[5]));
      else if (names.length === 1) c.unique.add(id);
    }
  };
  const everyColumn = () => [...tables.values()].flatMap((t) => [...t.columns.values()]);
  const dropTable = (name: string) => {
    tables.delete(name);
    for (const c of everyColumn()) for (const [id, to] of c.relations) if (to === name) c.relations.delete(id);
  };
  const renameTable = (from: string, to: string) => {
    tables = rename(tables, from, to);
    for (const c of everyColumn()) for (const [id, target] of c.relations) if (target === from) c.relations.set(id, to);
  };

  const alterTable = (table: string, t: SqlTable, action: string) => {
    const { flat, groups } = outline(action);
    let m: RegExpMatchArray | null;
    if ((m = flat.match(sql`^(enable|disable) row level security`))) t.rls = m[1].toLowerCase() === "enable";
    else if ((m = action.match(sql`^add (?:column )?(if not exists )?([^]+)$`))) IS_CONSTRAINT.test(m[2]) ? addConstraint(table, t, m[2]) : addColumn(table, t, m[2], !!m[1]);
    else if ((m = flat.match(sql`^drop constraint (?:if exists )?(${ID})`))) for (const c of t.columns.values()) c.unique.delete(nameOf(m[1])), c.relations.delete(nameOf(m[1]));
    else if ((m = flat.match(sql`^drop (?:column )?(?:if exists )?(${ID})`))) t.columns.delete(nameOf(m[1]));
    else if ((m = flat.match(sql`^rename to (${ID})`))) renameTable(table, table.includes(".") ? `${table.split(".")[0]}.${nameOf(m[1])}` : nameOf(m[1]));
    else if ((m = flat.match(sql`^set schema (${ID})`))) renameTable(table, nameOf(`${m[1]}."${table.split(".").pop()}"`));
    else if ((m = flat.match(sql`^rename constraint (${ID}) to (${ID})`))) {
      const [from, to] = [nameOf(m[1]), nameOf(m[2])];
      for (const c of t.columns.values()) {
        c.relations = rename(c.relations, from, to);
        if (c.unique.delete(from)) c.unique.add(to);
      }
    } else if ((m = flat.match(sql`^rename (?:column )?(${ID}) to (${ID})`))) t.columns = rename(t.columns, nameOf(m[1]), nameOf(m[2]));
    else if ((m = flat.match(sql`^alter (?:column )?(${ID}) ([^]+)$`))) {
      const c = t.columns.get(nameOf(m[1]));
      const type = m[2].match(sql`^(?:set data )?type ([^]+)$`);
      if (c && type) setType(c, type[1], groups);
      else if (c && sql`^(?:set|drop) not null`.test(m[2])) c.required = /^set/i.test(m[2]);
    }
  };

  const policy = (m: RegExpMatchArray, groups: string[], file: string) => {
    const [, verb, id, table, rest] = m;
    const t = tables.get(nameOf(table));
    if (!t) return; // a table of Supabase itself, such as storage.objects
    const name = nameOf(`x.${id}`).slice(2); // a policy called "public.x" keeps its name
    if (verb.toLowerCase() === "drop") return void t.policies.delete(name);
    const old = verb.toLowerCase() === "alter" ? t.policies.get(name) : undefined;
    if (!old && verb.toLowerCase() === "alter") return;
    const to = rest.match(sql`^ rename to (${ID})`);
    if (to && old) return void (t.policies = rename(t.policies, name, nameOf(to[1]))).set(nameOf(to[1]), { ...old, name: nameOf(to[1]), file });
    const condition = (at: RegExp) => ((g) => g && oneLine(groups[Number(g[1])]))(rest.match(at)) || undefined;
    const roles = rest.match(sql`\bto (${ID}(?:\s*,\s*${ID})*)`);
    const using = condition(sql`\busing\s*\((\d+)\)`) ?? old?.using;
    const check = condition(sql`\bwith check\s*\((\d+)\)`) ?? old?.check;
    t.policies.set(name, {
      name,
      command: (rest.match(sql`\bfor (all|select|insert|update|delete)\b`)?.[1].toLowerCase() as Policy["command"]) ?? old?.command ?? "all",
      roles: roles ? namesOf(roles[1]) : (old?.roles ?? ["public"]),
      ...(sql`\bas restrictive\b`.test(rest) || old?.restrictive ? { restrictive: true } : {}),
      ...(using ? { using } : {}),
      ...(check ? { check } : {}),
      file,
    });
  };

  // The Supabase CLI runs them in the order of their version, the number in front.
  for (const { path, text } of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    for (const statement of splitSql(text, ";")) {
      const { flat, groups } = outline(statement);
      let m: RegExpMatchArray | null;
      if ((m = flat.match(CREATE_TABLE))) {
        const name = nameOf(m[2]);
        if (m[1] && tables.has(name)) continue;
        const t: SqlTable = { file: path, columns: new Map(), rls: false, policies: new Map() };
        tables.set(name, t);
        const parts = splitSql(groups[Number(m[3])], ",");
        for (const p of parts) if (!IS_CONSTRAINT.test(p)) addColumn(name, t, p);
        for (const p of parts) if (IS_CONSTRAINT.test(p)) addConstraint(name, t, p);
      } else if ((m = statement.match(ALTER_TABLE))) {
        const t = tables.get(nameOf(m[1]));
        if (t) for (const action of splitSql(m[2], ",")) alterTable(nameOf(m[1]), t, action);
      } else if ((m = flat.match(POLICY))) policy(m, groups, path);
      else if ((m = flat.match(DROP_TABLE))) namesOf(m[1]).forEach(dropTable);
      else if ((m = flat.match(DROP_SCHEMA))) [...tables.keys()].filter((n) => (n.includes(".") ? n.split(".")[0] : "public") === nameOf(m![1])).forEach(dropTable);
      else if ((m = flat.match(UNIQUE_INDEX))) {
        const names = splitSql(groups[Number(m[3])], ",").map((p) => nameOf(p.match(sql`^(${ID}) `)?.[1] ?? p)); // without asc, desc or an operator class
        if (/\bwhere\b/i.test(m[4])) continue; // unique for some rows only
        const id = m[1] ? nameOf(m[1]) : `${nameOf(m[2]).split(".").pop()}_${names.join("_")}_idx`;
        indexes.set(id, names);
        if (names.length === 1) tables.get(nameOf(m[2]))?.columns.get(names[0])?.unique.add(id);
      } else if ((m = flat.match(DROP_INDEX))) for (const c of everyColumn()) for (const id of namesOf(m[1])) c.unique.delete(id);
      else if ((m = flat.match(CREATE_ENUM))) enums.set(nameOf(m[1]), splitSql(groups[Number(m[2])], ",").map(unquote));
      else if ((m = statement.match(ALTER_TYPE))) {
        const name = nameOf(m[1]);
        const values = enums.get(name);
        const strings = (m[2].match(/'[^']*(?:''[^']*)*'/g) ?? []).map(unquote);
        const to = m[2].match(sql`^rename to (${ID})`);
        if (!values) continue;
        if (to) {
          const next = name.includes(".") ? `${name.split(".")[0]}.${nameOf(to[1])}` : nameOf(to[1]);
          enums = rename(enums, name, next);
          for (const c of everyColumn()) if (c.type === name) c.type = next;
        } else if (/^rename\s+value/i.test(m[2])) enums.set(name, values.map((v) => (v === strings[0] ? strings[1] : v)));
        else if (/^add\s+value/i.test(m[2]) && !values.includes(strings[0])) {
          const at = strings[1] === undefined ? values.length : values.indexOf(strings[1]) + (/'\s*before\s/i.test(m[2]) ? 0 : 1);
          enums.set(name, values.toSpliced(at, 0, strings[0]));
        }
      } else if (/^do\b|\breturns\s+event_trigger\b/i.test(statement) && /\bpolicy\b|row\s+level\s+security/i.test(statement)) blocks.push(statement);
    }
  }

  return [...tables].map(([name, t]) => {
    // A block that names this table, or builds its names while it runs, may have set what looks missing here.
    const unsure = blocks.some(
      (b) => (!t.rls || (!t.policies.size && /\bpolicy\b/i.test(b))) && (/%[Is]|\|\|/.test(b) || b.split(/[^\p{L}\w$]+/u).includes(name.split(".").pop()!)),
    );
    return {
      name,
      kind: "table",
      source: "supabase",
      file: t.file,
      fields: [...t.columns].map(([field, c]): Field => {
        const relationTo = [...new Set(c.relations.values())];
        return {
          name: field,
          type: c.type,
          ...(relationTo.length ? { relationTo } : {}),
          ...(enums.has(c.type) ? { options: enums.get(c.type) } : {}),
          ...(c.required ? { required: true } : {}),
          ...(c.unique.size ? { unique: true } : {}),
          ...(c.list ? { list: true } : {}),
        };
      }),
      policies: [...t.policies.values()],
      ...(unsure ? {} : { rls: t.rls }),
    };
  });
}
const unquote = (s: string) => s.slice(s.indexOf("'") + 1, -1).replace(/''/g, "'");

// Everything a migration cares about: type, relation, list, options, required, unique.
const typeOf = (f: Field) =>
  [f.type + (f.relationTo ? ` → ${f.relationTo.join(", ")}` : "") + (f.list ? "[]" : ""), f.options && `(${f.options.join(" | ")})`, f.required && "required", f.unique && "unique"].filter(Boolean).join(" ");

// A policy in a few words: "select for authenticated".
export const accessOf = (p: Policy) => `${p.restrictive ? "restrictive " : ""}${p.command} for ${p.roles.join(", ")}`;

function changesOf<T extends { name: string }>(here: T[], there: T[], textOf: (x: T) => string, keyOf = textOf): FieldChange[] {
  const theirs = new Map(there.map((x) => [x.name, x]));
  const mine = new Set(here.map((x) => x.name));
  return [
    ...here.flatMap((x): FieldChange[] => {
      const y = theirs.get(x.name);
      if (!y) return [{ field: x.name, change: "only-here", here: textOf(x) }];
      return keyOf(x) === keyOf(y) ? [] : [{ field: x.name, change: "type", here: textOf(x), there: textOf(y) }];
    }),
    ...there.filter((y) => !mine.has(y.name)).map((y): FieldChange => ({ field: y.name, change: "only-there", there: textOf(y) })),
  ];
}

function accessChanges(here: DataTable, there: DataTable): FieldChange[] {
  const rls = (t: DataTable) => (t.rls === undefined ? "not known" : t.rls ? "on" : "off");
  return [
    ...(rls(here) === rls(there) ? [] : [{ field: "row level security", change: "type" as const, here: rls(here), there: rls(there) }]),
    ...changesOf(here.policies ?? [], there.policies ?? [], accessOf, (p) => JSON.stringify([accessOf(p), p.using, p.check])),
  ].map((c) => ({ ...c, access: true as const }));
}

// What differs between this checkout (here) and another branch (there), per table.
// shortcut: changes go by table name, so two tables with one name from two sources (Prisma and Supabase) share them; key them by source when that turns up.
export function diffTables(here: DataTable[], there: DataTable[], ref: string): NonNullable<DataModel["compare"]> {
  const key = (t: DataTable) => `${t.source}:${t.name}`;
  const other = new Map(there.map((t) => [key(t), t]));
  const changes: Record<string, FieldChange[]> = {};
  for (const t of here) {
    const o = other.get(key(t));
    if (!o) continue;
    const list = [...changesOf(t.fields, o.fields, typeOf), ...accessChanges(t, o)];
    if (list.length) changes[t.name] = list;
  }
  const mine = new Set(here.map(key));
  return { ref, changes, onlyHere: here.filter((t) => !other.has(key(t))).map((t) => t.name), onlyThere: there.filter((t) => !mine.has(key(t))) };
}
