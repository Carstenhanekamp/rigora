import { describe, expect, it } from "vitest";
import { parseFile } from "./parse.ts";
import { diffTables, parsePrisma, parseSupabase, payloadTablesOf } from "./datamodel.ts";

const prisma = `
// a comment with model Fake {}
model User {
  id      String   @id @default(cuid())
  email   String   @unique
  role    Role     @default(USER)
  posts   Post[]
  bio     String?
  @@map("users")
}

model Post {
  id       Int    @id @default(autoincrement())
  title    String
  author   User   @relation(fields: [authorId], references: [id])
  authorId String
}

enum Role {
  USER
  ADMIN
}
`;

describe("data model", () => {
  it("reads Prisma models with relations, enums and rules", () => {
    const [user, post] = parsePrisma([{ path: "prisma/schema.prisma", text: prisma }]);
    expect(user).toMatchObject({ name: "User", kind: "model", source: "prisma", file: "prisma/schema.prisma" });
    expect(user.fields).toEqual([
      { name: "id", type: "String", required: true, unique: true },
      { name: "email", type: "String", required: true, unique: true },
      { name: "role", type: "enum", options: ["USER", "ADMIN"], required: true },
      { name: "posts", type: "relation", relationTo: ["Post"], list: true },
      { name: "bio", type: "String" },
    ]);
    expect(post.fields.find((f) => f.name === "author")).toEqual({ name: "author", type: "relation", relationTo: ["User"], required: true });
  });

  it("survives braces and // in strings, Unsupported types, and schemas split over files", () => {
    const [user, post] = parsePrisma([
      { path: "prisma/schema/user.prisma", text: 'model User {\n  id    Int    @id // the key\n  prefs Json   @default("{}")\n  site  String @default("https://x.nl")\n  geo   Unsupported("point")?\n  role  Role\n  posts Post[]\n}\n' },
      { path: "prisma/schema/post.prisma", text: "model Post {\n  id Int @id\n  author User @relation(fields: [authorId], references: [id])\n  authorId Int\n}\nenum Role {\n  USER\n  ADMIN @map(\"admin\")\n}\n" },
    ]);
    expect(user.fields.map((f) => f.name)).toEqual(["id", "prefs", "site", "geo", "role", "posts"]);
    expect(user.fields.find((f) => f.name === "geo")).toEqual({ name: "geo", type: "Unsupported" });
    expect(user.fields.find((f) => f.name === "role")).toMatchObject({ type: "enum", options: ["USER", "ADMIN"] });
    expect(user.fields.find((f) => f.name === "posts")).toMatchObject({ relationTo: ["Post"], list: true });
    expect(post).toMatchObject({ file: "prisma/schema/post.prisma" });
    expect(post.fields.find((f) => f.name === "author")).toMatchObject({ relationTo: ["User"] });
  });

  it("reads Payload fields in rows and tabs, with relations and options", () => {
    const [invoices] = payloadTablesOf([
      {
        path: "collections/Invoices.ts",
        text: `import type { CollectionConfig } from "payload";
export const Invoices: CollectionConfig = {
  slug: "invoices",
  versions: { drafts: { autosave: true } },
  fields: [
    { name: "number", type: "text", unique: true, required: true },
    { type: "row", fields: [{ name: "customer", type: "relationship", relationTo: "customers" }, { name: "lines", type: "relationship", relationTo: ["products", "services"], hasMany: true }] },
    { name: "status", type: "select", options: ["concept", { label: "Open", value: "open" }] },
    { type: "tabs", tabs: [{ label: "Extra", fields: [{ name: "note", type: "textarea" }] }, { name: "meta", fields: [] }] },
    { name: "story", type: "group", label: "Het verhaal", fields: [{ type: "row", fields: [{ name: "heading", type: "text", label: { en: "Heading", nl: "Kop" } }] }, { name: "body", type: "richText", label: false }] },
    { name: "gallery", type: "array", maxRows: 4, fields: [{ name: "image", type: "upload", relationTo: "media", required: true }] },
    { name: "slug", type: "text", required: true, hooks: { beforeValidate: [] }, maxLength: 60 },
    { name: "url", type: "text", required: true, admin: { condition: (_, s) => s.type === "custom" } },
    { type: "tabs", tabs: [{ name: "seo", fields: [{ name: "title", type: "text" }] }] },
  ],
};`,
      },
    ]);
    expect(invoices.fields).toEqual([
      { name: "number", type: "text", required: true, unique: true },
      { name: "customer", type: "relationship", relationTo: ["customers"] },
      { name: "lines", type: "relationship", relationTo: ["products", "services"], list: true },
      { name: "status", type: "select", options: ["concept", "open"] },
      { name: "note", type: "textarea" },
      { name: "meta", type: "group" },
      { name: "story", type: "group", label: "Het verhaal", fields: [{ name: "heading", type: "text", label: "Heading" }, { name: "body", type: "richText" }] },
      { name: "gallery", type: "array", maxRows: 4, fields: [{ name: "image", type: "upload", relationTo: ["media"], required: true }] },
      { name: "slug", type: "text", required: true, filled: true, maxLength: 60 },
      { name: "url", type: "text", required: true, filled: true },
      { name: "seo", type: "group", fields: [{ name: "title", type: "text" }] },
    ]);
    expect(parseFile("collections/D.ts", `export const D: CollectionConfig = { slug: "d", versions: { drafts: { autosave: true } }, fields: [] };`).collections[0].drafts).toBe(true);
    expect(parseFile("collections/E.ts", `export const E: CollectionConfig = { slug: "e", versions: { drafts: false }, fields: [] };`).collections[0].drafts).toBeUndefined();
  });

  it("reads collections and globals typed with a generic, as Payload's website template writes them", () => {
    const sf = parseFile("collections/Pages.ts", `export const Pages: CollectionConfig<'pages'> = { slug: "pages", fields: [{ name: "hero", type: "upload", relationTo: "media" }] };
export const Header = { slug: "header", fields: [] } satisfies GlobalConfig<"header">;
export const Other: CollectionConfigLike = { slug: "other", fields: [] };`);
    expect(sf.collections.map((c) => [c.slug, !!c.global, c.fields.length])).toEqual([
      ["pages", false, 1],
      ["header", true, 0],
    ]);
  });

  it("reads options from a constant in the same file, all or nothing", () => {
    const field = (options: string) => `{ name: "f${options.length}", type: "select", options: ${options} }`;
    const [projects] = payloadTablesOf([
      {
        path: "collections/Projects.ts",
        text: `import type { CollectionConfig } from "payload";
import { OTHER } from "./other";
export const CATEGORIES = [{ label: "Website", value: "website" }, { label: "Webshop", value: "webshop" }] as const;
const FITS = ["cover", "contain"];
export const Projects: CollectionConfig = {
  slug: "projects",
  fields: [${["[...CATEGORIES]", "FITS", '["x", ...FITS]', '["x", ...OTHER]', "OTHER.map((o) => o.value)"].map(field).join(", ")}],
};`,
      },
    ]);
    expect(projects.fields.map((f) => f.options)).toEqual([["website", "webshop"], ["cover", "contain"], ["x", "cover", "contain"], undefined, undefined]);
  });

  it("names what differs from another branch", () => {
    const here = parsePrisma([{ path: "prisma/schema.prisma", text: prisma }]);
    const there = parsePrisma([{ path: "prisma/schema.prisma", text: prisma.replace("bio     String?", "vat     Decimal").replace("title    String", "title    Int").replace("enum Role", "model Tag {\n id Int @id\n}\nenum Role") }]);
    const diff = diffTables(here, there, "staging");
    expect(diff.changes).toEqual({
      User: [
        { field: "bio", change: "only-here", here: "String" },
        { field: "vat", change: "only-there", there: "Decimal required" },
      ],
      Post: [{ field: "title", change: "type", here: "String required", there: "Int required" }],
    });
    expect(diff.onlyThere.map((t) => t.name)).toEqual(["Tag"]);
    expect(diff.onlyHere).toEqual([]);
  });
});

// One migration per string, in this order.
const supabase = (...sql: string[]) => parseSupabase(sql.map((text, i) => ({ path: `supabase/migrations/000${i + 1}_x.sql`, text })));
const fieldsOf = (...sql: string[]) => Object.fromEntries(supabase(...sql).map((t) => [t.name, t.fields]));

describe("Supabase migrations", () => {
  it("adds them up to tables with types, enums, relations and rules", () => {
    const [teams, members, log] = supabase(
      `-- a comment; with create table fake (id int);
      create type public.role_t as enum ('owner', 'it''s; me');
      create table public.teams (
        id uuid primary key default gen_random_uuid(),
        slug text not null unique default 'a, b; (not null',
        price numeric(10, 2) check (price is not null and price > 0),
        tags text[] not null default '{}'
      );
      create table public.members (
        id bigint generated always as identity,
        team_id uuid not null references public.teams (id) on delete cascade,
        user_id uuid references auth.users (id), -- not null
        role public.role_t not null default 'owner',
        primary key (id),
        unique (team_id, user_id)
      );
      create function public.f() returns void language sql as $$ create table inside (id int); drop table public.teams; $$;`,
      `create table private.log (id serial);`,
    );
    expect(teams).toMatchObject({ name: "teams", kind: "table", source: "supabase", file: "supabase/migrations/0001_x.sql" });
    expect(teams.fields).toEqual([
      { name: "id", type: "uuid", required: true, unique: true },
      { name: "slug", type: "text", required: true, unique: true },
      { name: "price", type: "numeric(10, 2)" },
      { name: "tags", type: "text", required: true, list: true },
    ]);
    expect(members.fields).toEqual([
      { name: "id", type: "bigint", required: true, unique: true },
      { name: "team_id", type: "uuid", relationTo: ["teams"], required: true },
      { name: "user_id", type: "uuid", relationTo: ["auth.users"] },
      { name: "role", type: "role_t", options: ["owner", "it's; me"], required: true },
    ]);
    expect(log).toMatchObject({ name: "private.log", file: "supabase/migrations/0002_x.sql", fields: [{ name: "id", type: "serial", required: true }] });
  });

  it("follows what later migrations change", () => {
    const start = `create type status as enum ('open', 'done');
      create table a (id int primary key, old text, gone text, n int not null, s status);
      create table b (id int primary key, a_id int references a);
      create table c (id int, b_id int references b);`;
    const got = fieldsOf(
      start,
      `alter table a rename column old to new;
      alter table a drop column gone, alter column n drop not null, alter column n type bigint using n::bigint, add column if not exists extra text not null default '', add column if not exists id text;
      alter type status add value if not exists 'busy' before 'done';
      alter type status rename value 'open' to 'new';
      create table if not exists a (nothing int);
      alter table a rename to items;
      drop table if exists b cascade;`,
    );
    expect(got).toEqual({
      items: [
        { name: "id", type: "int", required: true, unique: true },
        { name: "new", type: "text" },
        { name: "n", type: "bigint" },
        { name: "s", type: "status", options: ["new", "busy", "done"] },
        { name: "extra", type: "text", required: true },
      ],
      c: [{ name: "id", type: "int" }, { name: "b_id", type: "int" }],
    });
    // A new version sorts after the old one, whatever order the files come in.
    expect(parseSupabase([{ path: "supabase/migrations/2_b.sql", text: "drop table a;" }, { path: "supabase/migrations/1_a.sql", text: start }]).map((t) => t.name)).toEqual(["b", "c"]);
  });

  it("reads what supabase db pull and db diff write", () => {
    const got = fieldsOf(
      `CREATE TYPE "public"."Kind" AS ENUM ('x');
      CREATE TABLE IF NOT EXISTS "public"."Orders" ("id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL, "at" timestamp with time zone DEFAULT "now"(), "kind" "public"."Kind", "code" character varying(20));
      ALTER TABLE "public"."Orders" OWNER TO "postgres";
      ALTER TABLE ONLY "public"."Orders" ADD CONSTRAINT "Orders_pkey" PRIMARY KEY ("id");
      create table "public"."lines" ("id" bigint not null, "order_id" uuid, "sku" text);
      CREATE UNIQUE INDEX lines_pkey ON public.lines USING btree (id);
      CREATE UNIQUE INDEX lines_sku ON public.lines USING btree (sku) WHERE (sku IS NOT NULL);
      alter table "public"."lines" add constraint "lines_pkey" PRIMARY KEY using index "lines_pkey";
      alter table "public"."lines" add constraint "lines_order_id_fkey" FOREIGN KEY (order_id) REFERENCES "Orders"(id) ON DELETE CASCADE not valid;`,
      `alter type "public"."Kind" rename to "Kind__old";
      create type "public"."Kind" as enum ('x', 'y');
      alter table "public"."Orders" alter column "kind" type "public"."Kind" using "kind"::text::"public"."Kind";
      drop type "public"."Kind__old";`,
    );
    expect(got).toEqual({
      Orders: [
        { name: "id", type: "uuid", required: true, unique: true },
        { name: "at", type: "timestamp with time zone" },
        { name: "kind", type: "Kind", options: ["x", "y"] },
        { name: "code", type: "character varying(20)" },
      ],
      lines: [{ name: "id", type: "bigint", required: true, unique: true }, { name: "order_id", type: "uuid", relationTo: ["Orders"] }, { name: "sku", type: "text" }],
    });
    // Dropping the constraint drops the rule.
    expect(fieldsOf("create table a (id int, x int unique references a, y int);", "alter table a drop constraint a_x_key; alter table a drop constraint a_x_fkey, add constraint u unique (y);").a).toEqual([
      { name: "id", type: "int" },
      { name: "x", type: "int" },
      { name: "y", type: "int", unique: true },
    ]);
  });

  it("keeps the policies that are left, with their command, roles and conditions", () => {
    const table = "create table a (id int); alter table a enable row level security;";
    const [a] = supabase(
      `${table}
      create policy "Members; to read (all)" on public.a for select to authenticated, "service role" using (
        exists (select 1 from a where x = 'with check (no)')
      );
      create policy everything on a;
      create policy no on a as restrictive for update using (true) with check (false);
      create policy gone on a using (true);
      create policy again on a for delete using (old);
      create policy logo on storage.objects for select using (true);`,
      `drop policy if exists gone on public.a; drop policy again on a; create policy again on a for insert with check (new);
      alter policy no on a to anon with check (id = 1); alter policy everything on a rename to "All of it";`,
    );
    expect(a.rls).toBe(true);
    const file = "supabase/migrations/0002_x.sql";
    expect(a.policies).toEqual([
      { name: "Members; to read (all)", command: "select", roles: ["authenticated", "service role"], using: "exists (select 1 from a where x = 'with check (no)')", file: "supabase/migrations/0001_x.sql" },
      { name: "All of it", command: "all", roles: ["public"], file },
      { name: "no", command: "update", roles: ["anon"], restrictive: true, using: "true", check: "id = 1", file },
      { name: "again", command: "insert", roles: ["public"], check: "new", file },
    ]);
    expect(supabase(table, "alter table a disable row level security;")[0].rls).toBe(false);
  });

  it("does not guess about access that a do block sets", () => {
    const tables = "create table a (id int); create table b (id int); alter table b enable row level security; create policy p on b using (true);";
    const rls = (block: string) => supabase(tables, block).map((t) => t.rls);
    expect(rls("do $$ begin execute format('alter table %I enable row level security', 'a'); end $$;")).toEqual([undefined, true]);
    expect(rls("do $$ begin create policy x on public.a using (true); end $$;")).toEqual([undefined, true]);
    expect(rls("do $$ begin create policy x on storage.objects using (true); end $$;")).toEqual([false, true]);
  });

  it("does not say RLS is off when an event trigger turns it on, and keeps what is known", () => {
    const [a, b] = supabase(
      "create table a (id int); create table b (id int); alter table b enable row level security;",
      "create function auto_rls() returns event_trigger language plpgsql as $$ begin execute format('alter table %s enable row level security', 'x'); end $$;",
    );
    expect([a.rls, b.rls]).toEqual([undefined, true]);
  });

  it("reads arrays with commas, comments in comments and every form of a unique index", () => {
    const [a, b] = supabase(
      `create table a (id int, roles text[] default array['a', 'b'] not null, t text[] default array['x','y'] references b, e text, f text, g text);
      /* old /* note */ don't; alter table a drop column id; */ create table b (id int);
      alter table a add column n text[] default array['q', 'r'] not null;
      create unique index on a (e); create unique index f_idx on a using btree (f text_ops desc nulls last); create unique index g_idx on a (g);
      drop index if exists nothing, g_idx; /* never ends; drop table b;`,
    );
    expect(b.name).toBe("b");
    expect(a.fields).toEqual([
      { name: "id", type: "int" },
      { name: "roles", type: "text", required: true, list: true },
      { name: "t", type: "text", relationTo: ["b"], list: true },
      { name: "e", type: "text", unique: true },
      { name: "f", type: "text", unique: true },
      { name: "g", type: "text" },
      { name: "n", type: "text", required: true, list: true },
    ]);
  });

  it("stays quick on text made to slow it down", () => {
    const start = performance.now();
    supabase(`create table a (id int${" ".repeat(60_000)}x)`, "/* ".repeat(100_000));
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("names columns and access that differ from another branch", () => {
    const base = "create table a (id int); alter table a enable row level security; create policy read on a for select using (true); create policy old on a;";
    const diff = diffTables(supabase(base, "alter table a add column n int; drop policy read on a; create policy read on a for select using (false); drop policy old on a; alter table a disable row level security;"), supabase(base), "main");
    expect(diff.changes).toEqual({
      a: [
        { field: "n", change: "only-here", here: "int" },
        { field: "row level security", change: "type", here: "off", there: "on", access: true },
        { field: "read", change: "type", here: "select for public", there: "select for public", access: true },
        { field: "old", change: "only-there", there: "all for public", access: true },
      ],
    });
    expect(diffTables(supabase(base), supabase(base), "main").changes).toEqual({});
  });
});
