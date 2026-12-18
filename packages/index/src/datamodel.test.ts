import { describe, expect, it } from "vitest";
import { parseFile } from "./parse.ts";
import { diffTables, parsePrisma, payloadTablesOf } from "./datamodel.ts";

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
