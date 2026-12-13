import { devUrl, fromMarkdown, payloadApi, PayloadError, payloadKeyName, readKeychain, secretOf, toMarkdown, type Http, type PayloadDoc, type PayloadSecret } from "@rigora/adapters";
import type { Blog, BlogFields, BlogMapping, BlogPost, BlogPostDetail, BlogTemplate, Collection } from "@rigora/protocol";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { blogChecks, blogScore } from "./blogChecks.ts";
import { BUILT_IN, parseTemplate, slugOf } from "./blogTemplates.ts";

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

// Whether saves make draft versions: a post has `_status`, or the collection file sets `drafts` (also with no posts yet).
const draftsIn = async (root: string, c: Collection) => /\bdrafts\s*:\s*(true|\{)/.test(await readFile(join(root, ...c.file.split("/")), "utf8").catch(() => ""));

// Without a secret the list is what Payload shows anyone; the screen asks for a login then, MCP shows it as is.
export async function readBlog(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http): Promise<Blog> {
  const p = await connect(root, collections, secret, http);
  if (!p) return { state: "none" };
  try {
    const docs = await p.api.list();
    return { state: "ready", url: p.url, collection: p.c.slug, file: p.c.file, mapping: p.mapping, signedIn: !!secret, drafts: docs.some((d) => "_status" in d) || (await draftsIn(root, p.c)), posts: docs.map((d) => postOf(p.mapping, d)) };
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

// For `rigora mcp`: the login the Blog screen put in the OS keychain (decision 0025). None on Windows (no reader).
export async function blogSecret(projectPath: string, read: (name: string) => Promise<string | undefined> = readKeychain): Promise<PayloadSecret | undefined> {
  const stored = await read(payloadKeyName(projectPath));
  try {
    return stored ? secretOf(JSON.parse(stored)) : undefined;
  } catch {
    return undefined;
  }
}

// Built-in templates, then the project's own `.rigora/templates/blog/*.md`, which win by name.
export async function readTemplates(root: string): Promise<BlogTemplate[]> {
  const dir = join(root, ".rigora", "templates", "blog");
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => /^[\w-]+\.md$/.test(f)).sort();
  const own = await Promise.all(files.map(async (f) => parseTemplate(f.slice(0, -3), await readFile(join(dir, f), "utf8"), "project")));
  const byName = new Map(Object.entries(BUILT_IN).map(([name, text]) => [name, parseTemplate(name, text, "built-in")]));
  for (const t of own) byName.set(t.name, t);
  return [...byName.values()];
}

// A new post from a template, always as a draft; given values win over the template's. A collection without
// drafts gets no new post from Rigora: it would be live at once.
export async function createDraft(
  root: string,
  collections: Collection[],
  input: { template: string; title?: string; slug?: string; excerpt?: string; description?: string; body?: string },
  secret?: PayloadSecret,
  http?: Http,
  today = new Date(),
): Promise<BlogPostDetail> {
  const { c, mapping: m, api: payload } = await api(root, collections, secret, http);
  const t = (await readTemplates(root)).find((x) => x.name === input.template);
  if (!t) throw new Error(`Geen sjabloon ${input.template}`);
  const docs = await payload.list();
  if (!docs.some((d) => "_status" in d) && !(await draftsIn(root, c))) throw new Error(`${c.slug} heeft geen concepten: een nieuwe post zou meteen live staan. Maak hem in Payload.`);
  const title = (input.title ?? t.title).trim();
  if (!title) throw new Error("Geef de post een titel");
  const data: Record<string, unknown> = { [m.title]: title, [m.body]: fromMarkdown(input.body ?? t.body, undefined, await headingsOf(root, c)) };
  if (m.slug) data[m.slug] = slugOf(input.slug ?? t.slug, title, today);
  if (m.excerpt && (input.excerpt ?? t.excerpt) !== undefined) data[m.excerpt] = input.excerpt ?? t.excerpt;
  const seo = m.seo ?? docs.map((d) => seoOf(m, d)).find(Boolean);
  if (seo && (input.description ?? t.description) !== undefined) data[seo] = { description: input.description ?? t.description };
  return detailOf(m, await payload.create(data));
}

// An AI's edit of a post (rigora_blog_draft): only as a draft version, after the same checks as the screen's save.
// The live version of a published post stays as it is; a collection without drafts is refused.
export async function saveDraft(
  root: string,
  collections: Collection[],
  id: string,
  change: { base: string } & Partial<BlogFields>,
  secret?: PayloadSecret,
  http?: Http,
): Promise<{ post: BlogPostDetail; changed: string[] }> {
  const { base, ...given } = change;
  const now = await readPost(root, collections, id, secret, http);
  if (!now.status) throw new Error("This collection has no drafts, so a save would go live; that needs a click on Rigora's Blog screen.");
  const fields: BlogFields = { ...now.fields };
  for (const k of ["title", "slug", "excerpt", "description", "body"] as const) if (typeof given[k] === "string" && now.fields[k] !== undefined) fields[k] = given[k]!;
  const changed = (Object.keys(fields) as (keyof BlogFields)[]).filter((k) => fields[k] !== now.fields[k]);
  if (!changed.length) return { post: now, changed };
  return { post: await savePost(root, collections, id, { fields, base, publish: false }, secret, http), changed };
}

const day = (iso?: string) => (iso ? iso.slice(0, 10) : "");
// Post text is untrusted: no control or direction characters, single lines cut short; the body keeps its newlines.
const line = (v: unknown, max = 160) => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").slice(0, max);
const text = (v: string) => v.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");

export function formatBlog(b: Blog): string {
  if (b.state === "none") return "No blog found: no Payload collection with a rich text field and a name like posts, blog or articles.";
  if (b.state === "offline") return `Blog: collection ${b.collection}. No dev server answers on ${b.url}; start the project's dev server to read posts.`;
  if (b.state === "login") return `Blog: collection ${b.collection} on ${b.url}. Payload only shows posts after a login; sign in once on Rigora's Blog screen.`;
  const drafts = b.posts.filter((p) => p.status === "draft").length;
  const MAX = 50;
  const width = Math.max(0, ...b.posts.map((p) => line(p.slug ?? p.id, 80).length)) + 2;
  return [
    `${b.posts.length} posts in ${b.collection} (${b.file}) on ${b.url}${b.drafts ? `, ${drafts} drafts` : ""}.${b.signedIn ? "" : " Without a login: only what Payload shows anyone."}`,
    ...b.posts.slice(0, MAX).map((p) => `${(p.status ?? "").padEnd(9)} ${day(p.date ?? p.updatedAt).padEnd(10)}  ${line(p.slug ?? p.id, 80).padEnd(width)}${line(p.title)}`),
    ...(b.posts.length > MAX ? [`… ${b.posts.length - MAX} more; ask for one with post.`] : []),
  ].join("\n");
}

export function formatPost(p: BlogPostDetail): string {
  const BODY = 4000; // a short answer: the start of the body
  const open = p.checks.filter((k) => k.state !== "ok");
  const body = text(p.fields.body);
  return [
    `${line(p.title)} · ${p.status ?? "no drafts"} · ${line(p.slug ?? p.id, 80)} · updatedAt ${p.updatedAt}`,
    ...(p.fields.excerpt ? [`Excerpt: ${line(p.fields.excerpt, 400)}`] : []),
    ...(p.fields.description !== undefined ? [`Meta description: ${line(p.fields.description, 400) || "(empty)"}`] : []),
    `Checks: SEO ${blogScore(p.checks, "seo")}, GEO ${blogScore(p.checks, "geo")}${open.length ? "" : ", all fine"}`,
    ...open.map((k) => `  ${k.state === "bad" ? "problem" : "warning"}  ${k.group}  ${line(k.text)}`),
    "",
    body.length > BODY ? `${body.slice(0, BODY)}\n… ${body.length - BODY} more characters` : body,
  ].join("\n");
}

export const formatTemplates = (list: BlogTemplate[]) =>
  [`${list.length} templates for new posts (project templates in .rigora/templates/blog override built-ins by name):`, ...list.map((t) => `${t.name.padEnd(12)}${t.source === "project" ? "project " : "built-in"}  ${line(t.label, 40)}  ${line(t.title, 80)}`)].join("\n");

// One line on what changed, and the updatedAt to send as base next time.
export const formatDraftSaved = (p: BlogPostDetail, changed: string[], created = false) =>
  `${created ? "Created draft" : changed.length ? `Saved draft (${changed.join(", ")})` : "Nothing changed"}: ${line(p.slug ?? p.id, 80)} · id ${p.id} · updatedAt ${p.updatedAt} (pass as base next time). Publishing needs a click on Rigora's Blog screen.`;
