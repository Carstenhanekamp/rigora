import { fromMarkdown, payloadApi, PayloadError, readKeychain, secretOf, toMarkdown, type Http, type PayloadDoc, type PayloadSecret } from "@rigora/adapters";
import type { Blog, BlogChoice, BlogExtra, BlogExtraValue, BlogFields, BlogMapping, BlogMedia, BlogPost, BlogPostDetail, BlogRef, BlogTemplate, Collection, Field } from "@rigora/protocol";
import { readdir, readFile } from "node:fs/promises";
import { payloadCollections, placeOf, type ContentWhere } from "./payloadPlaces.ts";
import { join } from "node:path";
import { blogChecks, blogScore } from "./blogChecks.ts";
import { payloadKeyName } from "./blogKey.ts";
import { BUILT_IN, needsTitle, parseTemplate, PLACEHOLDER, slugOf } from "./blogTemplates.ts";
import { humanize, titleField } from "./contentFields.ts";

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
    extras: extrasOf(c),
  };
}

// Category, tags, author and featured image (plan 0042): by name and type, only when the collection has them.
// Never a read-only or hidden field; a relationship or upload to more than one collection is left to Payload.
const ROLES = [
  ["category", ["category", "categories", "categorie"], ["relationship", "select"]],
  ["tags", ["tags", "tag", "keywords"], ["relationship", "select", "text"]],
  ["author", ["author", "authors", "auteur"], ["relationship", "select"]],
] as const;
const IMAGES = ["heroImage", "featuredImage", "image", "coverImage", "cover", "thumbnail"];
const usable = (f: Field) =>
  !f.readOnly && !f.hidden && (f.type === "select" ? !!f.options?.length : f.type === "text" ? !!f.list : f.relationTo?.length === 1);

function extrasOf(c: Collection): BlogExtra[] {
  const of = (f: Field, role: BlogExtra["role"]): BlogExtra => ({ name: f.name, role, type: f.type as BlogExtra["type"], relationTo: f.relationTo?.[0], many: !!f.list, options: f.options });
  const out: BlogExtra[] = [];
  for (const [role, names, types] of ROLES) {
    const f = names.map((n) => c.fields.find((x) => x.name === n)).find((x) => x && (types as readonly string[]).includes(x.type) && usable(x));
    if (f) out.push(of(f, role));
  }
  const uploads = c.fields.filter((f) => f.type === "upload" && !f.list && usable(f));
  const image = IMAGES.map((n) => uploads.find((f) => f.name === n)).find(Boolean) ?? uploads[0];
  if (image) out.push(of(image, "image"));
  return out;
}

// depth 0 gives ids; a populated doc or { relationTo, value } gives its id.
const refOf = (v: unknown): BlogRef | undefined => {
  const x = v && typeof v === "object" ? ((v as { value?: unknown }).value ?? (v as { id?: unknown }).id) : v;
  return typeof x === "string" || typeof x === "number" ? x : undefined;
};
const isRef = (x: BlogRef | string | undefined): x is BlogRef => x !== undefined;
function extraValue(e: BlogExtra, v: unknown): BlogExtraValue {
  const one = (x: unknown) => (e.type === "relationship" || e.type === "upload" ? refOf(x) : typeof x === "string" ? x : undefined);
  if (e.many) return Array.isArray(v) ? (v.map(one).filter(isRef) as BlogRef[]) : [];
  return one(v) ?? null;
}

// A value from the screen, checked against its field before it goes to Payload.
export function cleanExtra(e: BlogExtra, v: unknown): BlogExtraValue {
  const bad = () => new Error(`${humanize(e.name)}: geen geldige waarde`);
  const one = (x: unknown): BlogRef => {
    if (e.type === "select") {
      if (typeof x !== "string" || !e.options?.includes(x)) throw bad();
      return x;
    }
    if (e.type === "text") {
      if (typeof x !== "string" || !x.trim() || x.length > 100) throw bad();
      return x.trim();
    }
    if ((typeof x === "string" && /^[\w-]{1,64}$/.test(x)) || (typeof x === "number" && Number.isSafeInteger(x))) return x;
    throw bad();
  };
  if (e.many) {
    if (!Array.isArray(v) || v.length > 50) throw bad();
    return v.map(one);
  }
  return v === null || v === "" ? null : one(v);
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
    ...(m.extras?.length ? { extra: Object.fromEntries(m.extras.map((e) => [e.name, extraValue(e, d[e.name])])) } : {}),
  };
  return { ...postOf(m, d), fields, checks: blogChecks(fields) };
}

// where: the dev server, or from the screen also production and staging (decision 0081); MCP never passes it.
async function connect(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http, where: ContentWhere = "local") {
  const c = postsCollection(collections);
  if (!c) return undefined;
  const { url, hosted } = await placeOf(root, where);
  const mapping = mappingOf(c);
  const expected = [mapping.title, mapping.body].filter((name) => c.fields.some((f) => f.name === name));
  // On a hosted Payload every collection of the project must be there, as on Content.
  return { c, url, mapping, api: hosted ? payloadApi(url, c.slug, secret, http, [], { collections: payloadCollections(collections).map((x) => x.slug), hosted }) : payloadApi(url, c.slug, secret, http, expected) };
}

// The heading levels the collection's Lexical editor allows (HeadingFeature's enabledHeadingSizes), when the file says.
// shortcut: the first such list in the collection file; with two rich text fields that differ, the wrong one may count.
export async function headingsOf(root: string, c: { file: string }) {
  const text = await readFile(join(root, ...c.file.split("/")), "utf8").catch(() => "");
  const list = /enabledHeadingSizes\s*:\s*\[([^\]]*)\]/.exec(text)?.[1];
  return list ? [...list.matchAll(/h[1-6]/g)].map((m) => m[0]) : undefined;
}

// Scheduled publishing can make a draft go live without a click, so AI tools do not write there.
// shortcut: read from the collection file; only ever used to refuse, so a mention in a comment errs on the safe side.
// shortcut: a versions config from another file is not seen; any mention of schedulePublish in the file counts.
export const schedules = async (root: string, c: Collection) => /schedulePublish/.test(await readFile(join(root, ...c.file.split("/")), "utf8").catch(() => ""));

// Without a secret the list is what Payload shows anyone; the screen asks for a login then, MCP shows it as is.
export async function readBlog(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http, where: ContentWhere = "local"): Promise<Blog> {
  const p = await connect(root, collections, secret, http, where);
  if (!p) return { state: "none" };
  try {
    const docs = await p.api.list();
    return { state: "ready", url: p.url, collection: p.c.slug, file: p.c.file, mapping: p.mapping, signedIn: !!secret, drafts: secret ? await p.api.drafts() : docs.some((d) => "_status" in d), posts: docs.map((d) => postOf(p.mapping, d)) };
  } catch (error) {
    if (!(error instanceof PayloadError) || error.kind === "api") throw error;
    if (error.kind === "offline") return { state: "offline", url: p.url, collection: p.c.slug };
    return { state: "login", url: p.url, collection: p.c.slug, message: secret ? error.message : undefined };
  }
}

async function api(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http, where?: ContentWhere) {
  const p = await connect(root, collections, secret, http, where);
  if (!p) throw new Error("Geen blog-collectie gevonden");
  return p;
}

export async function readPost(root: string, collections: Collection[], id: string, secret?: PayloadSecret, http?: Http, where?: ContentWhere): Promise<BlogPostDetail> {
  const p = await api(root, collections, secret, http, where);
  return detailOf(p.mapping, await p.api.get(id));
}

// base: the post's updatedAt when the edit started; when it changed since (someone saved in Payload's admin), nothing is written.
// publish: false saves a draft version; true makes it the published version. Without drafts every save is live,
// so only publish: true (a click on Opslaan) may write there.
export async function savePost(root: string, collections: Collection[], id: string, change: { fields: BlogFields; base: string; publish: boolean }, secret?: PayloadSecret, http?: Http, where?: ContentWhere): Promise<BlogPostDetail> {
  const { c, mapping: m, api: payload } = await api(root, collections, secret, http, where);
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
  for (const [k, v] of Object.entries(f.extra ?? {})) {
    const e = m.extras?.find((x) => x.name === k);
    if (!e) throw new Error(`${humanize(k)} kan hier niet worden bewerkt; open de post in Payload`);
    // Only a changed value is checked and sent: a stored value that no longer fits (an old option) never blocks a save.
    if (JSON.stringify(v) === JSON.stringify(now.extra?.[k])) continue;
    const value = cleanExtra(e, v);
    if (JSON.stringify(value) !== JSON.stringify(now.extra?.[k])) data[k] = value;
  }
  const drafts = await payload.drafts();
  if (!drafts && !change.publish) throw new Error(`${c.slug} heeft geen concepten: opslaan zet de post meteen live.`);
  if (drafts) data._status = change.publish ? "published" : "draft";
  if (!Object.keys(data).length) return detailOf(m, doc);
  return detailOf(m, await payload.update(id, data, drafts && !change.publish));
}

// The choices of the relationship and select extras: the first 50 records of each related collection, by their
// title field (as the Content screen picks it). A collection the login cannot read gives no choices.
const CHOICES = 50;
export async function readChoices(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http, where?: ContentWhere): Promise<Record<string, BlogChoice[]>> {
  const p = await api(root, collections, secret, http, where);
  const out: Record<string, BlogChoice[]> = {};
  for (const e of p.mapping.extras ?? []) {
    if (e.type === "select") out[e.name] = (e.options ?? []).map((o) => ({ value: o, label: o }));
    if (e.type !== "relationship" || !e.relationTo) continue;
    const related = collections.find((c) => c.slug === e.relationTo);
    const title = related ? titleField(related.fields.filter((f) => !f.hidden)) : "id";
    const r = await p.api
      .of(e.relationTo)
      .page({ page: 1, limit: CHOICES, select: title === "id" ? [] : [title] })
      .catch((error) => (error instanceof PayloadError && error.kind !== "offline" ? undefined : Promise.reject(error)));
    out[e.name] = (r?.docs ?? []).map((d) => ({ value: d.id, label: line(title !== "id" && d[title] ? d[title] : `#${d.id}`, 80) }));
  }
  return out;
}

// Whether the media collection's alt text may be edited here.
export const altEditable = (collections: Collection[], slug: string) =>
  !!collections.find((c) => c.slug === slug)?.fields.some((f) => f.name === "alt" && (f.type === "text" || f.type === "textarea") && !f.readOnly && !f.hidden);

// A media collection through a post's or record's login (the Blog's featured image, the Content screen's photos).
export type MediaApi = { image: (url: string) => Promise<string | undefined>; docs: ReturnType<ReturnType<typeof payloadApi>["of"]>; alt: boolean };

// The featured image's media collection.
async function media(root: string, collections: Collection[], secret?: PayloadSecret, http?: Http, where?: ContentWhere): Promise<MediaApi> {
  const p = await api(root, collections, secret, http, where);
  const e = p.mapping.extras?.find((x) => x.role === "image");
  if (!e?.relationTo) throw new Error(`${p.c.slug} heeft geen uitgelichte foto`);
  return { image: p.api.image, docs: p.api.of(e.relationTo), alt: altEditable(collections, e.relationTo) };
}
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

export const readMedia = async (root: string, collections: Collection[], id: string, secret?: PayloadSecret, http?: Http, where?: ContentWhere): Promise<BlogMedia> =>
  mediaDoc(await media(root, collections, secret, http, where), id);

export const mediaDoc = async (m: MediaApi, id: string, big = false): Promise<BlogMedia> => mediaFrom(m, await m.docs.get(id), big);

// A media doc as the screens show it. big: a larger size for the media library's detail (plan 0062), the first that
// loads of medium, large and the original; else the thumbnail (or the original when there is none).
export async function mediaFrom(m: MediaApi, d: PayloadDoc, big = false): Promise<BlogMedia> {
  const sizes = d.sizes as Record<string, { url?: unknown } | undefined> | undefined;
  const urls = (big ? [sizes?.medium?.url, sizes?.large?.url, d.url, sizes?.thumbnail?.url, d.thumbnailURL] : [sizes?.thumbnail?.url, d.thumbnailURL, d.url]).filter((u): u is string => typeof u === "string" && u !== "");
  let thumb: string | undefined;
  for (const u of big ? urls : urls.slice(0, 1)) if ((thumb = await m.image(u))) break;
  return { id: d.id, filename: str(d.filename), width: num(d.width), height: num(d.height), filesize: num(d.filesize), updatedAt: str(d.updatedAt), ...(m.alt ? { alt: str(d.alt) ?? "" } : {}), thumb };
}

// Vervangen: 20 media docs, newest first, or those whose file name contains the words. No uploads (plan 0042).
export const listMedia = async (root: string, collections: Collection[], search: string | undefined, secret?: PayloadSecret, http?: Http, where?: ContentWhere): Promise<BlogChoice[]> =>
  mediaChoices(await media(root, collections, secret, http, where), search);

export async function mediaChoices(m: MediaApi, search: string | undefined): Promise<BlogChoice[]> {
  const text = search?.trim().slice(0, 100);
  const r = await m.docs.page({ page: 1, limit: 20, select: ["filename"], search: text ? { field: "filename", text } : undefined });
  return (r.docs ?? []).map((d) => ({ value: d.id, label: line(str(d.filename) ?? `#${d.id}`, 80) }));
}

// The alt text, saved on the media doc on a click, with that doc's own updatedAt check (as the post's).
export const saveAlt = async (root: string, collections: Collection[], id: string, change: { alt: unknown; base: unknown }, secret?: PayloadSecret, http?: Http, where?: ContentWhere): Promise<BlogMedia> =>
  saveAltOn(await media(root, collections, secret, http, where), id, change);

// The alt text on any media collection (the Blog's featured image, the media library).
// reopen: what to open again after someone else's change ("de post" on Blog, "de foto" on Media).
export async function saveAltOn(m: MediaApi, id: string, change: { alt: unknown; base: unknown }, big = false, reopen = "de post"): Promise<BlogMedia> {
  if (!m.alt) throw new Error("De media-collectie heeft geen bewerkbaar alt-veld; bewerk het in Payload");
  if (typeof change.alt !== "string" || change.alt.length > 1000) throw new Error("Alt-tekst: geen geldige waarde");
  const d = await m.docs.get(id);
  if (!d.updatedAt) throw new Error("Deze foto heeft geen wijzigingstijd, dus Rigora kan niet zien of iemand anders hem wijzigde. Bewerk hem in Payload.");
  if (d.updatedAt !== change.base) throw new Error(`Deze foto is intussen gewijzigd. Kopieer je alt-tekst en open ${reopen} opnieuw.`);
  if (d.alt !== change.alt) await m.docs.update(id, { alt: change.alt }, false);
  return mediaDoc(m, id, big);
}

// For `rigora mcp`: the login the Blog screen put in the OS keychain (decision 0025). None on Windows (no reader).
export async function blogSecret(projectPath: string, read: (name: string) => Promise<string | undefined> = readKeychain): Promise<PayloadSecret | undefined> {
  const stored = await read(await payloadKeyName(projectPath));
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
  where?: ContentWhere,
): Promise<BlogPostDetail> {
  const { c, mapping: m, api: payload } = await api(root, collections, secret, http, where);
  const t = (await readTemplates(root)).find((x) => x.name === input.template);
  if (!t) throw new Error(`Geen sjabloon ${input.template}`);
  if (!(await payload.drafts())) throw new Error(`${c.slug} heeft geen concepten: een nieuwe post zou meteen live staan. Maak hem in Payload.`);
  const docs = await payload.list();
  const title = (input.title ?? t.title).trim();
  if (!title || PLACEHOLDER.test(title)) throw new Error(`Geef de post een eigen titel; "${t.title}" uit het sjabloon is een voorbeeld.`);
  const pattern = input.slug ?? t.slug;
  if (/\{(?!title\}|date\})[^}]*\}/.test(pattern)) throw new Error(`Onbekend veld in het slugpatroon ${pattern}; gebruik {title} en {date}.`);
  const data: Record<string, unknown> = { [m.title]: title, [m.body]: fromMarkdown(input.body ?? t.body, undefined, await headingsOf(root, c)) };
  if (m.slug) {
    const taken = new Set(docs.map((d) => d[m.slug!]));
    const slug = slugOf(pattern, title, today) || "post";
    let unique = slug;
    for (let n = 2; taken.has(unique); n++) unique = `${slug}-${n}`;
    data[m.slug] = unique;
  }
  if (m.excerpt && (input.excerpt ?? t.excerpt) !== undefined) data[m.excerpt] = input.excerpt ?? t.excerpt;
  const seo = m.seo ?? docs.map((d) => seoOf(m, d)).find(Boolean);
  if (seo && (input.description ?? t.description) !== undefined) data[seo] = { description: input.description ?? t.description };
  const made = await payload.create(data);
  if (made?._status !== "draft") throw new Error(`Payload bewaarde de post ${String(made?.id ?? "")} niet als concept: hij kan nu live staan. Controleer hem meteen in Payload.`);
  return detailOf(m, made);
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
  const { base, extra, ...given } = change;
  const now = await readPost(root, collections, id, secret, http);
  const fields: BlogFields = { ...now.fields };
  for (const k of ["title", "slug", "excerpt", "description", "body"] as const) if (typeof given[k] === "string" && now.fields[k] !== undefined) fields[k] = given[k]!;
  // Category, tags and author by field name, checked by savePost; the featured image only on the Blog screen.
  const image = postsCollection(collections) && mappingOf(postsCollection(collections)!).extras?.find((e) => e.role === "image")?.name;
  if (extra && image && image in extra) throw new Error(`${image} is the featured image; pick it on Rigora's Blog screen.`);
  if (extra) fields.extra = { ...now.fields.extra, ...extra };
  const changed = [
    ...(["title", "slug", "excerpt", "description", "body"] as const).filter((k) => fields[k] !== now.fields[k]),
    ...Object.keys(extra ?? {}).filter((k) => JSON.stringify(fields.extra?.[k]) !== JSON.stringify(now.fields.extra?.[k])),
  ];
  if (!changed.length) return { post: now, changed };
  return { post: await savePost(root, collections, id, { fields, base, publish: false }, secret, http), changed };
}

// rigora_blog_draft: every branch answers in one short line (plan 0024, decision 0025).
export async function blogDraftAnswer(
  root: string,
  collections: Collection[],
  input: { post?: string; base?: string; template?: string } & Partial<BlogFields>,
  secret?: PayloadSecret,
  http?: Http,
): Promise<string> {
  if (!secret) return "No Payload login for MCP: sign in once on Rigora's Blog screen (on Windows MCP cannot read the keychain yet).";
  const c = postsCollection(collections);
  if (!c) return formatBlog({ state: "none" });
  if (await schedules(root, c)) return `${c.slug} uses scheduled publishing, so a draft could go live without a click; edit it on Rigora's Blog screen.`;
  const { post, base, template, ...fields } = input;
  if (!post && fields.extra) return "extra is for editing: create the draft first, then pass post, base and extra.";
  if (!post) {
    const t = (await readTemplates(root)).find((x) => x.name === (template ?? "artikel"));
    if (t && needsTitle(t) && !fields.title?.trim()) return `Template ${t.name} has only an example title ("${t.title}"); pass title.`;
    return formatDraftSaved(await createDraft(root, collections, { template: template ?? "artikel", ...fields }, secret, http), [], true);
  }
  if (!base) return "base is required when editing: pass the post's updatedAt from rigora_blog.";
  const blog = await readBlog(root, collections, secret, http);
  if (blog.state !== "ready") return formatBlog(blog);
  const found = blog.posts.find((p) => p.slug === post || p.id === post);
  if (!found) return `No post ${line(post, 80)}. Call rigora_blog for the list.`;
  if (!blog.drafts) return `${c.slug} has no drafts, so a save would go live; that needs a click on Rigora's Blog screen.`;
  const { post: saved, changed } = await saveDraft(root, collections, found.id, { base, ...fields }, secret, http);
  return formatDraftSaved(saved, changed);
}

const day = (iso?: string) => (iso ? iso.slice(0, 10) : "");
// Post text is untrusted: no control or direction characters, single lines cut short; the body keeps its newlines.
export const line = (v: unknown, max = 160) => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").slice(0, max);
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
    ...(p.fields.extra ? [`Fields: ${Object.entries(p.fields.extra).map(([k, v]) => `${k} ${line((Array.isArray(v) ? v.slice(0, 10).join(", ") : (v ?? "")) || "(empty)", 200)}`).join(" · ")}`] : []),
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
