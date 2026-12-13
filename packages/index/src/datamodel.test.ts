import { describe, expect, it } from "vitest";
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
    const [user, post] = parsePrisma(prisma, "prisma/schema.prisma");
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

  it("reads Payload fields in rows and tabs, with relations and options", () => {
    const [invoices] = payloadTablesOf([
      {
        path: "collections/Invoices.ts",
        text: `import type { CollectionConfig } from "payload";
export const Invoices: CollectionConfig = {
  slug: "invoices",
  fields: [
    { name: "number", type: "text", unique: true, required: true },
    { type: "row", fields: [{ name: "customer", type: "relationship", relationTo: "customers" }, { name: "lines", type: "relationship", relationTo: ["products", "services"], hasMany: true }] },
    { name: "status", type: "select", options: ["concept", { label: "Open", value: "open" }] },
    { type: "tabs", tabs: [{ label: "Extra", fields: [{ name: "note", type: "textarea" }] }, { name: "meta", fields: [] }] },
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
    ]);
  });

  it("names what differs from another branch", () => {
    const here = parsePrisma(prisma, "prisma/schema.prisma");
    const there = parsePrisma(prisma.replace("bio     String?", "vat     Decimal").replace("title    String", "title    Int").replace("enum Role", "model Tag {\n id Int @id\n}\nenum Role"), "prisma/schema.prisma");
    const diff = diffTables(here, there, "staging");
    expect(diff.changes).toEqual({
      User: [
        { field: "bio", change: "only-here", here: "String" },
        { field: "vat", change: "only-there", there: "Decimal" },
      ],
      Post: [{ field: "title", change: "type", here: "String", there: "Int" }],
    });
    expect(diff.onlyThere.map((t) => t.name)).toEqual(["Tag"]);
    expect(diff.onlyHere).toEqual([]);
  });
});
