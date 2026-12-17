import { PayloadError, type Http, type PayloadDoc, type PayloadSecret } from "@rigora/adapters";
import type { BlogMedia, Collection, Field, MediaFile, MediaPage, MediaUsage, MediaUse } from "@rigora/protocol";
import { createHash } from "node:crypto";
import { altEditable, line, mediaDoc, mediaFrom, saveAltOn, type MediaApi } from "./blog.ts";
import { connect, describe, targets } from "./content.ts";
import { humanize } from "./contentFields.ts";
import type { ContentWhere } from "./payloadPlaces.ts";

// Media library (plan 0062): the files of the project's upload collections, which record uses each one, their alt
// text, and deleting a file that nothing uses (decision 0090). Same place and login as the Content screen.

export const MEDIA_PAGE = 24;
export const SCAN_MAX = 2000; // records and globals read for one usage check
const SCAN_PAGE = 100;
export const isLarge = (m: { filesize?: number; width?: number }) => (m.filesize ?? 0) > 1024 * 1024 || (m.width ?? 0) > 3000;

type Payload = NonNullable<Awaited<ReturnType<typeof connect>>>;
// media id → record (collection and id) → that record
type Uses = Map<string, Map<string, MediaUse>>;
export type Scan = { used: Uses; complete: boolean; checked: number };

// The upload collections of the project: those an upload field (of a collection or global) points to.
async function library(root: string, collections: Collection[], where: ContentWhere, slug: string | undefined, secret?: PayloadSecret, http?: Http) {
  const p = await connect(root, collections, where, secret, http);
  if (!p) throw new Error("Geen Payload-collecties in de index");
  const slugs = [...new Set(collections.flatMap((c) => targets(c.fields)))].filter((s) => p.list.some((c) => c.slug === s));
  const at = slug || slugs[0];
  if (at !== undefined && !slugs.includes(at)) throw new Error(`Geen media-collectie ${at}`);
  const m: MediaApi | undefined = at === undefined ? undefined : { image: p.api.image, docs: p.api.of(at), alt: altEditable(collections, at) };
  return { p, slugs, slug: at, m };
}
async function one(root: string, collections: Collection[], where: ContentWhere, slug: string, secret?: PayloadSecret, http?: Http) {
  const l = await library(root, collections, where, slug, secret, http);
  if (!l.m || !l.slug) throw new Error(`Geen media-collectie ${slug}`);
  return { p: l.p, slug: l.slug, m: l.m };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const idOf = (v: unknown) => (isObject(v) ? v.id : v); // an id at depth 0, a document when populated
const SIMPLE = new Set(["text", "textarea", "number", "checkbox", "select", "date", "email", "code", "radio", "point"]);
// Keys Payload adds itself; their values are never links.
const SYSTEM = new Set(["id", "createdAt", "updatedAt", "_status", "blockType", "blockName", "globalType", "loginAttempts", "lockUntil", "sessions"]);

// Calls add with every id of `media` a record (at depth 0, every locale) refers to. Fields the index knows are read by
// their type; anything else (blocks, json, fields from a plugin or a helper function the index does not see) counts
// every id-like value in it, so a photo is rather marked as used once too often than deleted while a page shows it.
// A localized field comes as an object per locale ({ en: 5, nl: 6 }); every locale counts.
export function refs(fields: Field[] | undefined, doc: unknown, media: string, add: (id: unknown) => void): void {
  if (!fields || !isObject(doc)) return loose(doc, media, add);
  const known = new Map(fields.map((f) => [f.name, f]));
  for (const [k, v] of Object.entries(doc)) {
    const f = known.get(k);
    if (SYSTEM.has(k) || v == null || (f && SIMPLE.has(f.type))) continue;
    if (!f) loose(v, media, add);
    else if (f.type === "upload" || f.type === "relationship") {
      // A literal id only for a field that may point here (or whose relationTo the index could not read). An object
      // is { relationTo, value } (relationTo as an array, also of one) or a value per locale.
      const here = !f.relationTo?.length || f.relationTo.includes(media);
      for (const x of Array.isArray(v) ? v : [v]) (typeof x === "object" ? loose(x, media, add) : here && add(x));
    } else if (f.type === "group" && f.fields) refs(f.fields, v, media, add);
    else if (f.type === "array" && f.fields) for (const rows of Array.isArray(v) ? [v] : isObject(v) ? Object.values(v) : []) for (const row of Array.isArray(rows) ? rows : []) refs(f.fields, row, media, add);
    else loose(v, media, add); // rich text, blocks, json, links to more than one collection
  }
}
function loose(v: unknown, media: string, add: (id: unknown) => void): void {
  if (Array.isArray(v)) return v.forEach((x) => loose(x, media, add));
  if (!isObject(v)) return add(v);
  if (typeof v.relationTo === "string" && "value" in v) return void (v.relationTo === media && (isObject(v.value) ? add(v.value.id) : add(v.value))); // { relationTo, value }
  if (isObject(v.root)) lexical(v.root, media, add); // rich text; its other keys are read below
  for (const [k, x] of Object.entries(v)) if (!SYSTEM.has(k) && k !== "root") loose(x, media, add);
}
// Lexical: upload nodes ({ type: "upload", relationTo, value }), the fields of uploads, blocks and links, and any other
// object in a node (a plugin node's images). Not a node's plain numbers: version, indent and a list item's value.
function lexical(node: unknown, media: string, add: (id: unknown) => void): void {
  if (!isObject(node)) return;
  if ((node.type === "upload" || node.type === "relationship") && node.relationTo === media) add(idOf(node.value));
  for (const [k, x] of Object.entries(node)) {
    if (k === "children" && Array.isArray(x)) for (const c of x) lexical(c, media, add);
    else if (k !== "value" && x && typeof x === "object") loose(x, media, add);
  }
}
// Payload's own keys of a file document: sizes and names, not links. The rest of the document is read as any record.
const UPLOAD_KEYS = ["filename", "mimeType", "filesize", "width", "height", "focalX", "focalY", "sizes", "url", "thumbnailURL", "prefix", "alt"];
const withoutFile = (d: PayloadDoc) => Object.fromEntries(Object.entries(d).filter(([k]) => !UPLOAD_KEYS.includes(k)));

// The one place a global is read (Payload's API for globals may change shape).
const globalDoc = (p: Payload, slug: string, draft: boolean) => p.api.global(slug).get(draft, "all");

// Reads every record and global of the project (published version, then draft; every locale; also in the trash) up
// to `max` records, and notes which use which file of `media`. Also collections and globals that /api/access lists but
// the index did not find (a plugin's, or a config the index cannot read): every value in them counts.
// complete is false when not all could be read: then "not used" is not certain.
// shortcut: older versions in a record's history, hidden fields and records the login may not read are not seen;
// restoring an old version may bring back a link to a deleted photo.
// Not `select`: it would leave out the fields the index does not know, which are read loosely here.
export async function scanUsage(root: string, p: Payload, collections: Collection[], media: string, max = SCAN_MAX): Promise<Scan> {
  const used: Uses = new Map();
  const seen = new Set<string>(); // records read, counted once over both versions
  let complete = true;
  const unread = (e: unknown) => (e instanceof PayloadError && e.kind !== "offline" ? ((complete = false), undefined) : Promise.reject(e));
  const uploads = new Set(collections.flatMap((c) => targets(c.fields)));
  const access = await p.api.access().catch(unread);
  const extra = (kind: "collections" | "globals"): Collection[] =>
    Object.keys(isObject(access?.[kind]) ? access[kind] : {})
      .filter((slug) => !slug.startsWith("payload-") && !collections.some((c) => c.slug === slug))
      .map((slug) => ({ slug, file: "", fields: [], ...(kind === "globals" ? { global: true } : {}) }));
  for (const c of [...collections, ...extra("collections"), ...extra("globals")]) {
    const unknown = !c.file; // not in the index: no fields known
    const title = c.global ? "id" : unknown ? "title" : (await describe(root, c)).title;
    const note = (d: PayloadDoc) => {
      const key = `${c.slug}\0${String(d.id ?? "")}`;
      seen.add(key);
      const file = uploads.has(c.slug) || (unknown && "mimeType" in d); // a file document
      refs(unknown ? undefined : c.fields, file ? withoutFile(d) : d, media, (v) => {
        if (!((typeof v === "number" && Number.isSafeInteger(v)) || (typeof v === "string" && /^[\w-]{1,64}$/.test(v)))) return;
        const uses = used.get(String(v)) ?? new Map<string, MediaUse>();
        used.set(String(v), uses);
        const t = isObject(d[title]) ? Object.values(d[title] as object)[0] : d[title]; // a localized title: its first locale
        uses.set(key, c.global ? { collection: c.slug, title: humanize(c.slug) } : { collection: c.slug, id: d.id, title: line(title !== "id" && t && typeof t !== "object" ? t : `#${d.id}`, 80) });
      });
    };
    // The published version, then the draft: both can show a photo, also when drafts were switched on later.
    for (const draft of [false, true]) {
      if (c.global) {
        const d = await globalDoc(p, c.slug, draft).catch(unread);
        if (d) note(d);
        continue;
      }
      for (let page = 1; ; page++) {
        const r = await p.api.of(c.slug).page({ page, limit: SCAN_PAGE, select: [], draft, sort: "id", locale: "all", trash: true }).catch(unread);
        if (r && !Array.isArray(r.docs)) complete = false; // an answer that is not a list of records
        for (const d of Array.isArray(r?.docs) ? r.docs : []) note(d);
        if (!r?.hasNextPage) break;
        if (seen.size >= max) return { used, complete: false, checked: seen.size };
      }
    }
  }
  return { used, complete, checked: seen.size };
}

// A usage check per place, login and media collection is kept a minute, so paging and searching do not read every
// record again. Per http function, so tests never share one. A delete always checks again.
const caches = new WeakMap<Http, Map<string, { at: number; scan: Promise<Scan> }>>();
function usage(root: string, p: Payload, collections: Collection[], media: string, fresh: boolean, secret?: PayloadSecret, http: Http = fetch): Promise<Scan> {
  if (!caches.has(http)) caches.set(http, new Map());
  const all = caches.get(http)!;
  const key = createHash("sha256").update(JSON.stringify([p.url, media, secret ?? null])).digest("hex");
  const hit = all.get(key);
  if (hit && !fresh && Date.now() - hit.at < 60_000) return hit.scan;
  const scan = scanUsage(root, p, collections, media).catch((e) => (all.delete(key), Promise.reject(e)));
  all.set(key, { at: Date.now(), scan });
  return scan;
}

// One page of files, newest first, or those whose file name contains the words; each with its thumbnail. The usage
// comes from readUsage, so the grid shows before every record is read.
export async function readLibrary(root: string, collections: Collection[], where: ContentWhere, q: { collection?: string; page?: number; search?: string }, secret?: PayloadSecret, http?: Http): Promise<MediaPage> {
  const { slugs, slug, m } = await library(root, collections, where, q.collection, secret, http);
  if (!m || !slug) return { collections: [], collection: "", alt: false, docs: [], total: 0, page: 1, pages: 1 };
  const text = q.search?.trim().slice(0, 100);
  const r = await m.docs.page({ page: Math.max(1, Math.floor(Number(q.page) || 1)), limit: MEDIA_PAGE, select: [], search: text ? { field: "filename", text } : undefined, sort: "-createdAt" });
  const docs = await Promise.all(
    (r.docs ?? []).map(async (d): Promise<MediaFile> => {
      const b = await mediaFrom(m, d);
      return { ...b, large: isLarge(b) };
    }),
  );
  return { collections: slugs, collection: slug, alt: m.alt, docs, total: Number(r.totalDocs ?? 0), page: Number(r.page ?? 1), pages: Number(r.totalPages ?? 1) };
}

// Where these files are used, from the check of the last minute; fresh: check again (Vernieuwen).
export async function readUsage(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; ids: unknown; fresh?: boolean }, secret?: PayloadSecret, http?: Http): Promise<MediaUsage> {
  const { p, slug } = await one(root, collections, where, q.collection, secret, http);
  const scan = await usage(root, p, collections, slug, !!q.fresh, secret, http);
  const ids = (Array.isArray(q.ids) ? q.ids : []).slice(0, 100).map(String);
  return { uses: Object.fromEntries(ids.map((id) => [id, [...(scan.used.get(id)?.values() ?? [])].slice(0, 50)])), complete: scan.complete, checked: scan.checked };
}

// The detail: a larger preview of one file.
export async function readMediaFile(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; id: string }, secret?: PayloadSecret, http?: Http): Promise<BlogMedia> {
  return mediaDoc((await one(root, collections, where, q.collection, secret, http)).m, q.id, true);
}

// Alt-tekst opslaan: on the file itself, with its own updatedAt check (as the Blog's featured image).
export async function saveMediaAlt(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; id: string; alt: unknown; base: unknown }, secret?: PayloadSecret, http?: Http): Promise<BlogMedia> {
  return saveAltOn((await one(root, collections, where, q.collection, secret, http)).m, q.id, { alt: q.alt, base: q.base }, true, "de foto");
}

// Verwijderen, only after the user confirmed it (decision 0090): the usage is checked again right before, without the
// cache, and the delete is refused when anything uses the file or when not every record could be read.
export async function deleteMedia(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; id: string }, secret?: PayloadSecret, http?: Http): Promise<void> {
  const { p, slug, m } = await one(root, collections, where, q.collection, secret, http);
  if (!/^[\w-]{1,64}$/.test(q.id)) throw new Error("Geen geldige foto");
  const scan = await scanUsage(root, p, collections, slug);
  const uses = [...(scan.used.get(q.id)?.values() ?? [])];
  if (uses.length) throw new Error(`Deze foto wordt gebruikt in ${uses.slice(0, 3).map((u) => u.title).join(", ")}${uses.length > 3 ? ` en ${uses.length - 3} meer` : ""}; Rigora verwijdert hem niet.`);
  if (!scan.complete) throw new Error("Rigora kon niet elk record nakijken, dus het is niet zeker dat deze foto nergens gebruikt wordt. Verwijder hem in Payload.");
  await m.docs.remove(q.id);
  caches.get(http ?? fetch)?.clear();
}

// MCP: every file of one upload collection (up to SCAN_MAX), with counts and a page of short lines.
export interface MediaSummary {
  collections: string[];
  collection: string;
  url: string;
  files: { id: string | number; filename?: string; width?: number; height?: number; filesize?: number; alt?: string; uses: number; large: boolean }[];
  total: number;
  alt: boolean;
  complete: boolean;
  checked: number;
}

export async function readMediaSummary(root: string, collections: Collection[], where: ContentWhere, q: { collection?: string }, secret?: PayloadSecret, http?: Http): Promise<MediaSummary | undefined> {
  const { p, slugs, slug, m } = await library(root, collections, where, q.collection, secret, http);
  if (!m || !slug) return undefined;
  const scan = await usage(root, p, collections, slug, false, secret, http);
  const files: MediaSummary["files"] = [];
  let total = 0;
  for (let page = 1; files.length < SCAN_MAX; page++) {
    const r = await m.docs.page({ page, limit: SCAN_PAGE, select: ["filename", "width", "height", "filesize", ...(m.alt ? ["alt"] : [])], sort: "-createdAt" });
    total = Number(r.totalDocs ?? 0);
    for (const d of r.docs ?? []) {
      const f = { id: d.id, filename: typeof d.filename === "string" ? d.filename : undefined, width: num(d.width), height: num(d.height), filesize: num(d.filesize) };
      files.push({ ...f, ...(m.alt ? { alt: typeof d.alt === "string" ? d.alt : "" } : {}), uses: scan.used.get(String(d.id))?.size ?? 0, large: isLarge(f) });
    }
    if (!r.docs?.length || page >= Number(r.totalPages ?? 1)) break;
  }
  return { collections: slugs, collection: slug, url: p.url, files, total, alt: m.alt, complete: scan.complete, checked: scan.checked };
}
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

const sizeText = (bytes?: number) => (bytes === undefined ? "" : bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const PER_PAGE = 50;

// File names and alt texts are untrusted: every value goes through `line`.
export function formatMedia(s: MediaSummary | undefined, page = 1, signedIn = true): string {
  if (!s) return "No upload collections: no upload field in the project points to a Payload collection.";
  const unused = s.files.filter((f) => !f.uses).length;
  const from = (Math.max(1, page) - 1) * PER_PAGE;
  const shown = s.files.slice(from, from + PER_PAGE);
  return [
    `${s.collection}: ${s.total} files in Payload on ${s.url}${signedIn ? "" : " (without a login: only what Payload shows anyone)"}${s.files.length < s.total ? `, the newest ${s.files.length} read` : ""}. ` +
      `${unused} not used${s.complete ? "" : " (not every record was checked, so not certain)"}, ${s.alt ? `${s.files.filter((f) => !f.alt?.trim()).length} without alt text, ` : ""}${s.files.filter((f) => f.large).length} large (over 1 MB or 3000 px wide). Usage from ${s.checked} records and globals.`,
    ...(s.collections.length > 1 ? [`Other upload collections: ${s.collections.filter((c) => c !== s.collection).join(", ")}.`] : []),
    ...shown.map((f) =>
      [String(f.id), line(f.filename ?? "", 80), f.width && f.height ? `${f.width}×${f.height}` : "", sizeText(f.filesize), f.uses ? `used ${f.uses}×` : "not used", ...(s.alt && !f.alt?.trim() ? ["no alt"] : []), ...(f.large ? ["large"] : [])]
        .filter(Boolean)
        .join(" · "),
    ),
    ...(from + PER_PAGE < s.files.length ? [`Next: page ${page + 1}.`] : []),
  ].join("\n");
}
