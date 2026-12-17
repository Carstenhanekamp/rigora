import type { Http } from "@rigora/adapters";
import type { BlogExtra, BlogExtraValue, Collection } from "@rigora/protocol";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { blogDraftAnswer, cleanExtra, formatPost, listMedia, mappingOf, readBlog, readChoices, readMedia, readPost, saveAlt, saveDraft, savePost } from "./blog.ts";

// Plan 0042: category, tags, author and featured image of a post, on a recorded Payload.
const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "payload", name), "utf8"));
const posts: Collection = {
  slug: "posts",
  file: "collections/Posts.ts",
  fields: [
    { name: "title", type: "text" },
    { name: "slug", type: "text" },
    { name: "content", type: "richText" },
    { name: "category", type: "select", options: ["a"], readOnly: true }, // read only: never offered, so categories counts
    { name: "categories", type: "relationship", relationTo: ["categories"], list: true },
    { name: "tags", type: "text", list: true },
    { name: "authors", type: "relationship", relationTo: ["users"], list: true },
    { name: "heroImage", type: "upload", relationTo: ["media"] },
    { name: "secret", type: "upload", relationTo: ["media"], hidden: true },
  ],
};
const collections: Collection[] = [
  { slug: "users", file: "collections/Users.ts", auth: true, fields: [{ name: "name", type: "text" }, { name: "email", type: "email" }] },
  posts,
  { slug: "categories", file: "collections/Categories.ts", fields: [{ name: "title", type: "text" }] },
  { slug: "media", file: "collections/Media.ts", fields: [{ name: "alt", type: "text" }] },
];

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
function fakePayload() {
  const calls: { method: string; url: string; auth?: string; body?: any }[] = [];
  let post: any = { ...fixture("post.json"), categories: [{ id: 2, title: "Facturatie" }], tags: ["portaal"], authors: [1], heroImage: 5, category: "oud" };
  let media: any = { id: 5, filename: "hero.png", width: 1600, height: 700, alt: "", url: "/api/media/file/hero.png", sizes: { thumbnail: { url: "/api/media/file/hero-300x130.png" } }, updatedAt: "2026-12-01T10:00:00.000Z" };
  const http: Http = async (url, init) => {
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", url, auth, body });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    const u = new URL(url);
    if (u.host !== "localhost:3005") return new Response(PNG, { status: 200, headers: { "Content-Type": "image/png" } });
    if (u.pathname === "/api/access") return json(200, fixture("access.json"));
    if (u.pathname === "/api/users/login") return json(200, { token: "jwt-1", user: { id: 1 } });
    if (auth !== "JWT jwt-1") return json(403, { errors: [{ message: "You are not allowed to perform this action." }] });
    if (u.pathname === "/api/posts") return json(200, { docs: [post] });
    if (u.pathname === "/api/posts/12" && init?.method === "PATCH") return json(200, { doc: (post = { ...post, ...body, updatedAt: "2026-12-14T10:00:00.000Z" }) });
    if (u.pathname === "/api/posts/12") return json(200, post);
    if (u.pathname === "/api/categories") return json(200, { docs: [{ id: 2, title: "Facturatie" }, { id: 3, title: "Nieuws" }], totalDocs: 2 });
    if (u.pathname === "/api/users") return json(200, { docs: [{ id: 1, name: "Jij" }], totalDocs: 1 });
    if (u.pathname === "/api/media") return json(200, { docs: [{ id: 5, filename: "hero.png" }, { id: 6, filename: "team.jpg" }], totalDocs: 2 });
    if (u.pathname === "/api/media/5" && init?.method === "PATCH") return json(200, { doc: (media = { ...media, ...body, updatedAt: "2026-12-14T11:00:00.000Z" }) });
    if (u.pathname === "/api/media/5") return json(200, media);
    if (u.pathname === "/api/media/file/hero-300x130.png") return new Response(PNG, { status: 200, headers: { "Content-Type": "image/png" } });
    if (u.pathname === "/api/media/file/moved.png") return new Response(null, { status: 302, headers: { Location: "https://evil.example/x.png" } });
    if (u.pathname === "/api/media/file/huge.png") return new Response(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(1024 * 1024)) }), { status: 200, headers: { "Content-Type": "image/png" } });
    if (u.pathname === "/api/media/file/page.svg") return new Response("<svg/>", { status: 200, headers: { "Content-Type": "image/svg+xml" } });
    return json(404, { errors: [{ message: "Not Found" }] });
  };
  return { http, calls, setMedia: (m: any) => (media = { ...media, ...m }) };
}
const project = () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-blogfields-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3005" } }));
  return root;
};
const secret = { email: "jij@example.com", password: "goed" };

it("finds category, tags, author and featured image in the index, never a read-only or hidden field", () => {
  expect(mappingOf(posts).extras).toEqual([
    { name: "categories", role: "category", type: "relationship", relationTo: "categories", many: true, options: undefined },
    { name: "tags", role: "tags", type: "text", relationTo: undefined, many: true, options: undefined },
    { name: "authors", role: "author", type: "relationship", relationTo: "users", many: true, options: undefined },
    { name: "heroImage", role: "image", type: "upload", relationTo: "media", many: false, options: undefined },
  ]);
  // Without such fields: nothing to show. A plain text "tags" (no hasMany) or a relationship to two collections is left out.
  const plain: Collection = { ...posts, fields: [...posts.fields.slice(0, 3), { name: "tags", type: "text" }, { name: "author", type: "relationship", relationTo: ["users", "teams"] }] };
  expect(mappingOf(plain).extras).toEqual([]);
});

it("reads the extras with the post and saves only what changed, with the post's conflict check", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  const post = await readPost(root, collections, "12", secret, http);
  expect(post.fields.extra).toEqual({ categories: [2], tags: ["portaal"], authors: [1], heroImage: 5 });

  const fields = { ...post.fields, extra: { ...post.fields.extra, categories: [3], tags: ["portaal", " facturen "] } };
  await expect(savePost(root, collections, "12", { fields, base: "2026-01-01T00:00:00.000Z", publish: false }, secret, http)).rejects.toThrow("intussen gewijzigd");
  const saved = await savePost(root, collections, "12", { fields, base: post.updatedAt, publish: false }, secret, http);
  expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { categories: [3], tags: ["portaal", "facturen"], _status: "draft" } });
  expect(saved.fields.extra).toMatchObject({ categories: [3], heroImage: 5 });

  // Vervangen: another media doc, an id only.
  await savePost(root, collections, "12", { fields: { ...saved.fields, extra: { ...saved.fields.extra, heroImage: 6 } }, base: saved.updatedAt, publish: false }, secret, http);
  expect(calls.at(-1)?.body).toEqual({ heroImage: 6, _status: "draft" });
});

it("never blocks a save on a stored value that no longer fits, and checks only changed values", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  // category is now an editable select whose options no longer hold the stored "oud".
  const now = collections.map((c) => (c.slug === "posts" ? { ...c, fields: c.fields.map((f) => (f.name === "category" ? { name: "category", type: "select", options: ["nieuws"] } : f)) } : c));
  const post = await readPost(root, now, "12", secret, http);
  expect(post.fields.extra?.category).toBe("oud");
  const saved = await savePost(root, now, "12", { fields: { ...post.fields, title: "Alleen de titel" }, base: post.updatedAt, publish: false }, secret, http);
  expect(calls.at(-1)?.body).toEqual({ title: "Alleen de titel", _status: "draft" });
  await expect(savePost(root, now, "12", { fields: { ...saved.fields, extra: { ...saved.fields.extra, category: "anders" } }, base: saved.updatedAt, publish: false }, secret, http)).rejects.toThrow("geen geldige waarde");
  // An AI edit of the title alone saves too.
  expect((await saveDraft(root, now, "12", { base: saved.updatedAt, title: "Weer anders" }, secret, http)).changed).toEqual(["title"]);
});

it("lets rigora_blog show and rigora_blog_draft set category, tags and author, never the featured image", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  const post = await readPost(root, collections, "12", secret, http);
  expect(formatPost(post).split("\n")).toContain("Fields: categories 2 · tags portaal · authors 1 · heroImage 5");
  const answer = await blogDraftAnswer(root, collections, { post: "12", base: post.updatedAt, extra: { categories: [3], tags: ["portaal", "nieuw"] } }, secret, http);
  expect(answer).toMatch(/^Saved draft \(categories, tags\)/);
  expect(calls.at(-1)?.body).toEqual({ categories: [3], tags: ["portaal", "nieuw"], _status: "draft" });
  const later = await readPost(root, collections, "12", secret, http);
  await expect(saveDraft(root, collections, "12", { base: later.updatedAt, extra: { heroImage: 6 } }, secret, http)).rejects.toThrow("featured image");
  await expect(saveDraft(root, collections, "12", { base: later.updatedAt, extra: { categories: "drop table" } }, secret, http)).rejects.toThrow("geen geldige waarde");
  expect(await blogDraftAnswer(root, collections, { extra: { tags: ["x"] } }, secret, http)).toContain("extra is for editing");
});

it("refuses read-only, hidden and unknown fields, and values that do not fit the field", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  const post = await readPost(root, collections, "12", secret, http);
  for (const extra of [{ category: "a" }, { secret: 6 }, { populatedAuthors: [] }] as Record<string, BlogExtraValue>[])
    await expect(savePost(root, collections, "12", { fields: { ...post.fields, extra }, base: post.updatedAt, publish: false }, secret, http)).rejects.toThrow("kan hier niet worden bewerkt");
  await expect(savePost(root, collections, "12", { fields: { ...post.fields, extra: { categories: 3 } }, base: post.updatedAt, publish: false }, secret, http)).rejects.toThrow("geen geldige waarde");
  expect(calls.some((c) => c.method === "PATCH")).toBe(false);

  const select: BlogExtra = { name: "category", role: "category", type: "select", many: false, options: ["nieuws"] };
  expect(cleanExtra(select, "nieuws")).toBe("nieuws");
  expect(cleanExtra(select, "")).toBe(null);
  expect(() => cleanExtra(select, "anders")).toThrow("Category: geen geldige waarde");
  expect(() => cleanExtra({ name: "authors", role: "author", type: "relationship", many: false }, "../users")).toThrow();
  expect(() => cleanExtra({ name: "tags", role: "tags", type: "text", many: true }, Array(51).fill("x"))).toThrow();
});

it("offers the related records as choices, and select options as they are", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  expect(await readChoices(root, collections, secret, http)).toEqual({
    categories: [{ value: 2, label: "Facturatie" }, { value: 3, label: "Nieuws" }],
    authors: [{ value: 1, label: "Jij" }],
  });
  expect(calls.find((c) => c.url.includes("/api/categories"))?.url).toContain("limit=50");
  expect(calls.find((c) => c.url.includes("/api/categories"))?.url).toContain("select%5Btitle%5D=true");
  expect(calls.find((c) => c.url.includes("/api/users?"))?.url).toContain("select%5Bname%5D=true");
});

it("reads the featured image with its thumbnail only from the same Payload", async () => {
  const root = project();
  const { http, calls, setMedia } = fakePayload();
  expect(await readMedia(root, collections, "5", secret, http)).toEqual({ id: 5, filename: "hero.png", width: 1600, height: 700, alt: "", updatedAt: "2026-12-01T10:00:00.000Z", thumb: "data:image/png;base64,iVBORw==" });
  expect(calls.find((c) => c.url.endsWith("hero-300x130.png"))?.auth).toBe("JWT jwt-1");
  // Elsewhere (cloud storage, another host) or not a plain image: no thumbnail, and nothing is fetched there.
  setMedia({ sizes: {}, thumbnailURL: "https://cdn.example.com/hero.png" });
  expect((await readMedia(root, collections, "5", secret, http)).thumb).toBeUndefined();
  expect(calls.some((c) => c.url.startsWith("https://cdn.example.com"))).toBe(false);
  setMedia({ thumbnailURL: null, url: "/api/media/file/page.svg" });
  expect((await readMedia(root, collections, "5", secret, http)).thumb).toBeUndefined();
  // A redirect is not followed; a body past 3 MB without content-length is cut off; other hosts in disguise are not asked.
  for (const url of ["/api/media/file/moved.png", "/api/media/file/huge.png", "//evil.example/x.png", "http://localhost:3005@evil.example/x.png"]) {
    setMedia({ url });
    expect((await readMedia(root, collections, "5", secret, http)).thumb).toBeUndefined();
  }
  expect(calls.some((c) => c.url.includes("evil.example"))).toBe(false);

  expect(await listMedia(root, collections, "team", secret, http)).toEqual([{ value: 5, label: "hero.png" }, { value: 6, label: "team.jpg" }]);
  expect(calls.at(-1)?.url).toContain("where%5Bfilename%5D%5Blike%5D=team");
});

it("saves the alt text on the media doc with its own conflict check", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  await expect(saveAlt(root, collections, "5", { alt: "Team", base: "2026-01-01T00:00:00.000Z" }, secret, http)).rejects.toThrow("open de post opnieuw");
  expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  const saved = await saveAlt(root, collections, "5", { alt: "Ons team op kantoor", base: "2026-12-01T10:00:00.000Z" }, secret, http);
  expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ url: "http://localhost:3005/api/media/5?depth=0&draft=false", body: { alt: "Ons team op kantoor" } });
  expect(saved).toMatchObject({ alt: "Ons team op kantoor", updatedAt: "2026-12-14T11:00:00.000Z" });

  // A media collection whose alt field is read only: not editable, not saved.
  const locked = collections.map((c) => (c.slug === "media" ? { ...c, fields: [{ name: "alt", type: "text", readOnly: true }] } : c));
  expect((await readMedia(root, locked, "5", secret, http)).alt).toBeUndefined();
  await expect(saveAlt(root, locked, "5", { alt: "x", base: saved.updatedAt }, secret, http)).rejects.toThrow("geen bewerkbaar alt-veld");
});

it("gives the mapping's extras to the screen", async () => {
  const blog = await readBlog(project(), collections, secret, fakePayload().http);
  expect(blog.state === "ready" && blog.mapping.extras?.map((e) => e.role)).toEqual(["category", "tags", "author", "image"]);
});
