import type { Http } from "@rigora/adapters";
import type { Collection } from "@rigora/protocol";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { contentDraftAnswer, formatDoc, readContent } from "./content.ts";

// Plan 0061: rigora_content_draft saves only a draft version, never live, never an account.
const at = "2026-12-01T10:00:00.000Z";
const collections: Collection[] = [
  { slug: "projects", file: "src/collections/Projects.ts", drafts: true, fields: [{ name: "title", type: "text" }, { name: "summary", type: "textarea" }, { name: "body", type: "richText" }] },
  { slug: "notes", file: "src/collections/Notes.ts", fields: [{ name: "title", type: "text" }] },
  { slug: "events", file: "src/collections/Events.ts", drafts: true, fields: [{ name: "title", type: "text" }] },
  { slug: "users", file: "src/collections/Users.ts", auth: true, fields: [{ name: "email", type: "email" }] },
];
const secret = { email: "jij@example.com", password: "goed" };

function setup(body: unknown = { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text: "Al tekst" }] }] } }) {
  const root = mkdtempSync(join(tmpdir(), "rigora-draft-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3007" } }));
  mkdirSync(join(root, "src", "collections"), { recursive: true });
  writeFileSync(join(root, "src", "collections", "Events.ts"), `export const Events = { slug: "events", versions: { drafts: { schedulePublish: true } }, fields: [] };\n`);
  const sent: { url: URL; body: any }[] = [];
  const http: Http = async (url, init) => {
    const u = new URL(url);
    const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
    if (u.pathname === "/api/access") return json({ collections: { projects: { fields: true }, notes: { fields: true }, events: { fields: true }, users: { fields: true } } });
    if (u.pathname === "/api/users/login") return json({ token: "jwt" });
    if (u.pathname === "/api/projects/1" && init?.method === "PATCH") {
      const body = JSON.parse(String(init.body));
      sent.push({ url: u, body });
      return json({ doc: { id: 1, title: "Bakkerij", summary: body.summary, _status: "draft", updatedAt: "2026-12-02T10:00:00.000Z" } });
    }
    if (u.pathname === "/api/projects/1") return json({ id: 1, title: "Bakkerij", summary: "", body, _status: "published", updatedAt: at });
    if (u.pathname === "/api/notes/4") return json({ id: 4, title: "Zonder concepten", updatedAt: at });
    return json({ docs: [], totalDocs: 0, totalPages: 1, page: 1 });
  };
  return { root, http, sent };
}

it("saves an AI's change as a draft version, and refuses what could go live", async () => {
  const { root, http, sent } = setup();
  const answer = await contentDraftAnswer(root, collections, { collection: "projects", id: "1", base: at, values: { summary: "Een bakkerij in Delft." } }, secret, http);
  expect(answer).toMatch(/^Saved a draft of projects 1 \(summary\)/);
  expect(sent[0].url.searchParams.get("draft")).toBe("true");
  expect(sent[0].body).toEqual({ summary: "Een bakkerij in Delft.", _status: "draft" });
  expect(await contentDraftAnswer(root, collections, { collection: "notes", id: "4", base: at, values: { title: "x" } }, secret, http)).toMatch(/no drafts/);
  expect(await contentDraftAnswer(root, collections, { collection: "events", id: "1", base: at, values: { title: "x" } }, secret, http)).toMatch(/scheduled publishing/);
  expect(await contentDraftAnswer(root, collections, { collection: "users", id: "1", base: at, values: { email: "x@y.z" } }, secret, http)).toMatch(/accounts/);
  expect(await contentDraftAnswer(root, collections, { collection: "projects", id: "1", values: { title: "x" } }, secret, http)).toMatch(/base is required/);
  expect(await contentDraftAnswer(root, collections, { collection: "projects", id: "1", base: at, values: { body: "Nieuw" } }, secret, http)).toMatch(/^body: rich text can only be filled here while it is empty/);
  const plainUsers: Collection[] = [{ slug: "users", file: "src/collections/Users.ts", fields: [{ name: "name", type: "text" }] }];
  expect(await contentDraftAnswer(root, plainUsers, { collection: "users", id: "1", base: at, values: { name: "x" } }, secret, http)).toMatch(/accounts/);
  const withRows: Collection[] = [{ ...collections[0], fields: [...collections[0].fields, { name: "layout", type: "blocks", blocks: [{ slug: "hero" }] }] }, ...collections.slice(1)];
  expect(await contentDraftAnswer(root, withRows, { collection: "projects", id: "1", base: at, values: { layout: [{ blockType: "hero" }] } }, secret, http)).toMatch(/^layout: only text/);
  expect(await contentDraftAnswer(root, collections, { collection: "projects", id: "1", base: at, values: { title: "x" } }, undefined, http)).toMatch(/No Payload login/);
  await expect(contentDraftAnswer(root, collections, { collection: "projects", id: "1", base: "2026-01-01", values: { title: "x" } }, secret, http)).rejects.toThrow("intussen gewijzigd");
  expect(sent).toHaveLength(1);
});

it("fills rich text that Payload holds as an empty document", async () => {
  const { root, http, sent } = setup({ root: { type: "root", children: [{ type: "paragraph", children: [] }] } });
  expect(await contentDraftAnswer(root, collections, { collection: "projects", id: "1", base: at, values: { body: "Nieuw" } }, secret, http)).toMatch(/^Saved a draft/);
  expect(sent).toHaveLength(1);
});

it("shows one record with its full updatedAt, for base", async () => {
  const { root, http } = setup();
  const content = await readContent(root, collections.filter((c) => !c.auth), "local", secret, http);
  const c = content.state === "ready" ? content.collections.find((x) => x.slug === "projects")! : undefined!;
  expect(formatDoc(c, { id: 1, title: "Bakkerij", _status: "draft", updatedAt: at }).split("\n")[0]).toBe(`projects 1, a draft that is not live, updatedAt ${at}.`);
  const long = "Eerste alinea.\n\n" + "x".repeat(200);
  expect(formatDoc(c, { id: 1, title: "Bakkerij", summary: long, updatedAt: at })).toContain(`summary: ${JSON.stringify(long)}`); // never shortened
  expect(formatDoc(c, { id: 1, title: "x\u202ey", summary: "x".repeat(5000), updatedAt: at })).toMatch(/title: "xy"\nsummary: "x{200}" \(5000 characters, cut\)/);
});
