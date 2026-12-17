import { describe, expect, it } from "vitest";
import { payloadIssues } from "./payloadChecks.ts";

const collection = (body: string, type = "CollectionConfig") => `import type { ${type} } from "payload";\nexport const C: ${type} = {\n  slug: "posts",\n${body}\n};\n`;
const keys = (text: string, path = "collections/Posts.ts") => payloadIssues(path, text).map((i) => `${i.key} ${i.severity}`);

describe("payloadIssues: open write access", () => {
  it("finds update and delete open to everyone as an error, with the line of access", () => {
    const [issue, ...rest] = payloadIssues("collections/Posts.ts", collection(`  access: { read: () => true, update: () => true, delete: ({ req }) => true },\n  fields: [],`));
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ key: "payload:open-write:collections/Posts.ts#posts", source: "payload", severity: "error", title: "Iedereen kan posts wijzigen en verwijderen", area: "database", place: { file: "collections/Posts.ts", line: 4 } });
    expect(issue.fix).toContain("({ req }) => Boolean(req.user)");
  });

  it("finds a return-true function, a shorthand and a name for one in the same file", () => {
    const text = `const anyone = () => true;\nfunction open() { return true }\n` + collection(`  access: { create: anyone, update() { return true }, delete: open },\n  fields: [],`);
    expect(payloadIssues("c.ts", text)[0].title).toBe("Iedereen kan posts aanmaken, wijzigen en verwijderen");
    const shorthand = `const update = () => true;\n` + collection(`  access: { update },\n  fields: [],`);
    expect(keys(shorthand)).toEqual(["payload:open-write:collections/Posts.ts#posts error"]);
  });

  it("makes create alone a warning with a key of its own, so ignoring it never hides an open update", () => {
    const [issue] = payloadIssues("c.ts", collection(`  access: { create: () => true },\n  fields: [],`));
    expect(issue).toMatchObject({ key: "payload:open-create:c.ts#posts", severity: "warning" });
    expect(issue.fix).toContain("formulier");
    expect(keys(collection(`  access: { create: () => true, update: () => true },\n  fields: [],`))).toEqual(["payload:open-write:collections/Posts.ts#posts error"]);
  });

  it("leaves an open read, a checked user, a function from another file and a global's read alone", () => {
    const checked = collection(`  access: { read: () => true, create: ({ req }) => Boolean(req.user), update: ({ req: { user } }) => !!user, delete: () => false },\n  fields: [],`);
    expect(keys(checked)).toEqual([]);
    expect(keys(`import { anyone } from "../access/anyone";\n` + collection(`  access: { update: anyone },\n  fields: [],`))).toEqual([]);
    expect(keys(collection(`  access: { read: () => true },\n  fields: [],`, "GlobalConfig"))).toEqual([]);
    expect(keys(collection(`  access: { update: () => true },\n  fields: [],`, "GlobalConfig"))).toEqual(["payload:open-write:collections/Posts.ts#posts error"]);
  });

  it("only reads Payload configs", () => {
    expect(keys(`export const x = { slug: "posts", access: { update: () => true } };`)).toEqual([]);
  });
});

describe("payloadIssues: secret", () => {
  const config = (secret: string) => `import { buildConfig } from "payload";\nexport default buildConfig({\n  collections: [],\n  secret: ${secret},\n});\n`;

  it("finds a secret in the code and a fixed fallback", () => {
    expect(payloadIssues("payload.config.ts", config(`"supersecret123"`))[0]).toMatchObject({ key: "payload:secret:payload.config.ts", severity: "error", title: "Payload-secret staat in de code", place: { line: 4 } });
    expect(payloadIssues("payload.config.ts", config(`process.env.PAYLOAD_SECRET || "dev-secret"`))[0].title).toBe("Payload-secret valt terug op een vaste tekst");
    expect(keys(config("process.env.PAYLOAD_SECRET ?? `fallback`"), "payload.config.ts")).toEqual(["payload:secret:payload.config.ts error"]);
  });

  it("leaves the environment alone, also with the template's empty fallback", () => {
    for (const s of ["process.env.PAYLOAD_SECRET", `process.env.PAYLOAD_SECRET || ""`, `process.env.PAYLOAD_SECRET ?? ''`, "process.env.PAYLOAD_SECRET!", "getSecret()"]) expect(keys(config(s), "payload.config.ts")).toEqual([]);
  });
});

describe("payloadIssues: alt text of uploads", () => {
  const media = (fields: string, upload = "true") => collection(`  upload: ${upload},\n  fields: [${fields}],`).replace(`slug: "posts"`, `slug: "media"`);

  it("finds an upload without an alt field, and one whose alt is not required", () => {
    expect(payloadIssues("c.ts", media(`{ name: "caption", type: "text" }`))[0]).toMatchObject({ key: "payload:upload-alt:c.ts#media", severity: "warning", title: "media: uploads zonder alt-tekst" });
    expect(keys(media(""))).toHaveLength(1);
    expect(keys(collection(`  upload: true,`))).toHaveLength(1); // no fields at all
    expect(payloadIssues("c.ts", media(`{ name: "alt", type: "text" }`))[0].fix).toContain("migratie");
    expect(payloadIssues("c.ts", media(`{ name: "alt", type: "text" }`))[0].title).toBe("media: alt-tekst is niet verplicht");
    expect(keys(media(`{ name: "caption", type: "text" }`, `{ staticDir: "media", mimeTypes: ["image/*"] }`))).toHaveLength(1);
  });

  it("leaves a required alt, a spread, uploads that hold no images and other collections alone", () => {
    expect(keys(media(`{ name: "alt", type: "text", required: true }`))).toEqual([]);
    expect(keys(media(`...sharedFields`))).toEqual([]);
    expect(keys(collection(`  upload: true,\n  fields: sharedFields,`))).toEqual([]);
    expect(keys(media(`{ name: "title", type: "text" }`, `{ mimeTypes: ["application/pdf"] }`))).toEqual([]);
    expect(keys(media(`{ name: "title", type: "text" }`, "false"))).toEqual([]);
    expect(keys(collection(`  fields: [{ name: "title", type: "text" }],`))).toEqual([]);
  });
});

describe("payloadIssues: drafts", () => {
  const page = (rest: string, fields = `{ name: "slug", type: "text" }, { name: "content", type: "richText" }`) => collection(`  access: { read: () => true },\n${rest}  fields: [${fields}],`);

  it("finds public content with a slug and rich text but no drafts", () => {
    expect(payloadIssues("c.ts", page(""))[0]).toMatchObject({ key: "payload:no-drafts:c.ts#posts", severity: "warning", title: "posts: wijzigingen staan meteen live" });
    expect(payloadIssues("c.ts", page(""))[0].fix).toContain("_status 'published'");
    expect(keys(page(`  versions: { drafts: false },\n`))).toHaveLength(1);
    expect(keys(page("", `...slugField(), { name: "body", type: "group", fields: [{ name: "text", type: "richText" }] }`))).toHaveLength(1);
  });

  it("leaves drafts, a closed read, no slug and no rich text alone", () => {
    expect(keys(page(`  versions: { drafts: true },\n`))).toEqual([]);
    expect(keys(page(`  versions: { drafts: { autosave: true } },\n`))).toEqual([]);
    expect(keys(collection(`  fields: [{ name: "slug", type: "text" }, { name: "content", type: "richText" }],`))).toEqual([]);
    expect(keys(page("", `{ name: "content", type: "richText" }`))).toEqual([]);
    expect(keys(page("", `{ name: "slug", type: "text" }`))).toEqual([]);
  });
});
