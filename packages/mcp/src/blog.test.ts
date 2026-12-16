import { devUrl, payloadApi, type Http } from "@rigora/adapters";
import type { Collection } from "@rigora/protocol";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { blogDraftAnswer, blogSecret, createDraft, formatBlog, formatDraftSaved, formatPost, formatTemplates, readBlog, readPost, readTemplates, saveDraft, savePost } from "./blog.ts";
import { slugOf } from "./blogTemplates.ts";
import { blogChecks, blogScore } from "./blogChecks.ts";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "payload", name), "utf8"));
const collections: Collection[] = [
  { slug: "users", file: "collections/Users.ts", fields: [] },
  {
    slug: "posts",
    file: "collections/Posts.ts",
    fields: [
      { name: "title", type: "text", required: true },
      { name: "slug", type: "text", unique: true },
      { name: "excerpt", type: "textarea" },
      { name: "content", type: "richText" },
      { name: "publishedAt", type: "date" },
    ],
  },
];

// A recorded Payload: logs in with one password or one API key, answers the list and the post, notes every request.
// docs: the list answer; created: what a POST answers (Payload sets _status itself).
function fakePayload(access = fixture("access.json"), docs = fixture("posts-list.json"), created = (body: any) => body) {
  const calls: { method: string; url: string; auth?: string; body?: any }[] = [];
  let post = fixture("post.json");
  const http: Http = async (url, init) => {
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", url, auth, body });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    const path = new URL(url).pathname;
    if (path === "/api/access") return json(200, access);
    if (path === "/api/users/me") return json(200, { user: auth === "users API-Key key-1" ? { id: 1 } : null });
    if (path === "/api/users/login") return body.password === "goed" ? json(200, { token: "jwt-1", user: { id: 1 } }) : json(401, { errors: [{ message: "The email or password provided is incorrect." }] });
    if (auth !== "JWT jwt-1" && auth !== "users API-Key key-1") return json(403, { errors: [{ message: "You are not allowed to perform this action." }] });
    if (path === "/api/posts" && init?.method !== "POST") return json(200, docs);
    if (path === "/api/posts/12" && init?.method === "PATCH") return json(200, { doc: (post = { ...post, ...body, updatedAt: "2026-12-13T10:00:00.000Z" }), message: "Updated successfully." });
    if (path === "/api/posts/12") return json(200, post);
    if (path === "/api/posts" && init?.method === "POST") return json(201, { doc: { id: 13, ...created(body), createdAt: "2026-12-14T09:00:00.000Z", updatedAt: "2026-12-14T09:00:00.000Z" }, message: "Created" });
    return json(404, { errors: [{ message: "Not Found" }] });
  };
  return { http, calls };
}

const project = () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-blog-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3005" } }));
  return root;
};
const secret = { email: "jij@example.com", password: "goed" };

it("finds the dev server port in the dev script", () => {
  expect(devUrl(JSON.stringify({ scripts: { dev: "next dev --turbopack" } }))).toBe("http://localhost:3000");
  expect(devUrl(JSON.stringify({ scripts: { dev: "next dev --port=4001" } }))).toBe("http://localhost:4001");
  expect(devUrl(JSON.stringify({ scripts: { dev: "PORT=4002 next dev" } }))).toBe("http://localhost:4002");
  expect(devUrl("not json")).toBe("http://localhost:3000");
});

it("lists posts after a login and asks for one without", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  expect(await readBlog(root, collections, undefined, http)).toEqual({ state: "login", url: "http://localhost:3005", collection: "posts", message: undefined });
  expect(await readBlog(root, collections, { ...secret, password: "fout" }, http)).toMatchObject({ state: "login", message: "The email or password provided is incorrect." });

  const blog = await readBlog(root, collections, secret, http);
  expect(blog).toMatchObject({ state: "ready", collection: "posts", file: "collections/Posts.ts", signedIn: true, drafts: true, mapping: { title: "title", slug: "slug", excerpt: "excerpt", body: "content", date: "publishedAt" } });
  if (blog.state !== "ready") throw new Error();
  expect(blog.posts.map((p) => [p.id, p.status, p.slug])).toEqual([["12", "draft", "facturen-automatisch-versturen"], ["9", "published", "wat-kost-het"]]);
  expect(calls.some((c) => c.url === "http://localhost:3005/api/posts?limit=200&depth=0&draft=true&sort=-updatedAt" && c.auth === "JWT jwt-1")).toBe(true);
  expect(formatBlog(blog).split("\n")).toEqual([
    "2 posts in posts (collections/Posts.ts) on http://localhost:3005, 1 drafts.",
    "draft     2026-11-11  facturen-automatisch-versturen  Facturen automatisch versturen",
    "published 2026-12-02  wat-kost-het                    Wat kost een klantportaal?",
  ]);
  expect(formatBlog({ state: "none" })).toContain("No blog found");
});

it("shows no dev server as offline", async () => {
  const http: Http = async () => {
    throw new TypeError("fetch failed");
  };
  expect(await readBlog(project(), collections, secret, http)).toEqual({ state: "offline", url: "http://localhost:3005", collection: "posts" });
  expect(await readBlog(project(), [collections[0]], secret, http)).toEqual({ state: "none" });
});

it("never sends a login to anything but this project's Payload on localhost", async () => {
  const { http, calls } = fakePayload();
  for (const url of ["https://cms.example.com", "http://localhost.example.com:3000", "http://10.0.0.2:3000"]) expect(() => payloadApi(url, "posts", secret, http)).toThrow("Not a local dev server");
  expect(calls).toEqual([]);

  // Another app on the port: its /api/access has no posts collection with the expected fields.
  const other = fakePayload({ collections: { posts: { fields: { name: {} } } } });
  await expect(readBlog(project(), collections, secret, other.http)).rejects.toThrow("draait niet de Payload van dit project (geen collectie posts met title, content)");
  expect(other.calls.map((c) => new URL(c.url).pathname)).toEqual(["/api/access"]);
});

it("checks an API key before it counts as signed in", async () => {
  const { http } = fakePayload();
  expect(await readBlog(project(), collections, { apiKey: "wrong" }, http)).toMatchObject({ state: "login", message: "Payload accepteert deze API-sleutel niet" });
  expect(await readBlog(project(), collections, { apiKey: "key-1" }, http)).toMatchObject({ state: "ready", signedIn: true });
});

it("reads a post as Markdown with checks, saves a draft and publishes only on request", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  const post = await readPost(root, collections, "12", secret, http);
  expect(post.fields).toMatchObject({ title: "Facturen automatisch versturen", slug: "facturen-automatisch-versturen", description: "" });
  expect(post.fields.body).toContain("<!-- upload 1 -->");
  expect(post.checks.find((c) => c.text === "Meta-description 53 tekens")).toMatchObject({ state: "ok" }); // falls back to the excerpt
  expect(formatPost(post).split("\n")[0]).toBe("Facturen automatisch versturen · draft · facturen-automatisch-versturen · updatedAt 2026-12-12T16:42:00.000Z");

  const fields = { ...post.fields, title: "Facturen vanzelf versturen", description: "Hoe een klantportaal facturen verstuurt, herinnert en afboekt, en wat je zelf regelt.", body: post.fields.body.replace("Een factuur", "Elke factuur") };
  await expect(savePost(root, collections, "12", { fields, base: "2026-01-01T00:00:00.000Z", publish: false }, secret, http)).rejects.toThrow("intussen gewijzigd");

  const saved = await savePost(root, collections, "12", { fields, base: post.updatedAt, publish: false }, secret, http);
  const patch = calls.find((c) => c.method === "PATCH")!;
  expect(patch.url).toBe("http://localhost:3005/api/posts/12?depth=0&draft=true");
  expect(patch.body).toMatchObject({ title: "Facturen vanzelf versturen", _status: "draft", meta: { image: 4, description: fields.description } });
  expect(patch.body.content.root.children[3]).toEqual(fixture("post.json").content.root.children[3]); // the upload stays as it was
  expect(patch.body).not.toHaveProperty("slug"); // unchanged fields are not sent
  expect(saved).toMatchObject({ title: "Facturen vanzelf versturen", status: "draft", updatedAt: "2026-12-13T10:00:00.000Z" });

  await savePost(root, collections, "12", { fields: saved.fields, base: saved.updatedAt, publish: true }, secret, http);
  expect(calls.filter((c) => c.method === "PATCH").at(-1)).toMatchObject({ url: "http://localhost:3005/api/posts/12?depth=0&draft=false", body: { _status: "published" } });
  expect(Object.keys(calls.filter((c) => c.method === "PATCH").at(-1)!.body)).toEqual(["_status"]); // publishing without edits writes no fields

  const untouched = await readPost(root, collections, "12", secret, http);
  await savePost(root, collections, "12", { fields: { ...untouched.fields, title: "Nog een titel" }, base: untouched.updatedAt, publish: false }, secret, http);
  expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ title: "Nog een titel", _status: "draft" }); // the body is not rebuilt
});

it("scores a post on the board's SEO and GEO checks", () => {
  const good = blogChecks({
    title: "Facturen automatisch versturen met je portaal",
    description: "Hoe een klantportaal facturen verstuurt, herinnert en afboekt, en wat je zelf nog regelt.",
    body: "Een portaal verstuurt facturen zelf.\n\n## Hoe werkt het?\n\n1. Open\n2. Betaald\n\n## Wat kost het?\n\nNa 7 dagen, 14 dagen of 30 dagen. Zie [kosten](/kosten), [veiligheid](/veilig) en [de wet](https://wetten.example).",
  });
  expect(good.filter((c) => c.state !== "ok")).toEqual([]);
  expect(blogScore(good, "seo")).toBe(100);
  const bad = blogChecks({ title: "Kort", body: "# Titel\n\nTekst" });
  expect(bad.find((c) => c.text === "Meta-description ontbreekt")).toMatchObject({ state: "bad" });
  expect(blogScore(bad, "seo")).toBe(100 - 7 - 18 - 18 - 7);
});

it("lists built-in templates and lets a project template override one by name", async () => {
  const root = project();
  mkdirSync(join(root, ".rigora", "templates", "blog"), { recursive: true });
  writeFileSync(join(root, ".rigora", "templates", "blog", "faq.md"), '---\nlabel: Vragen\ntitle: "Vragen over: {title}"\nslug: "faq-{title}"\n---\n## Wat is het?\n\nKort antwoord.\n');
  writeFileSync(join(root, ".rigora", "templates", "blog", "nieuws.md"), "Alleen tekst, zonder frontmatter.");
  writeFileSync(join(root, ".rigora", "templates", "blog", "../notes.txt"), "not a template");
  const list = await readTemplates(root);
  expect(list.map((t) => `${t.name}:${t.source}`)).toEqual(["artikel:built-in", "how-to:built-in", "lijst:built-in", "faq:project", "nieuws:project"]);
  expect(list.find((t) => t.name === "faq")).toMatchObject({ label: "Vragen", title: "Vragen over: {title}", slug: "faq-{title}", body: "## Wat is het?\n\nKort antwoord." });
  expect(list.find((t) => t.name === "nieuws")).toMatchObject({ label: "nieuws", title: "", slug: "{title}", body: "Alleen tekst, zonder frontmatter." });
  expect(formatTemplates(list).split("\n")[4]).toMatch(/^faq\s+project\s+Vragen/);
  expect(slugOf("{date}-{title}", "Wat kost één portaal?", new Date("2026-12-14T10:00:00Z"))).toBe("2026-12-14-wat-kost-een-portaal");
  for (const t of list.filter((x) => x.source === "built-in")) {
    const checks = blogChecks({ title: "Hoe verstuur je facturen automatisch?", description: t.description, excerpt: t.excerpt, body: t.body });
    expect(checks.filter((c) => c.group === "geo" && c.state !== "ok").map((c) => c.text), t.name).toEqual([]); // written for GEO
  }
});

// /api/access as Payload answers for a collection without drafts: no `_status` field.
const accessWithoutDrafts = () => {
  const a = fixture("access.json");
  delete a.collections.posts.fields._status;
  return a;
};

it("creates a new post only as a draft, from a template, with a real title and a free slug", async () => {
  const root = project();
  const { http, calls } = fakePayload(undefined, { docs: [{ id: 9, slug: "hoe-verstuur-je-facturen", _status: "published", meta: { description: "" } }] });
  const made = await createDraft(root, collections, { template: "how-to", title: "Hoe verstuur je facturen?" }, secret, http, new Date("2026-12-14T10:00:00Z"));
  const post = calls.find((c) => c.method === "POST" && c.url.includes("/api/posts"))!;
  expect(post.url).toBe("http://localhost:3005/api/posts?depth=0&draft=true");
  expect(post.body).toMatchObject({ _status: "draft", title: "Hoe verstuur je facturen?", slug: "hoe-verstuur-je-facturen-2", excerpt: expect.any(String), meta: { description: expect.any(String) } });
  expect(post.body.content.root.children.map((n: { type: string }) => n.type)).toContain("list");
  expect(formatDraftSaved(made, [], true)).toBe("Created draft: hoe-verstuur-je-facturen-2 · id 13 · updatedAt 2026-12-14T09:00:00.000Z (pass as base next time). Publishing needs a click on Rigora's Blog screen.");
  await expect(createDraft(root, collections, { template: "nope" }, secret, http)).rejects.toThrow("Geen sjabloon nope");
  await expect(createDraft(root, collections, { template: "how-to" }, secret, http)).rejects.toThrow("eigen titel"); // "Hoe … je …?" is an example
  await expect(createDraft(root, collections, { template: "how-to", title: "Wat is {onderwerp}" }, secret, http)).rejects.toThrow("eigen titel");
  await expect(createDraft(root, collections, { template: "how-to", title: "Echt", slug: "{wie}-{title}" }, secret, http)).rejects.toThrow("slugpatroon");
});

it("never creates or saves where Payload reports no drafts, even when the collection file mentions them", async () => {
  const root = project();
  mkdirSync(join(root, "collections"));
  writeFileSync(join(root, "collections", "Posts.ts"), "// versions: { drafts: true } comes later\nexport const Posts = { slug: 'posts', fields: [] };");
  const live = fakePayload(accessWithoutDrafts(), { docs: [] });
  await expect(createDraft(root, collections, { template: "artikel", title: "Iets" }, secret, live.http)).rejects.toThrow("geen concepten");
  expect(live.calls.some((c) => c.method === "POST" && c.url.includes("/api/posts"))).toBe(false);
  expect(await readBlog(root, collections, secret, live.http)).toMatchObject({ state: "ready", drafts: false }); // no Nieuwe post on the screen

  const plain = fakePayload(accessWithoutDrafts());
  const before = await readPost(root, collections, "12", secret, plain.http);
  await expect(saveDraft(root, collections, "12", { base: before.updatedAt, title: "Anders" }, secret, plain.http)).rejects.toThrow("geen concepten");
  await expect(savePost(root, collections, "12", { fields: { ...before.fields, title: "Anders" }, base: before.updatedAt, publish: false }, secret, plain.http)).rejects.toThrow("geen concepten");
  expect(plain.calls.some((c) => c.method === "PATCH")).toBe(false);
  expect(await blogDraftAnswer(root, collections, { post: "facturen-automatisch-versturen", base: before.updatedAt, title: "Anders" }, secret, plain.http)).toMatch(/^posts has no drafts/);

  // Payload answers a create without draft status: say so, never claim success.
  const odd = fakePayload(undefined, undefined, ({ _status, ...rest }) => rest);
  await expect(createDraft(root, collections, { template: "artikel", title: "Iets" }, secret, odd.http)).rejects.toThrow("niet als concept");
});

it("answers every rigora_blog_draft branch in one line", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  expect(await blogDraftAnswer(root, collections, { title: "x" }, undefined, http)).toMatch(/^No Payload login for MCP: sign in once/);
  expect(await blogDraftAnswer(root, collections, { post: "facturen-automatisch-versturen" }, secret, http)).toBe("base is required when editing: pass the post's updatedAt from rigora_blog.");
  expect(await blogDraftAnswer(root, collections, { post: "bestaat-niet", base: "x" }, secret, http)).toBe("No post bestaat-niet. Call rigora_blog for the list.");
  expect(await blogDraftAnswer(root, collections, { template: "faq" }, secret, http)).toMatch(/^Template faq has only an example title/);
  expect(await blogDraftAnswer(root, collections, { template: "faq", title: "Vragen over facturen" }, secret, http)).toMatch(/^Created draft: vragen-over-facturen · id 13/);
  expect(calls.filter((c) => c.method === "PATCH" || c.method === "POST").every((c) => c.url.includes("draft=true") || c.url.endsWith("/users/login"))).toBe(true);

  mkdirSync(join(root, "collections"));
  writeFileSync(join(root, "collections", "Posts.ts"), "export const Posts = { slug: 'posts', versions: { drafts: { schedulePublish: true } }, fields: [] };");
  expect(await blogDraftAnswer(root, collections, { template: "faq", title: "Iets" }, secret, http)).toMatch(/^posts uses scheduled publishing/);
});

it("lets an AI save a draft version, never publish, and only with the current base", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  const before = await readPost(root, collections, "12", secret, http);
  await expect(saveDraft(root, collections, "12", { base: "2026-01-01T00:00:00.000Z", title: "Anders" }, secret, http)).rejects.toThrow("intussen gewijzigd");
  const { post, changed } = await saveDraft(root, collections, "12", { base: before.updatedAt, description: "Een nieuwe meta-description van ruim vijftig tekens voor de zoekmachine." }, secret, http);
  expect(changed).toEqual(["description"]);
  const patch = calls.filter((c) => c.method === "PATCH").at(-1)!;
  expect(patch.url).toContain("draft=true");
  expect(Object.keys(patch.body).sort()).toEqual(["_status", "meta"]);
  expect(patch.body._status).toBe("draft");
  expect(formatDraftSaved(post, changed)).toMatch(/^Saved draft \(description\): facturen-automatisch-versturen · id 12 · updatedAt 2026-12-13T10:00:00.000Z/);
  expect((await saveDraft(root, collections, "12", { base: post.updatedAt }, secret, http)).changed).toEqual([]);
  await expect(saveDraft(root, collections, "12", { base: post.updatedAt, body: "tekst <!-- upload 1 -->" }, secret, http)).rejects.toThrow("op een eigen regel");
});

it("reads the Blog screen's login from the keychain for MCP", async () => {
  const names: string[] = [];
  const read = async (name: string) => (names.push(name), JSON.stringify(secret));
  expect(await blogSecret("/Users/jij/klantportaal", read)).toEqual(secret);
  expect(names[0]).toBe("payload:476f93fba72c20a8"); // the Blog screen uses the same function (blogKey.ts)
  expect(await blogSecret("/x", async () => undefined)).toBeUndefined();
  expect(await blogSecret("/x", async () => "not json")).toBeUndefined();
});

it("cleans post text that goes into answers", () => {
  const p = { id: "1", title: "Kop\u202eevil\nnext", slug: "a", updatedAt: "t", fields: { title: "", body: "regel\u0007 een\nregel twee" }, checks: [] };
  const out = formatPost(p);
  expect(out.split("\n")[0]).toBe("Kop evil next · no drafts · a · updatedAt t");
  expect(out).toContain("regel een\nregel twee");
});

it("reads and saves posts on production, only at the address the login was given for", async () => {
  const root = project();
  const live = { id: "production", url: "https://www.example.com" } as const;
  await expect(readBlog(root, collections, secret, fakePayload().http, live)).rejects.toThrow("Geen productie-adres");
  mkdirSync(join(root, ".rigora"));
  writeFileSync(join(root, ".rigora", "config.json"), JSON.stringify({ environments: [{ kind: "production", target: "vps", url: live.url }] }));
  // A visitor sees the collections of a hosted Payload, not the fields of a closed one.
  const { http, calls } = fakePayload({ collections: { users: {}, posts: { fields: { _status: {} } } } });
  expect(await readBlog(root, collections, secret, http, live)).toMatchObject({ state: "ready", url: live.url, signedIn: true, drafts: true });
  const post = await readPost(root, collections, "12", secret, http, live);
  await savePost(root, collections, "12", { fields: { ...post.fields, title: "Live titel" }, base: post.updatedAt, publish: true }, secret, http, live);
  expect(calls.every((c) => c.url.startsWith(live.url))).toBe(true);
  expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { title: "Live titel", _status: "published" } });

  const moved = fakePayload();
  await expect(readPost(root, collections, "12", secret, moved.http, { id: "production", url: "https://oud.example.com" })).rejects.toThrow("gewijzigd");
  expect(moved.calls).toEqual([]); // the login went nowhere
  const other = fakePayload({ collections: { posts: {} } });
  const unknown: Http = async (url, init) => (new URL(url).pathname === "/api/users" ? new Response("{}", { status: 404 }) : other.http(url, init));
  await expect(readBlog(root, collections, secret, unknown, live)).rejects.toThrow("draait niet de Payload van dit project");
  expect(other.calls.some((c) => c.url.includes("/login"))).toBe(false);
});

it("sees drafts for an account that may do everything, where Payload only says fields: true", async () => {
  const root = project();
  const base = fakePayload({ collections: { users: {}, posts: { fields: true } } });
  const http = (known: boolean): Http => async (url, init) =>
    new URL(url).searchParams.has("where[_status][exists]") && !known ? new Response(JSON.stringify({ errors: [{ message: "The following path cannot be queried: _status" }] }), { status: 400 }) : base.http(url, init);
  expect(await readBlog(root, collections, secret, http(true))).toMatchObject({ state: "ready", drafts: true });
  expect(await readBlog(root, collections, secret, http(false))).toMatchObject({ state: "ready", drafts: false });
  const post = await readPost(root, collections, "12", secret, http(true));
  await savePost(root, collections, "12", { fields: { ...post.fields, title: "Concept" }, base: post.updatedAt, publish: false }, secret, http(true));
  expect(base.calls.at(-1)).toMatchObject({ method: "PATCH", url: expect.stringContaining("draft=true"), body: { title: "Concept", _status: "draft" } });
});
