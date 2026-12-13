import { devUrl, fromMarkdown, payloadApi, PayloadError, toMarkdown, type Http, type PayloadDoc, type PayloadSecret } from "@rigora/adapters";
import type { Blog, BlogFields, BlogMapping, BlogPost, BlogPostDetail, Collection } from "@rigora/protocol";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { blogChecks, blogScore } from "./blogChecks.ts";

// Blog (plan 0023): the posts collection from the index, its posts from the project's own running Payload.

// A collection with rich text and a name like posts, blog or articles.
export const postsCollection = (collections: Collection[]) =>
  collections.find((c) => !c.global && /post|blog|article|news|bericht/i.test(c.slug) && c.fields.some((f) => f.type === "richText"));

export function mappingOf(c: Collection): BlogMapping {
  const find = (names: string[], types: string[]) => names.map((n) => c.fields.find((f) => f.name === n && types.includes(f.type))).find(Boolean)?.name;
  return {
    title: find(["title", "name"], ["text"]) ?? "title",
    slug: find(["slug"], ["text"]),
    excerpt: find(["excerpt", "intro", "summary", "description", "lead"], ["textarea", "text"]),
    body: find(["content", "body", "text"], ["richText"]) ?? c.fields.find((f) => f.type === "richText")!.name,
    seo: find(["meta", "seo"], ["group"]),
    date: find(["publishedAt", "publishedDate", "publishDate", "date"], ["date"]),
  };
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
// The SEO plugin adds `meta` without a field in the collection file, so the document decides too.
const seoOf = (m: BlogMapping, doc: PayloadDoc) => m.seo ?? (doc.meta && typeof doc.meta === "object" ? "meta" : undefined);

const postOf = (m: BlogMapping, d: PayloadDoc): BlogPost => ({
  id: String(d.id),
  title: str(d[m.title]) ?? "",
  slug: m.slug ? str(d[m.slug]) : undefined,
  status: d._status === "draft" || d._status === "published" ? d._status : undefined,
  date: m.date ? str(d[m.date]) : undefined,
  updatedAt: str(d.updatedAt) ?? "",
});

function detailOf(m: BlogMapping, d: PayloadDoc): BlogPostDetail {
  const seo = seoOf(m, d);
  const fields: BlogFields = {
    title: str(d[m.title]) ?? "",
    slug: m.slug ? (str(d[m.slug]) ?? "") : undefined,
    excerpt: m.excerpt ? (str(d[m.excerpt]) ?? "") : undefined,
    description: seo ? (str((d[seo] as Record<string, unknown> | null)?.description) ?? "") : undefined,
    body: toMarkdown(d[m.body]).markdown,
  };
  return { ...postOf(m, d), fields, checks: blogChecks(fields) };
}

async function connect(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http) {
  const c = postsCollection(collections);
  if (!c) return undefined;
  const url = devUrl(await readFile(join(root, "package.json"), "utf8").catch(() => "{}"));
  const mapping = mappingOf(c);
  const expected = [mapping.title, mapping.body].filter((name) => c.fields.some((f) => f.name === name));
  return { c, url, mapping, api: payloadApi(url, c.slug, secret, http, expected) };
}

// The heading levels the collection's Lexical editor allows (HeadingFeature's enabledHeadingSizes), when the file says.
// shortcut: the first such list in the collection file; with two rich text fields that differ, the wrong one may count.
async function headingsOf(root: string, c: Collection) {
  const text = await readFile(join(root, ...c.file.split("/")), "utf8").catch(() => "");
  const list = /enabledHeadingSizes\s*:\s*\[([^\]]*)\]/.exec(text)?.[1];
  return list ? [...list.matchAll(/h[1-6]/g)].map((m) => m[0]) : undefined;
}

// Without a secret the list is what Payload shows anyone; the screen asks for a login then, MCP shows it as is.
export async function readBlog(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http): Promise<Blog> {
  const p = await connect(root, collections, secret, http);
  if (!p) return { state: "none" };
  try {
    const docs = await p.api.list();
    return { state: "ready", url: p.url, collection: p.c.slug, file: p.c.file, mapping: p.mapping, signedIn: !!secret, drafts: docs.some((d) => "_status" in d), posts: docs.map((d) => postOf(p.mapping, d)) };
  } catch (error) {
    if (!(error instanceof PayloadError) || error.kind === "api") throw error;
    if (error.kind === "offline") return { state: "offline", url: p.url, collection: p.c.slug };
    return { state: "login", url: p.url, collection: p.c.slug, message: secret ? error.message : undefined };
  }
}

async function api(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http) {
  const p = await connect(root, collections, secret, http);
  if (!p) throw new Error("Geen blog-collectie gevonden");
  return p;
}

export async function readPost(root: string, collections: Collection[], id: string, secret?: PayloadSecret, http?: Http): Promise<BlogPostDetail> {
  const p = await api(root, collections, secret, http);
  return detailOf(p.mapping, await p.api.get(id));
}

// base: the post's updatedAt when the edit started; when it changed since (someone saved in Payload's admin), nothing is written.
// publish: false saves a draft version (collections with drafts); true makes it the published version.
export async function savePost(root: string, collections: Collection[], id: string, change: { fields: BlogFields; base: string; publish: boolean }, secret?: PayloadSecret, http?: Http): Promise<BlogPostDetail> {
  const { c, mapping: m, api: payload } = await api(root, collections, secret, http);
  const f = change.fields;
  if (typeof f?.title !== "string" || typeof f.body !== "string") throw new Error("Geen post om op te slaan");
  const doc = await payload.get(id);
  if (doc.updatedAt !== change.base) throw new Error("Deze post is intussen gewijzigd. Kopieer je wijziging, kies Herstellen en voeg hem opnieuw toe.");
  // Only what changed is sent; an untouched body is never rebuilt.
  const now = detailOf(m, doc).fields;
  const data: Record<string, unknown> = {};
  if (f.title !== now.title) data[m.title] = f.title;
  if (f.body !== now.body) data[m.body] = fromMarkdown(f.body, doc[m.body], await headingsOf(root, c));
  if (m.slug && typeof f.slug === "string" && f.slug !== now.slug) data[m.slug] = f.slug;
  if (m.excerpt && typeof f.excerpt === "string" && f.excerpt !== now.excerpt) data[m.excerpt] = f.excerpt;
  const seo = seoOf(m, doc);
  if (seo && typeof f.description === "string" && f.description !== now.description) data[seo] = { ...((doc[seo] as object | null) ?? {}), description: f.description };
  const drafts = "_status" in doc;
  if (drafts) data._status = change.publish ? "published" : "draft";
  if (!Object.keys(data).length) return detailOf(m, doc);
  return detailOf(m, await payload.update(id, data, drafts && !change.publish));
}

const day = (iso?: string) => (iso ? iso.slice(0, 10) : "");

export function formatBlog(b: Blog): string {
  if (b.state === "none") return "No blog found: no Payload collection with a rich text field and a name like posts, blog or articles.";
  if (b.state === "offline") return `Blog: collection ${b.collection}. No dev server answers on ${b.url}; start the project's dev server to read posts.`;
  if (b.state === "login") return `Blog: collection ${b.collection} on ${b.url}. Payload only shows posts after a login; edit them on Rigora's Blog screen.`;
  const drafts = b.posts.filter((p) => p.status === "draft").length;
  const MAX = 50;
  const width = Math.max(0, ...b.posts.map((p) => (p.slug ?? p.id).length)) + 2;
  return [
    `${b.posts.length} posts in ${b.collection} (${b.file}) on ${b.url}${b.drafts ? `, ${drafts} drafts` : ""}.${b.signedIn ? "" : " Without a login: only what Payload shows anyone."}`,
    ...b.posts.slice(0, MAX).map((p) => `${(p.status ?? "").padEnd(9)} ${day(p.date ?? p.updatedAt).padEnd(10)}  ${(p.slug ?? p.id).padEnd(width)}${p.title}`),
    ...(b.posts.length > MAX ? [`… ${b.posts.length - MAX} more; ask for one with post.`] : []),
  ].join("\n");
}

export function formatPost(p: BlogPostDetail): string {
  const BODY = 4000; // a short answer: the start of the body
  const open = p.checks.filter((k) => k.state !== "ok");
  return [
    `${p.title} · ${p.status ?? "no drafts"} · ${p.slug ?? p.id} · updated ${p.updatedAt}`,
    ...(p.fields.excerpt ? [`Excerpt: ${p.fields.excerpt}`] : []),
    ...(p.fields.description !== undefined ? [`Meta description: ${p.fields.description || "(empty)"}`] : []),
    `Checks: SEO ${blogScore(p.checks, "seo")}, GEO ${blogScore(p.checks, "geo")}${open.length ? "" : ", all fine"}`,
    ...open.map((k) => `  ${k.state === "bad" ? "problem" : "warning"}  ${k.group}  ${k.text}`),
    "",
    p.fields.body.length > BODY ? `${p.fields.body.slice(0, BODY)}\n… ${p.fields.body.length - BODY} more characters` : p.fields.body,
  ].join("\n");
}
