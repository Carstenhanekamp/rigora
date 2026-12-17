import { fromMarkdown, payloadApi, PayloadError, toMarkdown, type Http, type PayloadDoc, type PayloadSecret } from "@rigora/adapters";
import type { BlogChoice, BlogMedia, Collection, Content, ContentCollection, ContentDoc, ContentPage, ContentVersion, Field } from "@rigora/protocol";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { altEditable, headingsOf, line, mediaChoices, mediaDoc, schedules } from "./blog.ts";
import { blockOf, columnsOf, editable, fieldLabel, humanize, pathLabel, titleField, UPLOAD_MAX } from "./contentFields.ts";
import { payloadCollections, placeOf, type ContentWhere } from "./payloadPlaces.ts";

// Content (plan 0034): the records of every Payload collection in the index, read and saved through Payload's REST
// API on the dev server, or on production and staging at their address from Hosting (decision 0036).

export const PAGE_SIZE = 50;

export async function connect(root: string, collections: Collection[], where: ContentWhere, secret?: PayloadSecret, http?: Http) {
  const list = payloadCollections(collections);
  if (!list.length) return undefined;
  const { url, hosted } = await placeOf(root, where);
  // Before a login is sent, the server must list every collection of this project.
  const api = payloadApi(url, list[0].slug, secret, http, [], { collections: list.map((c) => c.slug), hosted });
  return { url, list, api };
}

// shortcut: admin.useAsTitle and labels as string literals before `fields:` in the collection file; a label per
// locale or from a shared constant is not seen (the slug shows then).
export async function describe(root: string, c: Collection): Promise<Omit<ContentCollection, "count">> {
  const text = await readFile(join(root, ...c.file.split("/")), "utf8").catch(() => "");
  const slug = c.slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const from = text.slice(Math.max(0, text.search(new RegExp(`slug\\s*:\\s*["'\`]${slug}["'\`]`))));
  const end = from.search(/\bfields\s*:/);
  const head = end < 0 ? from : from.slice(0, end);
  const str = (key: string) => new RegExp(`\\b${key}\\s*:\\s*["'\`]([^"'\`\\n]+)["'\`]`).exec(head)?.[1];
  const label = str("plural") ?? (c.global ? str("label") : undefined) ?? humanize(c.slug);
  const fields = c.fields.filter((f) => !f.hidden); // Payload's API does not return them
  const title = titleField(fields, str("useAsTitle"));
  return { slug: c.slug, file: c.file, label, singular: str("singular") ?? label, title, columns: columnsOf(fields, title), fields, ...(c.global ? { global: true } : {}), ...(c.drafts ? { drafts: true } : {}), ...(c.auth ? { auth: true } : {}) };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isLexical = (v: unknown) => isObject(v) && isObject(v.root);

// Rich text goes to the screen as Markdown (the Blog's converter), also inside groups and rows (plan 0057). A value
// that is not Lexical (Slate, from Payload 2) stays as it is, and the screen shows it read only.
function screenValue(f: Field, v: unknown): unknown {
  if (f.type === "richText") return isLexical(v) ? toMarkdown(v).markdown : v;
  const inner = (o: unknown) => (isObject(o) ? { ...o, ...Object.fromEntries(f.fields!.filter((s) => s.name in o).map((s) => [s.name, screenValue(s, o[s.name])])) } : o);
  if (f.type === "group" && f.fields) return inner(v);
  if (f.type === "array" && f.fields && Array.isArray(v)) return v.map(inner);
  if (f.type === "blocks" && Array.isArray(v)) return v.map((row) => screenValue({ ...f, type: "group", fields: blockOf(f, row)?.fields ?? [] }, row));
  return v;
}

// Only the fields the index knows, so nothing else Payload returns (auth fields, plugin data) leaves the sidecar.
const pick = (doc: PayloadDoc, fields: Field[]): ContentDoc => {
  const out: ContentDoc = { id: doc.id };
  for (const k of ["updatedAt", "_status"]) if (k in doc) out[k] = doc[k];
  for (const f of fields) if (f.name in doc) out[f.name] = screenValue(f, doc[f.name]);
  return out;
};

// anonymous: also count without a login (MCP shows what Payload shows anyone); the screen asks for a login instead.
export async function readContent(root: string, collections: Collection[], where: ContentWhere, secret?: PayloadSecret, http?: Http, anonymous = false): Promise<Content> {
  const p = await connect(root, collections, where, secret, http);
  if (!p) return { state: "none" };
  try {
    await p.api.open(); // with a login: checks the server, then signs in
    if (!secret && !anonymous) return { state: "login", url: p.url };
    // A collection without read access gets no count; it is still listed.
    const counts = await Promise.all(p.list.map((c) => p.api.of(c.slug).count().catch((e) => (e instanceof PayloadError && e.kind !== "offline" ? undefined : Promise.reject(e)))));
    if (!secret && counts.every((n) => n === undefined)) return { state: "login", url: p.url };
    const described = await Promise.all(p.list.map((c) => describe(root, c)));
    const globals = await Promise.all(collections.filter((c) => c.global).map((c) => describe(root, c))); // one document each: no count
    return { state: "ready", url: p.url, signedIn: !!secret, collections: [...described.map((c, i) => ({ ...c, count: counts[i] })), ...globals] };
  } catch (error) {
    if (!(error instanceof PayloadError) || error.kind === "api") throw error;
    if (error.kind === "offline") return { state: "offline", url: p.url };
    return { state: "login", url: p.url, message: secret ? error.message : undefined };
  }
}

// A collection's records, or a global as a collection of one document (plan 0059), behind the same calls.
async function collectionOf(root: string, collections: Collection[], where: ContentWhere, slug: string, secret?: PayloadSecret, http?: Http) {
  const p = await connect(root, collections, where, secret, http);
  const c = p?.list.find((x) => x.slug === slug) ?? collections.find((x) => x.global && x.slug === slug);
  if (!p || !c) throw new Error(`Geen collectie ${slug}`);
  if (!c.global) return { p, c: await describe(root, c), api: p.api.of(slug) };
  const g = p.api.global(slug);
  const get = async (): Promise<PayloadDoc> => ({ ...(await g.get()), id: slug }); // the screen names a global by its slug
  const api = {
    get,
    update: async (_id: string, data: Record<string, unknown>, draft: boolean, unpublish?: boolean): Promise<PayloadDoc> => ({ ...(await g.update(data, draft, unpublish)), id: slug }),
    create: async (): Promise<PayloadDoc> => Promise.reject(new Error(`${slug} is een global: die bestaat al`)),
    drafts: async () => "_status" in (await get()),
    page: async () => Promise.reject(new Error(`${slug} is een global: die heeft geen lijst`)),
    versions: (_id: string | undefined, limit: number) => g.versions(undefined, limit),
    // Payload's restore of a global also overwrites the live document, even as a draft: with drafts, Rigora saves the
    // old version as a new draft instead, so the site changes only on Publiceren.
    restore: async (version: string, draft: boolean): Promise<PayloadDoc> => {
      if (!draft) return { ...(await g.restore(version, false)), id: slug };
      const old = (await g.versions(undefined, 20)).find((v) => String(v.id) === version)?.version;
      if (!old) throw new Error("Die versie hoort niet bij dit record");
      const { id: _id, createdAt: _c, updatedAt: _u, _status: _s, globalType: _g, ...data } = old;
      return { ...(await g.update(data, true)), id: slug };
    },
    duplicate: async (): Promise<PayloadDoc> => Promise.reject(new Error(`${slug} is een global: die heeft maar één document`)),
    remove: async (): Promise<void> => Promise.reject(new Error(`${slug} is een global: die kan niet weg`)),
  };
  return { p, c: await describe(root, c), api };
}

// One page of 50, newest first, with only the shown fields. search: the title field contains the words.
// sort (plan 0060): a shown column or updatedAt, "-" first for descending. equals: a select column with one of its
// options, a checkbox column ("false" also finds records where it was never set), or _status; nothing else is sent.
export async function readRecords(
  root: string,
  collections: Collection[],
  where: ContentWhere,
  q: { collection: string; page?: number; search?: string; limit?: number; sort?: string; equals?: Record<string, string> },
  secret?: PayloadSecret,
  http?: Http,
): Promise<ContentPage> {
  const { c, api } = await collectionOf(root, collections, where, q.collection, secret, http);
  const shown: Field[] = [{ name: c.title, type: "text" }, ...c.columns];
  const text = q.search?.trim().slice(0, 100);
  const by = q.sort?.replace(/^-/, "");
  const sort = by && (by === "updatedAt" || shown.some((f) => f.name === by)) ? q.sort : undefined;
  const equals = Object.fromEntries(
    Object.entries(q.equals ?? {})
      .filter(([k, v]) =>
        k === "_status" ? v === "draft" || v === "published" : c.columns.some((f) => f.name === k && (f.type === "checkbox" ? v === "true" || v === "false" : f.type === "select" && !!f.options?.includes(v))),
      )
      .map(([k, v]) => (v === "false" ? [`${k}!`, "true"] : [k, v])),
  );
  const r = await api.page({
    page: Math.max(1, Math.floor(Number(q.page) || 1)),
    limit: Math.min(PAGE_SIZE, q.limit ?? PAGE_SIZE),
    select: [...shown.map((f) => f.name).filter((n) => n !== "id"), "updatedAt", "_status"], // _status: only a collection with drafts has it
    search: text && c.title !== "id" ? { field: c.title, text } : undefined,
    sort,
    equals,
  });
  const docs = r.docs ?? [];
  return { docs: docs.map((d) => pick(d, shown)), total: Number(r.totalDocs ?? 0), page: Number(r.page ?? 1), pages: Number(r.totalPages ?? 1), ...(docs.some((d) => "_status" in d) ? { drafts: true } : {}) };
}

// Database (plan 0041): the newest five rows for the table's detail, with the Content screen's fields and login.
// Never of an auth collection: its rows are accounts (the count still shows).
export async function readSample(root: string, collections: Collection[], where: ContentWhere, slug: string, secret?: PayloadSecret, http?: Http): Promise<ContentPage> {
  const c = collections.find((x) => x.slug === slug);
  if (c?.auth || slug === "users") throw new Error("Geen voorbeeldrijen van een login-collectie");
  return readRecords(root, collections, where, { collection: slug, limit: 5 }, secret, http);
}

export async function readRecord(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; id: string }, secret?: PayloadSecret, http?: Http): Promise<ContentDoc> {
  const { c, api } = await collectionOf(root, collections, where, q.collection, secret, http);
  return pick(await api.get(q.id), c.fields);
}

const ref = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v)) || (typeof v === "string" && /^[\w-]{1,64}$/.test(v));

// Editable fields of a group or row from the screen, over the value Payload has: what the form does not edit
// (read-only fields, fields the index does not know, a row's id) stays as it was.
function merge(fields: Field[], v: Record<string, unknown>, before: Record<string, unknown>, headings?: string[]) {
  const out = { ...before };
  for (const f of fields) if (f.name in v && editable(f)) out[f.name] = cleanValue(f, v[f.name], before[f.name], headings);
  return out;
}

// A value from the screen, checked against the field's type before it goes to Payload. original: the field's value
// in Payload now (depth 0), for rich text, groups and rows. headings: the levels the editor allows, when known.
export function cleanValue(f: Field, v: unknown, original?: unknown, headings?: string[]): unknown {
  if (v === null || v === undefined || (v === "" && f.type !== "text" && f.type !== "textarea")) return null;
  const bad = () => new Error(`${fieldLabel(f)}: geen geldige waarde`);
  switch (f.type) {
    case "richText": {
      if (original != null && !isLexical(original)) {
        if (JSON.stringify(v) === JSON.stringify(original)) return original; // Slate in a group or row, sent back as it was
        throw new Error(`${fieldLabel(f)} is geen Lexical-tekst; bewerk hem in Payload`);
      }
      if (typeof v !== "string" || v.length > 500_000) throw bad();
      if (original != null && toMarkdown(original).markdown === v) return original; // unchanged: exactly as it was
      return v.trim() ? fromMarkdown(v, original, headings) : null;
    }
    case "upload":
    case "relationship": {
      const list = Array.isArray(v) ? v.filter((x) => x !== null) : undefined; // an empty tile is no photo
      if (f.list ? !list || list.length > 200 || !list.every(ref) : !ref(v)) throw bad();
      return f.list ? list : v;
    }
    case "group":
      if (!isObject(v)) throw bad();
      return merge(f.fields ?? [], v, isObject(original) ? original : {}, headings);
    case "array": {
      if (!Array.isArray(v) || v.length > 500) throw bad();
      const rows = (Array.isArray(original) ? original : []).filter(isObject);
      // A row keeps what it had in Payload by its id; a new row gets its id from Payload.
      return v.map((row) => {
        if (!isObject(row)) throw bad();
        return merge(f.fields ?? [], row, rows.find((r) => row.id != null && r.id === row.id) ?? {}, headings);
      });
    }
    case "blocks": {
      if (!Array.isArray(v) || v.length > 500) throw bad();
      const rows = (Array.isArray(original) ? original : []).filter(isObject);
      // A row of a known block type is edited like an array row; a row of another type goes back as Payload has it.
      return v.map((row) => {
        if (!isObject(row) || typeof row.blockType !== "string") throw bad();
        const before = rows.find((r) => row.id != null && r.id === row.id);
        const type = blockOf(f, row);
        if (!type) {
          if (!before || before.blockType !== row.blockType) throw new Error(`${fieldLabel(f)}: bloktype ${row.blockType} bewerk je in Payload`);
          return before;
        }
        return { ...merge(type.fields ?? [], row, before?.blockType === type.slug ? before : {}, headings), blockType: type.slug };
      });
    }
    case "number": {
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
      if (!Number.isFinite(n)) throw bad();
      return n;
    }
    case "checkbox":
      if (typeof v !== "boolean") throw bad();
      return v;
    case "select":
      if (typeof v !== "string" || (f.options?.length && !f.options.includes(v))) throw bad();
      return v;
    case "date":
      if (typeof v !== "string" || Number.isNaN(Date.parse(v))) throw bad();
      return new Date(v).toISOString();
    default: // text, textarea, email
      if (typeof v !== "string") throw bad();
      return v;
  }
}

// The newest 20 versions of a record or global (plan 0060). Payload keeps them only with versions on.
export async function readVersions(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; id: string }, secret?: PayloadSecret, http?: Http): Promise<ContentVersion[]> {
  const { api } = await collectionOf(root, collections, where, q.collection, secret, http);
  return (await api.versions(q.id, 20)).map((v) => ({
    id: String(v.id),
    updatedAt: String(v.updatedAt ?? ""),
    ...(v.version?._status === "draft" || v.version?._status === "published" ? { status: v.version._status } : {}),
    ...(v.latest ? { latest: true } : {}),
    ...(v.autosave ? { autosave: true } : {}),
  }));
}

// The record as it was in Payload when the screen showed it, else nothing is changed (a click on Terugzetten or
// Verwijderen acts on what the user saw).
async function unchanged(api: { get: (id: string) => Promise<PayloadDoc> }, id: string, base?: string) {
  const doc = await api.get(id);
  if (!doc.updatedAt || doc.updatedAt !== base) throw new Error("Dit record is intussen gewijzigd. Open het opnieuw en probeer het dan nog eens.");
  return doc;
}

// Terugzetten (plan 0060): with drafts the old version comes back as a draft, so it goes live only on Publiceren.
export async function restoreRecordVersion(
  root: string,
  collections: Collection[],
  where: ContentWhere,
  q: { collection: string; id: string; version: string; base?: string },
  secret?: PayloadSecret,
  http?: Http,
): Promise<ContentDoc> {
  const { c, api } = await collectionOf(root, collections, where, q.collection, secret, http);
  const doc = await unchanged(api, q.id, q.base);
  if (!(await api.versions(q.id, 20)).some((v) => String(v.id) === q.version)) throw new Error("Die versie hoort niet bij dit record");
  await api.restore(q.version, "_status" in doc);
  return pick(await api.get(q.id), c.fields);
}

// Dupliceren (plan 0060): Payload's own duplicate, as a draft when the collection has drafts.
export async function duplicateRecord(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; id: string }, secret?: PayloadSecret, http?: Http): Promise<ContentDoc> {
  const { c, api } = await collectionOf(root, collections, where, q.collection, secret, http);
  const doc = await api.get(q.id);
  return pick(await api.duplicate(q.id, "_status" in doc).catch(refused(c.fields)), c.fields);
}

// Verwijderen (plan 0060, decision 0084): only on a confirmed click in the screen, never through MCP, never an account.
export async function deleteRecord(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; id: string; base?: string }, secret?: PayloadSecret, http?: Http): Promise<void> {
  const own = collections.find((x) => x.slug === q.collection);
  if (own?.auth || q.collection === "users") throw new Error("Accounts verwijder je in Payload zelf");
  const { api } = await collectionOf(root, collections, where, q.collection, secret, http);
  await unchanged(api, q.id, q.base);
  await api.remove(q.id);
}

// Payload's English messages for a refused field, in the screen's words.
const DUTCH: [RegExp, string | ((m: RegExpExecArray) => string)][] = [
  [/^this field is required\.?$/i, "verplicht"],
  [/^value must be unique\.?$/i, "bestaat al; kies een andere"],
  [/invalid selection/i, "ongeldige keuze"],
  [/valid email/i, "geen geldig e-mailadres"],
  [/at least (\d+) row/i, (m) => `minstens ${m[1]} rijen`],
  [/no more than (\d+) row/i, (m) => `hoogstens ${m[1]} rijen`],
  [/less than the min.*? of (-?[\d.]+)/i, (m) => `minstens ${m[1]}`],
  [/greater than the max.*? of (-?[\d.]+)/i, (m) => `hoogstens ${m[1]}`],
];
const dutch = (message: string) => {
  for (const [re, to] of DUTCH) {
    const m = re.exec(message.trim());
    if (m) return typeof to === "string" ? to : to(m);
  }
  return message;
};
const refused = (fields: Field[]) => (error: unknown): never => {
  if (error instanceof PayloadError && error.fields) throw new Error(`Payload weigerde: ${error.fields.map((e) => `${pathLabel(fields, e.path)}: ${dutch(e.message)}`).join(" · ")}`);
  throw error;
};

// Saves on the user's click: only editable fields, only what changed. base: the record's updatedAt when the edit
// started; when it changed since (someone saved in Payload's admin), nothing is written. A record that is a draft
// stays a draft; a published one is saved live, as Payload's admin does. Without id: a new record (a draft when the
// collection has drafts). publish (plan 0059, a click on Publiceren or Offline halen): the record becomes the
// published version, or a draft that is no longer live. Rigora never deletes records.
export async function saveRecord(
  root: string,
  collections: Collection[],
  where: ContentWhere,
  change: { collection: string; id?: string; values: Record<string, unknown>; base?: string; publish?: "publish" | "unpublish"; asDraft?: boolean },
  secret?: PayloadSecret,
  http?: Http,
): Promise<ContentDoc> {
  const { c, api } = await collectionOf(root, collections, where, change.collection, secret, http);
  const fields = new Map(c.fields.filter(editable).map((f) => [f.name, f]));
  const values = Object.entries(change.values ?? {});
  for (const [k] of values) if (!fields.has(k)) throw new Error(`${fieldLabel(c.fields.find((f) => f.name === k) ?? { name: k })} kan hier niet worden bewerkt; open het record in Payload`);
  const doc = change.id ? await api.get(change.id) : undefined;
  // A global that was never saved answers with its defaults and no updatedAt; Payload creates it on the first save.
  if (doc && !doc.updatedAt && !(c.global && change.base === undefined)) throw new Error("Dit record heeft geen wijzigingstijd (timestamps staat uit), dus Rigora kan niet zien of iemand anders het wijzigde. Bewerk het in Payload.");
  if (doc && doc.updatedAt !== change.base) throw new Error("Dit record is intussen gewijzigd. Kopieer je wijziging, kies Herstellen en voeg hem opnieuw toe.");
  const headings = await headingsOf(root, c);
  const data: Record<string, unknown> = {};
  for (const [k, v] of values) data[k] = cleanValue(fields.get(k)!, v, doc?.[k], headings);
  const fail = refused(c.fields);
  if (!change.id || !doc) {
    const drafts = await api.drafts();
    if (change.publish && !drafts) throw new Error(`${c.singular} heeft geen concepten: opslaan zet hem al meteen live.`);
    return pick(await (change.publish === "publish" ? api.create({ ...data, _status: "published" }, false) : api.create(data, drafts)).catch(fail), c.fields);
  }
  for (const k of Object.keys(data)) if (JSON.stringify(data[k]) === JSON.stringify(doc[k] ?? null)) delete data[k];
  if (change.publish) {
    if (!("_status" in doc)) throw new Error(`${c.singular} heeft geen concepten: opslaan zet hem al meteen live.`);
    // Offline halen as Payload's admin does it: only the status, so an unsaved change is not sent with it.
    if (change.publish === "unpublish") return pick(await api.update(change.id, { _status: "draft" }, false, true).catch(fail), c.fields);
    return pick(await api.update(change.id, { ...data, _status: "published" }, false).catch(fail), c.fields);
  }
  if (!Object.keys(data).length) return pick(doc, c.fields);
  // rigora_content_draft (plan 0061): always a new draft version; the live version stays as it is.
  if (change.asDraft) {
    if (!("_status" in doc)) throw new Error(`${c.singular} heeft geen concepten: opslaan zet hem al meteen live.`);
    const saved = await api.update(change.id, { ...data, _status: "draft" }, true).catch(fail);
    if (saved?._status !== "draft") throw new Error(`Payload bewaarde ${c.singular} ${change.id} niet als concept: controleer hem meteen in Payload.`);
    return pick(saved, c.fields);
  }
  const draft = doc._status === "draft";
  return pick(await api.update(change.id, draft ? { ...data, _status: "draft" } : data, draft).catch(fail), c.fields);
}

// The collections the project's upload (or relationship) fields point to, also inside groups and rows.
export const targets = (fields: Field[], type = "upload"): string[] =>
  fields.flatMap((f) => (f.type === type && f.relationTo?.length === 1 ? f.relationTo : targets([...(f.fields ?? []), ...(f.blocks ?? []).flatMap((b) => b.fields ?? [])], type)));

// Photos for an upload field (plan 0057): only of a collection an upload field of the project points to, through the
// same address and login as the records.
async function mediaOf(root: string, collections: Collection[], where: ContentWhere, slug: string, secret?: PayloadSecret, http?: Http) {
  const p = await connect(root, collections, where, secret, http);
  if (!p || !p.list.some((c) => c.slug === slug) || !p.list.some((c) => targets(c.fields).includes(slug))) throw new Error(`Geen media-collectie ${slug}`);
  return { image: p.api.image, docs: p.api.of(slug), alt: altEditable(collections, slug) };
}

export async function readMediaOf(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; id: string }, secret?: PayloadSecret, http?: Http): Promise<BlogMedia> {
  return mediaDoc(await mediaOf(root, collections, where, q.collection, secret, http), q.id);
}

export async function listMediaOf(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; search?: string }, secret?: PayloadSecret, http?: Http): Promise<BlogChoice[]> {
  return mediaChoices(await mediaOf(root, collections, where, q.collection, secret, http), q.search);
}

// A new photo from the user's computer, on a click: a plain image type up to UPLOAD_MAX, with its alt text when the
// media collection has an alt field. Payload checks the file again.
export async function uploadMedia(
  root: string,
  collections: Collection[],
  where: ContentWhere,
  input: { collection: string; name: unknown; type: unknown; data: unknown; alt?: unknown },
  secret?: PayloadSecret,
  http?: Http,
): Promise<BlogMedia> {
  const m = await mediaOf(root, collections, where, input.collection, secret, http);
  if (typeof input.type !== "string" || !/^image\/(png|jpeg|gif|webp|avif)$/.test(input.type)) throw new Error("Alleen een foto: png, jpeg, gif, webp of avif");
  if (typeof input.data !== "string" || input.data.length > Math.ceil(UPLOAD_MAX / 3) * 4) throw new Error("Deze foto is groter dan 10 MB");
  const bytes = Buffer.from(input.data, "base64");
  if (!bytes.length || bytes.length > UPLOAD_MAX) throw new Error("Deze foto is leeg of groter dan 10 MB");
  const alt = typeof input.alt === "string" ? input.alt.trim().slice(0, 1000) : "";
  if (m.alt && !alt) throw new Error("Geef de foto een alt-tekst: wat staat erop?");
  const name = String(input.name ?? "").split(/[\\/]/).pop()!.replace(/[^\w.\- ]+/g, "_").slice(-100) || "foto";
  const doc = await m.docs.upload(new Blob([bytes], { type: input.type }), name, m.alt ? { alt } : {});
  return mediaDoc(m, String(doc.id));
}

// Choices for a relationship field (plan 0058): records of a collection a relationship of the project points to, by
// their title field: 20 whose title contains the words, or the ones with these ids (to name the chosen ones).
export async function readChoicesOf(
  root: string,
  collections: Collection[],
  where: ContentWhere,
  q: { collection: string; search?: string; ids?: unknown },
  secret?: PayloadSecret,
  http?: Http,
): Promise<BlogChoice[]> {
  const p = await connect(root, collections, where, secret, http);
  const c = p?.list.find((x) => x.slug === q.collection);
  if (!p || !c || !p.list.some((x) => targets(x.fields, "relationship").includes(q.collection))) throw new Error(`Geen gekoppelde collectie ${q.collection}`);
  const ids = Array.isArray(q.ids) ? q.ids.filter(ref).slice(0, 100) : undefined;
  if (ids && !ids.length) return [];
  const title = (await describe(root, c)).title;
  const text = q.search?.trim().slice(0, 100);
  const r = await p.api.of(c.slug).page({ page: 1, limit: ids ? ids.length : 20, select: title === "id" ? [] : [title], search: text && title !== "id" ? { field: title, text } : undefined, ids });
  return (r.docs ?? []).map((d) => ({ value: d.id, label: line(title !== "id" && d[title] ? d[title] : `#${d.id}`, 80) }));
}

// MCP: short lines; record text is untrusted, so every value goes through `line`.
export function formatContent(c: Content): string {
  if (c.state === "none") return "No Payload collections in the index.";
  if (c.state === "offline") return `No dev server answers on ${c.url}; start the project's dev server to read its content.`;
  if (c.state === "login") return `Payload on ${c.url} shows nothing without a login; sign in once on Rigora's Content or Blog screen.`;
  const width = Math.max(0, ...c.collections.map((x) => x.slug.length)) + 2;
  return [
    `${c.collections.filter((x) => !x.global).length} collections${c.collections.some((x) => x.global) ? ` and ${c.collections.filter((x) => x.global).length} globals` : ""} in Payload on ${c.url}${c.signedIn ? "" : " (without a login: only what Payload shows anyone)"}. Pass collection for its records.`,
    ...c.collections.map((x) => `${x.slug.padEnd(width)}${(x.global ? "global" : x.count === undefined ? "no access" : String(x.count)).padEnd(10)} ${x.file}`),
  ].join("\n");
}

const short = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? (Array.isArray(v) ? `[${v.length}]` : "{…}") : line(v, 80));

// One record or a global with all its fields; updatedAt in full, as rigora_content_draft wants it for base. Text in
// full (as JSON) up to TEXT_MAX, so an AI that edits it never saves a shortened text back; longer text it may not edit.
const TEXT_MAX = 4000;
export function formatDoc(c: ContentCollection, d: ContentDoc): string {
  const head = c.global ? `${c.slug} (global)` : `${c.slug} ${String(d.id)}`;
  const value = (v: unknown) =>
    typeof v !== "string" ? short(v) : v.length > TEXT_MAX ? `${JSON.stringify(v.slice(0, 200).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ""))} (${v.length} characters, cut)` : JSON.stringify(v.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ""));
  return [`${head}${d._status === "draft" ? ", a draft that is not live" : ""}, updatedAt ${String(d.updatedAt ?? "") || "never"}.`, ...c.fields.filter((f) => f.name in d).map((f) => `${f.name}: ${value(d[f.name])}`)].join("\n");
}

export function formatRecords(c: ContentCollection, p: ContentPage, search?: string): string {
  if (!p.total) return search ? `No ${c.slug} records match "${line(search, 80)}".` : `${c.slug} has no records yet.`;
  const from = (p.page - 1) * PAGE_SIZE + 1;
  return [
    `${c.slug}: ${p.total} records${search ? ` matching "${line(search, 80)}"` : ""}, ${from}–${from + p.docs.length - 1} (page ${p.page} of ${p.pages}), newest first. Fields: id, ${[c.title, ...c.columns.map((f) => f.name)].filter((n) => n !== "id").join(", ")}, updatedAt.`,
    ...p.docs.map((d) => [String(d.id), ...(c.title === "id" ? [] : [short(d[c.title])]), ...c.columns.map((f) => short(d[f.name])), String(d.updatedAt ?? "").slice(0, 10)].join(" · ")),
    ...(p.page < p.pages ? [`Next: page ${p.page + 1}.`] : []),
  ].join("\n");
}

// rigora_content_draft (plan 0061): an AI's edit of a stored record or global, saved only as a draft version after the
// same checks as the screen's save. One short line for every branch.
export async function contentDraftAnswer(
  root: string,
  collections: Collection[],
  input: { collection: string; id?: string; base?: string; values?: Record<string, unknown> },
  secret?: PayloadSecret,
  http?: Http,
): Promise<string> {
  if (!secret) return "No Payload login for MCP: sign in once on Rigora's Content screen (on Windows MCP cannot read the keychain yet).";
  const own = collections.find((c) => c.slug === input.collection);
  if (!own) return `No collection ${line(input.collection, 64)}. Call rigora_content for the list.`;
  if (own.auth || own.slug === "users") return `${own.slug} holds accounts; edit them in Payload.`;
  // Only plain fields and rich text: rows (arrays, blocks, groups) and links are rebuilt from what is sent, and an AI
  // never sees their ids, so a draft could drop rows that Publiceren then makes live.
  const plain = ["text", "textarea", "number", "checkbox", "select", "date", "email", "richText"];
  const rows = Object.keys(input.values ?? {}).filter((k) => !plain.includes(own.fields.find((f) => f.name === k)?.type ?? ""));
  if (rows.length) return `${rows.join(", ")}: only text, number, select, date and rich text fields can be set here; edit the rest on Rigora's Content screen.`;
  if (!own.global && !input.id) return "id is required: rigora_content_draft edits a stored record; new records need a click on Rigora's Content screen.";
  if (!input.base) return "base is required: pass the record's updatedAt from rigora_content.";
  if (!input.values || !Object.keys(input.values).length) return "values is empty: nothing to save.";
  if (await schedules(root, own)) return `${own.slug} uses scheduled publishing, so a draft could go live without a click; edit it on Rigora's Content screen.`;
  const id = own.global ? own.slug : String(input.id);
  const doc = await readRecord(root, collections, "local", { collection: own.slug, id }, secret, http);
  if (!("_status" in doc)) return `${own.slug} has no drafts, so a save would go live; that needs a click on Rigora's Content screen.`;
  // Rich text holds photos and blocks the AI never sees, so it may only fill an empty one (readRecord gives Markdown);
  // text longer than formatDoc shows is never edited from a cut copy.
  const blank = (v: unknown) => v == null || (typeof v === "string" ? !v.trim() : isLexical(v) && !toMarkdown(v).markdown.trim());
  const full = Object.keys(input.values).filter((k) => own.fields.find((f) => f.name === k)?.type === "richText" && !blank(doc[k]));
  if (full.length) return `${full.join(", ")}: rich text can only be filled here while it is empty; edit it on Rigora's Content screen.`;
  const long = Object.keys(input.values).filter((k) => typeof doc[k] === "string" && (doc[k] as string).length > TEXT_MAX);
  if (long.length) return `${long.join(", ")}: longer than ${TEXT_MAX} characters; edit it on Rigora's Content screen.`;
  const saved = await saveRecord(root, collections, "local", { collection: own.slug, id, base: input.base, values: input.values, asDraft: true }, secret, http);
  const changed = Object.keys(input.values).filter((k) => JSON.stringify(saved[k]) !== JSON.stringify(doc[k]));
  return changed.length
    ? `Saved a draft of ${own.slug} ${line(id, 64)} (${changed.join(", ")}), updatedAt ${String(saved.updatedAt ?? "")}. Going live needs Publiceren on Rigora's Content screen.`
    : `Nothing changed in ${own.slug} ${line(id, 64)}.`;
}
