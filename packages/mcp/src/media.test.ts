import type { Http } from "@rigora/adapters";
import type { Collection } from "@rigora/protocol";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { deleteMedia, formatMedia, readLibrary, readMediaSummary, refs, saveMediaAlt } from "./media.ts";

// Plan 0062: the media library.
const collections: Collection[] = [
  {
    slug: "pages",
    file: "src/collections/Pages.ts",
    fields: [
      { name: "title", type: "text" },
      { name: "hero", type: "upload", relationTo: ["media"] },
      { name: "story", type: "group", fields: [{ name: "body", type: "richText" }] },
      { name: "gallery", type: "array", fields: [{ name: "image", type: "upload", relationTo: ["media"] }] },
      { name: "layout", type: "blocks" },
    ],
  },
  { slug: "posts", file: "src/collections/Posts.ts", fields: [{ name: "title", type: "text" }, { name: "cover", type: "upload", relationTo: ["media"] }] },
  { slug: "settings", file: "src/globals/Settings.ts", global: true, fields: [{ name: "logo", type: "upload", relationTo: ["media"] }] },
  { slug: "media", file: "src/collections/Media.ts", fields: [{ name: "alt", type: "text" }] },
];
const lexical = (...children: unknown[]) => ({ root: { type: "root", children } });
const pages = [
  { id: 1, title: "Home", hero: 1, story: { body: lexical({ type: "paragraph", children: [] }, { type: "upload", relationTo: "media", value: 2 }) }, gallery: [{ id: "r", image: 3 }], updatedAt: "a" },
  // a block's own fields are not in the index: every id-like value in it counts
  { id: 2, title: "Over ons", layout: [{ blockType: "mediaBlock", id: "b", media: 4 }], meta: { image: 5 }, updatedAt: "a" },
];
const media = [
  { id: 1, filename: "hero.jpg", width: 4000, height: 3000, filesize: 900_000, alt: "Hero", url: "/api/media/file/hero.jpg", updatedAt: "m1" },
  { id: 2, filename: "tekst.jpg", width: 800, height: 600, filesize: 2_000_000, alt: "", url: "/api/media/file/tekst.jpg", updatedAt: "m2" },
  { id: 8, filename: "oud.png", width: 300, height: 200, filesize: 10_000, alt: "", url: "/api/media/file/oud.png", updatedAt: "m8" },
  { id: 9, filename: "concept.png", width: 300, height: 200, filesize: 10_000, alt: "Concept", url: "/api/media/file/concept.png", updatedAt: "m9" },
];

function setup(opts: { closed?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), "rigora-media-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3007" } }));
  const calls: { method: string; url: string; body?: any }[] = [];
  const docs = [...media];
  const http: Http = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body && typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    const u = new URL(url);
    const list = (all: unknown[]) => json(200, { docs: all, totalDocs: all.length, totalPages: 1, page: 1 });
    if (u.pathname === "/api/access") return json(200, { collections: { pages: { fields: true }, posts: { fields: true }, media: { fields: true } } });
    if (u.pathname === "/api/users/login") return json(200, { token: "jwt" });
    if (opts.closed && u.pathname === `/api/${opts.closed}`) return json(403, { errors: [{ message: "Forbidden" }] });
    if (u.pathname === "/api/pages") return list(pages);
    // posts have drafts: the draft no longer shows photo 9, the published version still does
    if (u.pathname === "/api/posts") return list([{ id: 7, title: "Nieuws", cover: u.searchParams.get("draft") === "true" ? null : 9, _status: u.searchParams.get("draft") === "true" ? "draft" : "published" }]);
    if (u.pathname === "/api/globals/settings") return json(200, { id: 1, logo: 8, globalType: "settings" });
    if (u.pathname === "/api/media" && method === "GET") {
      const like = u.searchParams.get("where[filename][like]");
      return list(docs.filter((d) => !like || d.filename.includes(like)));
    }
    const one = /^\/api\/media\/(\w+)$/.exec(u.pathname);
    const doc = one && docs.find((d) => String(d.id) === one[1]);
    if (doc && method === "PATCH") return json(200, { doc: Object.assign(doc, JSON.parse(String(init!.body)), { updatedAt: "new" }) });
    if (doc && method === "DELETE") return (docs.splice(docs.indexOf(doc), 1), json(200, { doc, message: "Deleted" }));
    if (doc) return json(200, doc);
    if (u.pathname.startsWith("/api/media/file/")) return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/jpeg" } });
    return json(404, { errors: [{ message: "Not Found" }] });
  };
  return { root, http, calls };
}
const secret = { email: "jij@example.com", password: "goed" };

it("finds photos in known fields, rich text, blocks, links to more collections and fields the index does not know", () => {
  const found: unknown[] = [];
  refs(collections[0].fields, pages[0], "media", (v) => found.push(v));
  expect(found).toEqual([1, 2, 3]);
  found.length = 0;
  refs(collections[0].fields, pages[1], "media", (v) => found.push(v));
  expect(found).toContain(4);
  expect(found).toContain(5);
  found.length = 0;
  refs([{ name: "owner", type: "relationship", relationTo: ["pages", "media"] }], { owner: [{ relationTo: "pages", value: 6 }, { relationTo: "media", value: 7 }] }, "media", (v) => found.push(v));
  expect(found).toEqual([7]);
  found.length = 0;
  refs([{ name: "title", type: "text" }, { name: "views", type: "number" }], { id: 3, title: "4", views: 5, createdAt: "x" }, "media", (v) => found.push(v));
  expect(found).toEqual([]); // simple fields the index knows are never links
});

it("lists the files with thumbnail, size and where they are used, also in globals and published versions", async () => {
  const { root, http } = setup();
  const page = await readLibrary(root, collections, "local", {}, secret, http);
  expect(page.collections).toEqual(["media"]);
  expect(page.complete).toBe(true);
  const byName = Object.fromEntries(page.docs.map((d) => [d.filename, d]));
  expect(byName["hero.jpg"].uses).toEqual([{ collection: "pages", id: 1, title: "Home" }]);
  expect(byName["hero.jpg"].large).toBe(true); // 4000 px wide
  expect(byName["tekst.jpg"].large).toBe(true); // 2 MB
  expect(byName["tekst.jpg"].thumb).toMatch(/^data:image\/jpeg;base64,/);
  expect(byName["oud.png"].uses).toEqual([{ collection: "settings", title: "Settings" }]);
  expect(byName["concept.png"].uses).toEqual([{ collection: "posts", id: 7, title: "Nieuws" }]);
  expect(byName["oud.png"].large).toBe(false);
  const found = await readLibrary(root, collections, "local", { search: "oud" }, secret, http);
  expect(found.docs.map((d) => d.filename)).toEqual(["oud.png"]);
});

it("says when it could not check every record", async () => {
  const { root, http } = setup({ closed: "posts" });
  const page = await readLibrary(root, collections, "local", {}, secret, http);
  expect(page.complete).toBe(false);
});

it("deletes only a file nothing uses, after checking again", async () => {
  const extra = { id: 12, filename: "los.jpg", width: 10, height: 10, filesize: 1, alt: "", url: "/x", updatedAt: "z" };
  media.push(extra);
  try {
    const { root, http, calls } = setup();
    await expect(deleteMedia(root, collections, "local", { collection: "media", id: "1" }, secret, http)).rejects.toThrow("gebruikt in Home");
    await expect(deleteMedia(root, collections, "local", { collection: "media", id: "9" }, secret, http)).rejects.toThrow("gebruikt in Nieuws");
    await expect(deleteMedia(root, collections, "local", { collection: "pages", id: "1" }, secret, http)).rejects.toThrow("Geen media-collectie");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await deleteMedia(root, collections, "local", { collection: "media", id: "12" }, secret, http);
    expect(calls.filter((c) => c.method === "DELETE").map((c) => new URL(c.url).pathname)).toEqual(["/api/media/12"]);

    const closed = setup({ closed: "posts" });
    await expect(deleteMedia(closed.root, collections, "local", { collection: "media", id: "12" }, secret, closed.http)).rejects.toThrow("niet elk record");
    expect(closed.calls.some((c) => c.method === "DELETE")).toBe(false);
  } finally {
    media.pop();
  }
});

it("saves the alt text on the file, not over someone else's change", async () => {
  const { root, http, calls } = setup();
  await expect(saveMediaAlt(root, collections, "local", { collection: "media", id: "2", alt: "Tekst", base: "old" }, secret, http)).rejects.toThrow("intussen gewijzigd");
  const saved = await saveMediaAlt(root, collections, "local", { collection: "media", id: "2", alt: "Tekst", base: "m2" }, secret, http);
  expect(saved.alt).toBe("Tekst");
  expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ alt: "Tekst" }]);
  media[1].alt = "";
  media[1].updatedAt = "m2";
});

it("formats a short summary for MCP", async () => {
  const { root, http } = setup();
  const s = await readMediaSummary(root, collections, "local", {}, secret, http);
  const out = formatMedia(s);
  expect(out.split("\n")[0]).toContain("media: 4 files in Payload on http://localhost:3007");
  expect(out).toContain("0 not used");
  expect(out).toContain("2 without alt text, 2 large");
  expect(out).toContain("1 · hero.jpg · 4000×3000 · 879 KB · used 1× · large");
  expect(out).toContain("8 · oud.png · 300×200 · 10 KB · used 1× · no alt");
  expect(formatMedia(undefined)).toContain("No upload collections");
});
