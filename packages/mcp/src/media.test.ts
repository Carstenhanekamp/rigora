import type { Http } from "@rigora/adapters";
import type { Collection } from "@rigora/protocol";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { connect } from "./content.ts";
import { deleteMedia, formatMedia, readLibrary, readMediaSummary, readUsage, refs, saveMediaAlt, scanUsage } from "./media.ts";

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
      { name: "clip", type: "upload", relationTo: ["videos"] },
      { name: "layout", type: "blocks" },
    ],
  },
  { slug: "posts", file: "src/collections/Posts.ts", fields: [{ name: "title", type: "text" }, { name: "cover", type: "upload", relationTo: ["media"] }] },
  { slug: "news", file: "src/collections/News.ts", fields: [{ name: "title", type: "text" }, { name: "cover", type: "upload", relationTo: ["media"] }] },
  { slug: "settings", file: "src/globals/Settings.ts", global: true, fields: [{ name: "logo", type: "upload", relationTo: ["media"] }] },
  // an upload collection of its own, with a link to a photo
  { slug: "videos", file: "src/collections/Videos.ts", fields: [{ name: "poster", type: "upload", relationTo: ["media"] }] },
  { slug: "media", file: "src/collections/Media.ts", fields: [{ name: "alt", type: "text" }] },
];
const lexical = (...children: unknown[]) => ({ root: { type: "root", children } });
const pages = [
  { id: 1, title: "Home", hero: 1, story: { body: lexical({ type: "paragraph", children: [] }, { type: "upload", relationTo: "media", value: 2 }) }, gallery: [{ id: "r", image: 1 }], updatedAt: "a" },
  // a block's own fields are not in the index: every id-like value in it counts
  { id: 2, title: "Over ons", layout: [{ blockType: "mediaBlock", id: "b", media: 4 }], meta: { image: 5 }, clip: 1, updatedAt: "a" },
  // locale=all: a localized field is an object per locale
  { id: 3, title: { nl: "Engels", en: "English" }, hero: { nl: null, en: 11 }, updatedAt: "a" },
];
const media = [
  { id: 1, filename: "hero.jpg", width: 4000, height: 3000, filesize: 900_000, alt: "Hero", url: "/api/media/file/hero.jpg", updatedAt: "m1" },
  { id: 2, filename: "tekst.jpg", width: 800, height: 600, filesize: 2_000_000, alt: "", url: "/api/media/file/tekst.jpg", updatedAt: "m2" },
  { id: 8, filename: "oud.png", width: 300, height: 200, filesize: 10_000, alt: "", url: "/api/media/file/oud.png", updatedAt: "m8" },
  { id: 9, filename: "concept.png", width: 300, height: 200, filesize: 10_000, alt: "Concept", url: "/api/media/file/concept.png", updatedAt: "m9" },
  { id: 10, filename: "nieuws.jpg", width: 300, height: 200, filesize: 10_000, alt: "Nieuws", url: "/x", updatedAt: "m10" },
  { id: 11, filename: "english.jpg", width: 300, height: 200, filesize: 10_000, alt: "En", url: "/x", updatedAt: "m11" },
  { id: 13, filename: "poster.jpg", width: 300, height: 200, filesize: 10_000, alt: "Poster", url: "/x", updatedAt: "m13" },
  { id: 14, filename: "los.jpg", width: 300, height: 200, filesize: 10_000, alt: "Los", url: "/x", updatedAt: "m14" },
];

function setup(opts: { closed?: string; pageSize?: number; broken?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), "rigora-media-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3007" } }));
  const calls: { method: string; url: string; body?: any }[] = [];
  const docs = media.map((m) => ({ ...m }));
  const http: Http = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body && typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    const u = new URL(url);
    const draft = u.searchParams.get("draft") === "true";
    const list = (all: unknown[]) => {
      const size = opts.pageSize ?? Number(u.searchParams.get("limit") ?? 10);
      const page = Number(u.searchParams.get("page") ?? 1);
      const pages = Math.max(1, Math.ceil(all.length / size));
      return json(200, { docs: all.slice((page - 1) * size, page * size), totalDocs: all.length, totalPages: pages, page, hasNextPage: page < pages });
    };
    // forms (a plugin's), payload-preferences and the footer global are not in the index
    const slugs = ["pages", "posts", "news", "videos", "media", "forms", "payload-preferences"];
    if (u.pathname === "/api/access") return json(200, { collections: Object.fromEntries(slugs.map((s) => [s, { fields: true }])), globals: { settings: {}, footer: {} } });
    if (u.pathname === "/api/users/login") return json(200, { token: "jwt" });
    if (opts.closed && u.pathname === `/api/${opts.closed}`) return json(403, { errors: [{ message: "Forbidden" }] });
    if (opts.broken && u.pathname === `/api/${opts.broken}`) return json(200, { message: "ok" });
    if (u.pathname === "/api/forms") return list([{ id: 1, title: "Contact", fields: [{ blockType: "upload", image: 12 }] }]);
    if (u.pathname === "/api/payload-preferences") return list([{ id: 1, value: { photo: 14 } }]);
    if (u.pathname === "/api/globals/footer") return json(200, { id: 2, logo: { relationTo: "media", value: 15 } });
    if (u.pathname === "/api/pages") return list(pages);
    // posts have drafts: the draft no longer shows photo 9, the published version still does
    if (u.pathname === "/api/posts") return list([{ id: 7, title: "Nieuws", cover: draft ? null : 9, _status: draft ? "draft" : "published" }]);
    // drafts switched on later: no version rows yet, so the draft read finds nothing
    if (u.pathname === "/api/news") return list(draft ? [] : [{ id: 3, title: "Oud nieuws", cover: 10 }]);
    // a file document: its sizes are not links, a field from a helper (still) is
    if (u.pathname === "/api/videos") return list([{ id: 1, filename: "film.mp4", mimeType: "video/mp4", width: 14, filesize: 14, poster: 13, still: { image: 16 }, sizes: { thumbnail: { width: 14 } } }]);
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
const found = (fields: Collection["fields"] | undefined, doc: unknown) => {
  const out: unknown[] = [];
  refs(fields, doc, "media", (v) => out.push(v));
  return out;
};

it("finds photos in known fields, rich text, blocks, locales, links to more collections and fields the index does not know", () => {
  expect(found(collections[0].fields, pages[0])).toEqual([1, 2, 1]);
  expect(found(collections[0].fields, pages[1])).toEqual(expect.arrayContaining([4, 5]));
  expect(found(collections[0].fields, pages[2])).toContain(11);
  // relationTo with more collections, also an array of one, stores { relationTo, value }
  const owner = { owner: [{ relationTo: "pages", value: 6 }, { relationTo: "media", value: 7 }] };
  expect(found([{ name: "owner", type: "relationship", relationTo: ["pages", "media"] }], owner)).toEqual([7]);
  expect(found([{ name: "owner", type: "upload", relationTo: ["media"] }], { owner: { relationTo: "media", value: 7 } })).toEqual([7]);
  // relationTo: ["pages", Media.slug]: the index only read "pages"
  expect(found([{ name: "owner", type: "relationship", relationTo: ["pages"] }], owner)).toEqual([7]);
  expect(found([{ name: "cover", type: "upload", relationTo: ["media"], list: true }], { cover: { nl: [3], en: [4] } })).toEqual([3, 4]);
  // an upload node of another collection still has its own fields; a plugin node its objects, not its plain numbers
  expect(found([{ name: "body", type: "richText" }], { body: lexical({ type: "upload", relationTo: "files", value: 1, version: 3, fields: { image: 8 } }) })).toEqual([8]);
  expect(found([{ name: "body", type: "richText" }], { body: lexical({ type: "gallery", version: 1, indent: 0, images: [{ relationTo: "media", value: 9 }] }) })).toEqual([9]);
  expect(found([{ name: "body", type: "richText" }], { body: lexical({ type: "list", start: 1, children: [{ type: "listitem", value: 3, version: 1, children: [] }] }) })).toEqual([]);
  // an object with root: its other keys too
  expect(found(undefined, { root: { type: "root", children: [] }, cover: 6 })).toEqual([6]);
  // simple fields the index knows are never links
  expect(found([{ name: "title", type: "text" }, { name: "views", type: "number" }], { id: 3, title: "4", views: 5, createdAt: "x" })).toEqual([]);
});

it("lists the files with thumbnail and size, and where they are used", async () => {
  const { root, http, calls } = setup();
  const page = await readLibrary(root, collections, "local", {}, secret, http);
  expect(page.collections).toEqual(["media", "videos"]);
  const byName = Object.fromEntries(page.docs.map((d) => [d.filename, d]));
  expect(byName["hero.jpg"].large).toBe(true); // 4000 px wide
  expect(byName["tekst.jpg"].large).toBe(true); // 2 MB
  expect(byName["tekst.jpg"].thumb).toMatch(/^data:image\/jpeg;base64,/);
  expect(byName["oud.png"].large).toBe(false);
  const usage = await readUsage(root, collections, "local", { collection: "media", ids: page.docs.map((d) => d.id) }, secret, http);
  expect(usage.complete).toBe(true);
  expect(usage.uses["1"]).toEqual([{ collection: "pages", id: 1, title: "Home" }]);
  expect(usage.uses["8"]).toEqual([{ collection: "settings", title: "Settings" }]); // a global
  expect(usage.uses["9"]).toEqual([{ collection: "posts", id: 7, title: "Nieuws" }]); // only in the published version
  expect(usage.uses["10"]).toEqual([{ collection: "news", id: 3, title: "Oud nieuws" }]); // drafts switched on later
  expect(usage.uses["11"]).toEqual([{ collection: "pages", id: 3, title: "Engels" }]); // one locale
  expect(usage.uses["13"]).toEqual([{ collection: "videos", id: 1, title: "#1" }]); // an upload collection's link
  expect(usage.uses["14"]).toEqual([]); // payload-preferences is not read, the video's sizes are not links
  // records counted once over both versions: pages, posts, news, settings, videos, the photos, forms and footer
  expect(usage.checked).toBe(3 + 1 + 1 + 1 + 1 + 8 + 1 + 1);
  const scans = calls.filter((c) => /\/api\/(pages|posts|news|videos)\?/.test(c.url)).map((c) => new URL(c.url).searchParams);
  expect(scans.every((q) => q.get("locale") === "all" && q.get("trash") === "true" && q.get("sort") === "id")).toBe(true);
  expect(scans.filter((q) => q.get("draft") === "false").length).toBe(4); // the published version of each
  const search = await readLibrary(root, collections, "local", { search: "oud" }, secret, http);
  expect(search.docs.map((d) => d.filename)).toEqual(["oud.png"]);
});

it("says when it could not check every record: no access, or over the cap", async () => {
  const closed = setup({ closed: "posts" });
  expect((await readUsage(closed.root, collections, "local", { collection: "media", ids: [] }, secret, closed.http)).complete).toBe(false);
  const { root, http } = setup({ pageSize: 1 });
  const p = (await connect(root, collections, "local", secret, http))!;
  expect((await scanUsage(root, p, collections, "media", 2)).complete).toBe(false);
  const all = await scanUsage(root, p, collections, "media", 100);
  expect([all.complete, all.checked]).toEqual([true, 17]);
  // a helper's field on a file, and collections and globals the index does not know
  expect([...(all.used.get("16")?.values() ?? [])]).toEqual([{ collection: "videos", id: 1, title: "#1" }]);
  expect([...(all.used.get("12")?.values() ?? [])]).toEqual([{ collection: "forms", id: 1, title: "Contact" }]);
  expect([...(all.used.get("15")?.values() ?? [])]).toEqual([{ collection: "footer", title: "Footer" }]);
  const broken = setup({ broken: "news" });
  expect((await readUsage(broken.root, collections, "local", { collection: "media", ids: [] }, secret, broken.http)).complete).toBe(false);
});

it("deletes only a file nothing uses, after checking again", async () => {
  const { root, http, calls } = setup();
  await expect(deleteMedia(root, collections, "local", { collection: "media", id: "1" }, secret, http)).rejects.toThrow("gebruikt in Home");
  await expect(deleteMedia(root, collections, "local", { collection: "media", id: "9" }, secret, http)).rejects.toThrow("gebruikt in Nieuws");
  await expect(deleteMedia(root, collections, "local", { collection: "media", id: "13" }, secret, http)).rejects.toThrow("gebruikt in #1");
  await expect(deleteMedia(root, collections, "local", { collection: "pages", id: "1" }, secret, http)).rejects.toThrow("Geen media-collectie");
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  await deleteMedia(root, collections, "local", { collection: "media", id: "14" }, secret, http);
  expect(calls.filter((c) => c.method === "DELETE").map((c) => new URL(c.url).pathname)).toEqual(["/api/media/14"]);

  const closed = setup({ closed: "posts" });
  await expect(deleteMedia(closed.root, collections, "local", { collection: "media", id: "14" }, secret, closed.http)).rejects.toThrow("niet elk record");
  expect(closed.calls.some((c) => c.method === "DELETE")).toBe(false);
});

it("saves the alt text on the file, not over someone else's change", async () => {
  const { root, http, calls } = setup();
  await expect(saveMediaAlt(root, collections, "local", { collection: "media", id: "2", alt: "Tekst", base: "old" }, secret, http)).rejects.toThrow("open de foto opnieuw");
  const saved = await saveMediaAlt(root, collections, "local", { collection: "media", id: "2", alt: "Tekst", base: "m2" }, secret, http);
  expect(saved.alt).toBe("Tekst");
  expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ alt: "Tekst" }]);
});

it("formats a short summary for MCP", async () => {
  const { root, http } = setup();
  const s = await readMediaSummary(root, collections, "local", {}, secret, http);
  const out = formatMedia(s);
  expect(out.split("\n")[0]).toContain("media: 8 files in Payload on http://localhost:3007");
  expect(out).toContain("1 not used");
  expect(out).toContain("2 without alt text, 2 large");
  expect(out).toContain("1 · hero.jpg · 4000×3000 · 879 KB · used 1× · large");
  expect(out).toContain("8 · oud.png · 300×200 · 10 KB · used 1× · no alt");
  expect(out).toContain("14 · los.jpg · 300×200 · 10 KB · not used");
  expect(out).toContain("Other upload collections: videos.");
  expect(formatMedia(undefined)).toContain("No upload collections");
});
