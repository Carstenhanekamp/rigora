import { devUrl, payloadApi, type Http } from "@rigora/adapters";
import type { Collection } from "@rigora/protocol";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { formatBlog, formatPost, readBlog, readPost, savePost } from "./blog.ts";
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
function fakePayload(access = fixture("access.json")) {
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
    if (path === "/api/posts") return json(200, fixture("posts-list.json"));
    if (path === "/api/posts/12" && init?.method === "PATCH") return json(200, { doc: (post = { ...post, ...body, updatedAt: "2026-12-13T10:00:00.000Z" }), message: "Updated successfully." });
    if (path === "/api/posts/12") return json(200, post);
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
  expect(calls.at(-1)!.url).toBe("http://localhost:3005/api/posts?limit=200&depth=0&draft=true&sort=-updatedAt");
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
  expect(formatPost(post).split("\n")[0]).toBe("Facturen automatisch versturen · draft · facturen-automatisch-versturen · updated 2026-12-12T16:42:00.000Z");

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
