import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { formatDataModel, readDataModel } from "./datamodel.ts";

const orders = (extra = "") => `import type { CollectionConfig } from "payload";
export default { slug: "orders", fields: [{ name: "customer", type: "relationship", relationTo: "customers" }, { name: "total", type: "number" }${extra}] } satisfies CollectionConfig;`;

it.each(["", "site"])("reads Prisma from disk, compares with a branch through git, and answers in short lines (folder in the repository: %j)", async (folder) => {
  const repo = mkdtempSync(join(tmpdir(), "rigora-db-"));
  const root = join(repo, folder);
  mkdirSync(root, { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "T");
  mkdirSync(join(root, "collections"));
  mkdirSync(join(root, "prisma"));
  writeFileSync(join(root, "collections", "Orders.ts"), orders());
  writeFileSync(join(root, "collections", "Pages.ts"), `export const Pages = { slug: "pages", fields: [] } satisfies CollectionConfig;`);
  writeFileSync(join(root, "prisma", "schema.prisma"), "model Log {\n  id Int @id\n}\n");
  const migrations = join(root, "supabase", "migrations");
  mkdirSync(migrations, { recursive: true });
  writeFileSync(join(migrations, "0001_start.sql"), "create table public.notes (id uuid primary key);\nalter table public.notes enable row level security;\ncreate policy read on public.notes for select using (true);\n");
  writeFileSync(join(migrations, "README.sql"), "create table not_a_migration (id int);\n");
  git("add", "-A");
  git("commit", "-qm", "staging state");
  git("branch", "staging");
  // Here: a new field on orders, no pages collection.
  writeFileSync(join(root, "collections", "Orders.ts"), orders(`, { name: "vat", type: "number" }`));
  writeFileSync(join(migrations, "0002_more.sql"), `alter table notes add column body text;\ndrop policy read on notes;\ncreate policy read on notes for select to authenticated using (${"x".repeat(300)});\ncreate table tags (id int);\n`);

  const collections = [{ slug: "orders", file: "collections/Orders.ts", fields: [{ name: "customer", type: "relationship", relationTo: ["customers"] }, { name: "total", type: "number" }, { name: "vat", type: "number" }] }];
  const model = await readDataModel(root, collections, "staging");
  expect(model.tables.map((t) => `${t.source}:${t.name}`)).toEqual(["payload:orders", "prisma:Log", "supabase:notes", "supabase:tags"]);
  expect(model.compare).toMatchObject({ ref: "staging", changes: { orders: [{ field: "vat", change: "only-here" }] }, onlyHere: ["tags"] });
  expect(model.compare!.onlyThere.map((t) => t.name)).toEqual(["pages"]);

  const text = formatDataModel(model);
  expect(text.split("\n")[0]).toBe("4 tables (Payload 1, Prisma 1, Supabase 2). Read only.");
  expect(text).toContain("orders.vat  only here (number)");
  expect(formatDataModel({ tables: Array.from({ length: 70 }, (_, i) => ({ name: `t${i}`, kind: "model" as const, source: "prisma" as const, file: "schema.prisma", fields: [] })) }).split("\n")).toHaveLength(62);
  expect(text).toContain("pages  table only on staging (collections/Pages.ts)");
  expect(text).toMatch(/^tags +table +1 fields {2}RLS off {2}supabase\/migrations\/0002_more\.sql$/m);
  expect(text).toContain("notes.read  select for authenticated here, select for public on staging");
  expect(formatDataModel(model, "notes")).toContain(`Row level security: on\nread  select for authenticated  using (${"x".repeat(200)}…)  supabase/migrations/0002_more.sql\nDifferences with staging:\nnotes.body  only here (text)`);
  expect(formatDataModel(model, "orders")).toContain("customer  relationship  → customers");
  await expect(readDataModel(root, collections, "--output=x")).rejects.toThrow("Unknown branch");
  await expect(readDataModel(root, collections, "nope")).rejects.toThrow("Unknown branch");
});
