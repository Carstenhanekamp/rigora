import { devUrl, payloadApi, PayloadError, publicHost, type Http, type PayloadDoc, type PayloadSecret } from "@rigora/adapters";
import type { Collection, Content, ContentCollection, ContentDoc, ContentPage, ContentTarget, Field } from "@rigora/protocol";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { line } from "./blog.ts";
import { columnsOf, editable, humanize, titleField } from "./contentFields.ts";
import { readEnvironments } from "./hosting.ts";

// Content (plan 0034): the records of every Payload collection in the index, read and saved through Payload's REST
// API on the dev server, or on production and staging at their address from Hosting (decision 0036).

export const PAGE_SIZE = 50;

// The dev server first, then production and staging when Hosting has an https address with a public name for them.
export async function contentTargets(root: string): Promise<{ id: ContentTarget; url: string }[]> {
  const local = devUrl(await readFile(join(root, "package.json"), "utf8").catch(() => "{}"));
  const out: { id: ContentTarget; url: string }[] = [{ id: "local", url: local }];
  for (const kind of ["production", "staging"] as const) {
    const e = (await readEnvironments(root).catch(() => [])).find((x) => x.kind === kind && x.url && /^https:\/\//.test(x.url) && URL.canParse(x.url) && publicHost(new URL(x.url).hostname));
    if (e) out.push({ id: kind, url: new URL(e.url!).origin });
  }
  return out;
}

// Where a call goes: a target, and from the screen also the address its login belongs to. When the address in
// package.json or Hosting changed since, the login is not sent (it was given for the old address).
export type ContentWhere = ContentTarget | { id: ContentTarget; url: string };

async function connect(root: string, collections: Collection[], where: ContentWhere, secret?: PayloadSecret, http?: Http) {
  const list = collections.filter((c) => !c.global);
  if (!list.length) return undefined;
  const target = typeof where === "string" ? where : where.id;
  const t = (await contentTargets(root)).find((x) => x.id === target);
  if (!t) throw new Error(`Geen ${target === "production" ? "productie" : "staging"}-adres met https in Hosting`);
  if (typeof where === "object" && where.url !== t.url) throw new Error("Het adres van Payload is gewijzigd; log opnieuw in");
  // Before a login is sent, the server must list every collection of this project.
  const api = payloadApi(t.url, list[0].slug, secret, http, [], { collections: list.map((c) => c.slug), hosted: target !== "local" });
  return { url: t.url, list, api };
}

// shortcut: admin.useAsTitle and labels as string literals before `fields:` in the collection file; a label per
// locale or from a shared constant is not seen (the slug shows then).
async function describe(root: string, c: Collection): Promise<Omit<ContentCollection, "count" | "drafts">> {
  const text = await readFile(join(root, ...c.file.split("/")), "utf8").catch(() => "");
  const slug = c.slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const from = text.slice(Math.max(0, text.search(new RegExp(`slug\\s*:\\s*["'\`]${slug}["'\`]`))));
  const end = from.search(/\bfields\s*:/);
  const head = end < 0 ? from : from.slice(0, end);
  const str = (key: string) => new RegExp(`\\b${key}\\s*:\\s*["'\`]([^"'\`\\n]+)["'\`]`).exec(head)?.[1];
  const label = str("plural") ?? humanize(c.slug);
  const fields = c.fields.filter((f) => !f.hidden); // Payload's API does not return them
  const title = titleField(fields, str("useAsTitle"));
  return { slug: c.slug, file: c.file, label, singular: str("singular") ?? label, title, columns: columnsOf(fields, title), fields };
}

// Only the fields the index knows, so nothing else Payload returns (auth fields, plugin data) leaves the sidecar.
const pick = (doc: PayloadDoc, fields: { name: string }[]): ContentDoc => {
  const out: ContentDoc = { id: doc.id };
  for (const k of ["updatedAt", "_status", ...fields.map((f) => f.name)]) if (k in doc) out[k] = doc[k];
  return out;
};

// anonymous: also count without a login (MCP shows what Payload shows anyone); the screen asks for a login instead.
export async function readContent(root: string, collections: Collection[], where: ContentWhere, secret?: PayloadSecret, http?: Http, anonymous = false): Promise<Content> {
  const p = await connect(root, collections, where, secret, http);
  if (!p) return { state: "none" };
  try {
    const access = await p.api.access(); // with a login: checks the server, then signs in
    if (!secret && !anonymous) return { state: "login", url: p.url };
    // A collection without read access gets no count; it is still listed.
    const counts = await Promise.all(p.list.map((c) => p.api.of(c.slug).count().catch((e) => (e instanceof PayloadError && e.kind !== "offline" ? undefined : Promise.reject(e)))));
    if (!secret && counts.every((n) => n === undefined)) return { state: "login", url: p.url };
    const described = await Promise.all(p.list.map((c) => describe(root, c)));
    return { state: "ready", url: p.url, signedIn: !!secret, collections: described.map((c, i) => ({ ...c, count: counts[i], drafts: access[c.slug]?.includes("_status") ?? false })) };
  } catch (error) {
    if (!(error instanceof PayloadError) || error.kind === "api") throw error;
    if (error.kind === "offline") return { state: "offline", url: p.url };
    return { state: "login", url: p.url, message: secret ? error.message : undefined };
  }
}

async function collectionOf(root: string, collections: Collection[], where: ContentWhere, slug: string, secret?: PayloadSecret, http?: Http) {
  const p = await connect(root, collections, where, secret, http);
  const c = p?.list.find((x) => x.slug === slug);
  if (!p || !c) throw new Error(`Geen collectie ${slug}`);
  return { p, c: await describe(root, c), api: p.api.of(slug) };
}

// One page of 50, newest first, with only the shown fields. search: the title field contains the words.
export async function readRecords(root: string, collections: Collection[], where: ContentWhere, q: { collection: string; page?: number; search?: string; limit?: number }, secret?: PayloadSecret, http?: Http): Promise<ContentPage> {
  const { c, api } = await collectionOf(root, collections, where, q.collection, secret, http);
  const shown = [{ name: c.title }, ...c.columns];
  const text = q.search?.trim().slice(0, 100);
  const r = await api.page({
    page: Math.max(1, Math.floor(Number(q.page) || 1)),
    limit: Math.min(PAGE_SIZE, q.limit ?? PAGE_SIZE),
    select: [...shown.map((f) => f.name).filter((n) => n !== "id"), "updatedAt"],
    search: text && c.title !== "id" ? { field: c.title, text } : undefined,
  });
  return { docs: (r.docs ?? []).map((d) => pick(d, shown)), total: Number(r.totalDocs ?? 0), page: Number(r.page ?? 1), pages: Number(r.totalPages ?? 1) };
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

// A value from the screen, checked against the field's type before it goes to Payload.
export function cleanValue(f: Field, v: unknown): unknown {
  if (v === null || v === undefined || (v === "" && f.type !== "text" && f.type !== "textarea")) return null;
  const bad = () => new Error(`${humanize(f.name)}: geen geldige waarde`);
  switch (f.type) {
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

// Saves on the user's click: only editable fields, only what changed. base: the record's updatedAt when the edit
// started; when it changed since (someone saved in Payload's admin), nothing is written. A record that is a draft
// stays a draft; a published one is saved live, as Payload's admin does. Without id: a new record (a draft when the
// collection has drafts). Rigora never deletes records.
export async function saveRecord(
  root: string,
  collections: Collection[],
  where: ContentWhere,
  change: { collection: string; id?: string; values: Record<string, unknown>; base?: string },
  secret?: PayloadSecret,
  http?: Http,
): Promise<ContentDoc> {
  const { p, c, api } = await collectionOf(root, collections, where, change.collection, secret, http);
  const fields = new Map(c.fields.filter(editable).map((f) => [f.name, f]));
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(change.values ?? {})) {
    const f = fields.get(k);
    if (!f) throw new Error(`${humanize(k)} kan hier niet worden bewerkt; open het record in Payload`);
    data[k] = cleanValue(f, v);
  }
  if (!change.id) return pick(await api.create(data, (await p.api.access())[c.slug]?.includes("_status") ?? false), c.fields);
  const doc = await api.get(change.id);
  if (!doc.updatedAt) throw new Error("Dit record heeft geen wijzigingstijd (timestamps staat uit), dus Rigora kan niet zien of iemand anders het wijzigde. Bewerk het in Payload.");
  if (doc.updatedAt !== change.base) throw new Error("Dit record is intussen gewijzigd. Kopieer je wijziging, kies Herstellen en voeg hem opnieuw toe.");
  for (const k of Object.keys(data)) if (JSON.stringify(data[k]) === JSON.stringify(doc[k] ?? null)) delete data[k];
  if (!Object.keys(data).length) return pick(doc, c.fields);
  const draft = doc._status === "draft";
  return pick(await api.update(change.id, draft ? { ...data, _status: "draft" } : data, draft), c.fields);
}

// MCP: short lines; record text is untrusted, so every value goes through `line`.
export function formatContent(c: Content): string {
  if (c.state === "none") return "No Payload collections in the index.";
  if (c.state === "offline") return `No dev server answers on ${c.url}; start the project's dev server to read its content.`;
  if (c.state === "login") return `Payload on ${c.url} shows nothing without a login; sign in once on Rigora's Content or Blog screen.`;
  const width = Math.max(0, ...c.collections.map((x) => x.slug.length)) + 2;
  return [
    `${c.collections.length} collections in Payload on ${c.url}${c.signedIn ? "" : " (without a login: only what Payload shows anyone)"}. Pass collection for its records.`,
    ...c.collections.map((x) => `${x.slug.padEnd(width)}${(x.count === undefined ? "no access" : String(x.count)).padEnd(10)} ${x.file}`),
  ].join("\n");
}

const short = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? (Array.isArray(v) ? `[${v.length}]` : "{…}") : line(v, 80));

export function formatRecords(c: ContentCollection, p: ContentPage, search?: string): string {
  if (!p.total) return search ? `No ${c.slug} records match "${line(search, 80)}".` : `${c.slug} has no records yet.`;
  const from = (p.page - 1) * PAGE_SIZE + 1;
  return [
    `${c.slug}: ${p.total} records${search ? ` matching "${line(search, 80)}"` : ""}, ${from}–${from + p.docs.length - 1} (page ${p.page} of ${p.pages}), newest first. Fields: id, ${[c.title, ...c.columns.map((f) => f.name)].filter((n) => n !== "id").join(", ")}, updatedAt.`,
    ...p.docs.map((d) => [String(d.id), ...(c.title === "id" ? [] : [short(d[c.title])]), ...c.columns.map((f) => short(d[f.name])), String(d.updatedAt ?? "").slice(0, 10)].join(" · ")),
    ...(p.page < p.pages ? [`Next: page ${p.page + 1}.`] : []),
  ].join("\n");
}
