import type { Http } from "@rigora/adapters";
import type { Collection } from "@rigora/protocol";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { cleanValue, listMediaOf, readChoicesOf, readMediaOf, readRecord, saveRecord, uploadMedia } from "./content.ts";
import { editable, fieldLabel, gallery } from "./contentFields.ts";

// Plan 0057: rich text, groups, lists and photos on the Content screen.
const collections: Collection[] = [
  {
    slug: "projects",
    file: "src/collections/Projects.ts",
    fields: [
      { name: "title", type: "text" },
      { name: "cover", type: "upload", relationTo: ["media"] },
      { name: "story", type: "group", fields: [{ name: "heading", type: "text" }, { name: "body", type: "richText" }, { name: "views", type: "number", readOnly: true }] },
      { name: "gallery", type: "array", fields: [{ name: "image", type: "upload", relationTo: ["media"], required: true }] },
      { name: "links", type: "relationship", relationTo: ["projects"], list: true, label: "Zie ook" },
      { name: "owner", type: "relationship", relationTo: ["projects", "media"] },
    ],
  },
  { slug: "media", file: "src/collections/Media.ts", fields: [{ name: "alt", type: "text", required: true }] },
];
const text = (s: string) => ({ type: "paragraph", direction: "ltr", format: "", indent: 0, version: 1, children: [{ type: "text", text: s, format: 0, detail: 0, mode: "normal", style: "", version: 1 }] });
const upload = { type: "upload", relationTo: "media", value: 5, version: 3 };
const body = { root: { type: "root", direction: "ltr", format: "", indent: 0, version: 1, children: [text("Eerst."), upload, text("Daarna.")] } };

function setup() {
  const root = mkdtempSync(join(tmpdir(), "rigora-rich-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3006" } }));
  mkdirSync(join(root, "src", "collections"), { recursive: true });
  writeFileSync(join(root, "src", "collections", "Projects.ts"), `export const Projects = { slug: "projects", fields: [] };\n`);
  const calls: { method: string; url: string; body?: any; form?: FormData }[] = [];
  let project: Record<string, unknown> = {
    id: 1,
    title: "Bakkerij",
    cover: 5,
    story: { heading: "Kop", body, views: 9, extra: "onbekend" },
    gallery: [
      { id: "r1", image: 5 },
      { id: "r2", image: 6 },
    ],
    updatedAt: "2026-12-01T10:00:00.000Z",
  };
  const http: Http = async (url, init) => {
    const form = init?.body instanceof FormData ? init.body : undefined;
    const sent = init?.body && !form ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", url, body: sent, form });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    const u = new URL(url);
    if (u.pathname === "/api/access") return json(200, { collections: { projects: { fields: true }, media: { fields: true } } });
    if (u.pathname === "/api/users/login") return json(200, { token: "jwt" });
    if (u.pathname === "/api/projects/1" && init?.method === "PATCH") return json(200, { doc: (project = { ...project, ...sent, updatedAt: "2026-12-02T10:00:00.000Z" }) });
    if (u.pathname === "/api/projects/1") return json(200, project);
    if (u.pathname === "/api/projects") {
      const all = [{ id: 1, title: "Bakkerij" }, { id: 2, title: "Molenhof" }, { id: 3, title: "Lindelaan" }];
      const ids = u.searchParams.get("where[id][in]")?.split(",");
      const like = u.searchParams.get("where[title][like]")?.toLowerCase();
      const docs = all.filter((d) => (!ids || ids.includes(String(d.id))) && (!like || d.title.toLowerCase().includes(like)));
      return json(200, { docs, totalDocs: docs.length, totalPages: 1, page: 1 });
    }
    if (u.pathname === "/api/media/5") return json(200, { id: 5, filename: "zaak.jpg", width: 1200, height: 800, alt: "De zaak", url: "/api/media/file/zaak.jpg", updatedAt: "x" });
    if (u.pathname === "/api/media/9") return json(200, { id: 9, filename: "nieuw.png", alt: "Nieuw", url: "/api/media/file/nieuw.png", updatedAt: "y" });
    if (u.pathname === "/api/media" && init?.method === "POST") return json(201, { doc: { id: 9 } });
    if (u.pathname === "/api/media") return json(200, { docs: [{ id: 5, filename: "zaak.jpg" }], totalDocs: 1, totalPages: 1, page: 1 });
    if (u.pathname.startsWith("/api/media/file/")) return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/jpeg" } });
    return json(404, { errors: [{ message: "Not Found" }] });
  };
  return { root, http, calls };
}
const secret = { email: "jij@example.com", password: "goed" };

it("edits rich text, photos, groups and lists whose fields the index knows", () => {
  const [p] = collections;
  expect(p.fields.filter(editable).map((f) => f.name)).toEqual(["title", "cover", "story", "gallery", "links"]);
  expect(fieldLabel(p.fields[4])).toBe("Zie ook");
  expect(fieldLabel(p.fields[2])).toBe("Story");
  expect(editable({ name: "x", type: "upload", relationTo: ["a", "b"] })).toBe(false); // polymorphic: in Payload
  expect(editable({ name: "x", type: "group" })).toBe(false); // fields unknown
  expect(gallery(p.fields[3])).toBe(true);
  expect(gallery(p.fields[2])).toBe(false);
});

it("shows rich text as Markdown, also inside a group, and saves only what changed", async () => {
  const { root, http, calls } = setup();
  const doc = await readRecord(root, collections, "local", { collection: "projects", id: "1" }, secret, http);
  expect(doc.story).toEqual({ heading: "Kop", body: "Eerst.\n\n<!-- upload 1 -->\n\nDaarna.", views: 9, extra: "onbekend" });

  // The same Markdown back: nothing to save.
  await saveRecord(root, collections, "local", { collection: "projects", id: "1", base: "2026-12-01T10:00:00.000Z", values: { story: doc.story } }, secret, http);
  expect(calls.some((c) => c.method === "PATCH")).toBe(false);

  // A changed paragraph: the upload node stays as it was, read-only and unknown fields keep Payload's value.
  const edited = { ...(doc.story as object), body: "Eerst, nu langer.\n\n<!-- upload 1 -->\n\nDaarna.", views: 100, extra: "anders" };
  const saved = await saveRecord(root, collections, "local", { collection: "projects", id: "1", base: "2026-12-01T10:00:00.000Z", values: { story: edited } }, secret, http);
  const patch = calls.find((c) => c.method === "PATCH")!.body;
  expect(Object.keys(patch)).toEqual(["story"]);
  expect(patch.story.views).toBe(9);
  expect(patch.story.extra).toBe("onbekend");
  expect(patch.story.body.root.children[0].children[0].text).toBe("Eerst, nu langer.");
  expect(patch.story.body.root.children[1]).toEqual(upload);
  expect((saved.story as { body: string }).body).toBe("Eerst, nu langer.\n\n<!-- upload 1 -->\n\nDaarna.");
});

it("saves a gallery's rows by their id, new rows without one", () => {
  const f = collections[0].fields[3];
  const before = [
    { id: "r1", image: 5, caption: "blijft" },
    { id: "r2", image: 6 },
  ];
  expect(cleanValue(f, [{ id: "r2", image: 6 }, { image: 7 }, { id: "r1", image: 8 }], before)).toEqual([{ id: "r2", image: 6 }, { image: 7 }, { id: "r1", image: 8, caption: "blijft" }]);
  expect(() => cleanValue(f, [{ image: { $ne: 1 } }], before)).toThrow("geen geldige waarde");
  expect(() => cleanValue(f, "r1", before)).toThrow("geen geldige waarde");
  expect(cleanValue({ name: "x", type: "upload", relationTo: ["media"], list: true }, [5, "6a"])).toEqual([5, "6a"]);
  expect(() => cleanValue({ name: "x", type: "richText" }, "Nieuw", [{ children: [] }])).toThrow("geen Lexical");
  expect(cleanValue({ name: "x", type: "richText" }, [{ children: [] }], [{ children: [] }])).toEqual([{ children: [] }]); // Slate in a group, untouched
  expect(cleanValue({ name: "x", type: "richText" }, "  ", body)).toBe(null);
});

it("reads, lists and uploads photos only of a collection an upload field points to", async () => {
  const { root, http, calls } = setup();
  const one = await readMediaOf(root, collections, "local", { collection: "media", id: "5" }, secret, http);
  expect(one).toMatchObject({ id: 5, filename: "zaak.jpg", alt: "De zaak", thumb: "data:image/jpeg;base64,AQID" });
  expect(await listMediaOf(root, collections, "local", { collection: "media", search: "zaak" }, secret, http)).toEqual([{ value: 5, label: "zaak.jpg" }]);
  await expect(readMediaOf(root, collections, "local", { collection: "projects", id: "1" }, secret, http)).rejects.toThrow("Geen media-collectie");

  const file = { collection: "media", name: "../map/nieuw foto?.png", type: "image/png", data: Buffer.from([137, 80, 78, 71]).toString("base64") };
  await expect(uploadMedia(root, collections, "local", { ...file, type: "image/svg+xml" }, secret, http)).rejects.toThrow("Alleen een foto");
  await expect(uploadMedia(root, collections, "local", file, secret, http)).rejects.toThrow("alt-tekst");
  const made = await uploadMedia(root, collections, "local", { ...file, alt: "Nieuw" }, secret, http);
  expect(made).toMatchObject({ id: 9, filename: "nieuw.png" });
  const post = calls.find((c) => c.method === "POST" && c.url.includes("/api/media"))!;
  expect((post.form!.get("file") as File).name).toBe("nieuw foto_.png");
  expect(JSON.parse(String(post.form!.get("_payload")))).toEqual({ alt: "Nieuw" });
});

it("links records of a collection a relationship points to, by their title", async () => {
  const { root, http } = setup();
  expect(await readChoicesOf(root, collections, "local", { collection: "projects", search: "hof" }, secret, http)).toEqual([{ value: 2, label: "Molenhof" }]);
  expect(await readChoicesOf(root, collections, "local", { collection: "projects", ids: [3, 1, { $ne: 1 }] }, secret, http)).toEqual([
    { value: 1, label: "Bakkerij" },
    { value: 3, label: "Lindelaan" },
  ]);
  expect(await readChoicesOf(root, collections, "local", { collection: "projects", ids: [] }, secret, http)).toEqual([]);
  await expect(readChoicesOf(root, collections, "local", { collection: "media" }, secret, http)).rejects.toThrow("Geen gekoppelde collectie");
  const links = collections[0].fields[4];
  expect(cleanValue(links, [2, null, "3"])).toEqual([2, "3"]);
  expect(() => cleanValue(links, [{ relationTo: "projects", value: 2 }])).toThrow("Zie ook: geen geldige waarde");
});
