import { createHash } from "node:crypto";

// The project's own Payload REST API on its local dev server (plan 0023). Network goes through `http`, so tests
// use recorded answers. Only localhost, except the Content screen's production and staging over https (decision 0036).

export type Http = (url: string, init?: RequestInit) => Promise<Response>;
export interface PayloadSecret {
  email?: string;
  password?: string;
  apiKey?: string;
}
export type PayloadDoc = Record<string, unknown> & { id: string | number; updatedAt?: string };
export type PayloadVersion = { id: string | number; updatedAt?: string; latest?: boolean; autosave?: boolean; version?: PayloadDoc };

export class PayloadError extends Error {
  kind: "offline" | "auth" | "api";
  status?: number;
  fields?: { path: string; message: string }[]; // a ValidationError: what Payload refused, per field path
  constructor(message: string, kind: PayloadError["kind"], status?: number, fields?: PayloadError["fields"]) {
    super(message);
    this.kind = kind;
    this.status = status;
    if (fields?.length) this.fields = fields;
  }
}

// `next dev -p 4000`, `--port=4000` or `PORT=4000 next dev`; Next.js uses 3000 otherwise.
// shortcut: a port set in .env or next.config is not seen; take the port of a dev server Rigora started once that exists.
export function devUrl(packageJson: string): string {
  let dev = "";
  try {
    dev = String(JSON.parse(packageJson)?.scripts?.dev ?? "");
  } catch {}
  const port = /(?:-p|--port)[ =](\d+)/.exec(dev)?.[1] ?? /\bPORT=(\d+)/.exec(dev)?.[1] ?? "3000";
  return `http://localhost:${port}`;
}

export const secretOf = (value: unknown): PayloadSecret | undefined => {
  const v = (value ?? {}) as Record<string, unknown>;
  if (typeof v.apiKey === "string" && v.apiKey) return { apiKey: v.apiKey };
  if (typeof v.email === "string" && v.email && typeof v.password === "string") return { email: v.email, password: v.password };
  return undefined;
};

const tokens = new Map<string, string>(); // a login's JWT per server, kept while the process runs; keyed by a hash
// A server that passed the trust check (and an API key that passed /users/me), per hash of address, collections and login,
// so each call does not repeat them. Kept a few minutes: a different server on the same port is checked again then.
// Per http function, so tests with their own recorded server never share one.
const sessionsOf = new WeakMap<Http, Map<string, { at: number; headers: Promise<Record<string, string>> }>>();
const SESSION_MS = 5 * 60_000;

// A hosted Payload (decision 0036) is a public name: no IP literal, localhost or local-network name, because the
// address comes from a file in the repo that anyone can commit.
export const publicHost = (host: string) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host) && !/^[\d.]+$/.test(host) && !/(^|\.)(localhost|local|internal|lan|home|arpa)$/i.test(host);
const IMAGE_MAX = 3 * 1024 * 1024;
const JSON_HEADERS = { "Content-Type": "application/json", Accept: "application/json" };
// Payload's ValidationError: errors[0].data.errors, each with the field's path and message.
const fieldErrors = (body: any): { path: string; message: string }[] =>
  (Array.isArray(body?.errors?.[0]?.data?.errors) ? body.errors[0].data.errors : [])
    .filter((e: any) => typeof e?.path === "string" && typeof e?.message === "string")
    .map((e: any) => ({ path: e.path, message: e.message }));
const firstError = (body: any) => (Array.isArray(body?.errors) ? body.errors.map((e: any) => e?.message).filter(Boolean)[0] : undefined) as string | undefined;

// Which of these collections the Payload behind `get` (a visitor's GET on /api) does not have. Payload 3 leaves a
// collection out of /api/access when the visitor may do nothing with it: a closed one then answers 401 or 403 with
// Payload's own errors, one that does not exist 404.
export async function missingCollections(get: (path: string) => Promise<Response>, access: any, slugs: string[]): Promise<string[]> {
  const listed = access?.collections;
  if (!listed || typeof listed !== "object" || !Object.keys(listed).length) return slugs;
  const closed = async (slug: string) => {
    const r = await get(`/${encodeURIComponent(slug)}?limit=1&depth=0`);
    const body: any = await r.json().catch(() => undefined);
    return (r.status === 401 || r.status === 403) && Array.isArray(body?.errors);
  };
  return (await Promise.all(slugs.map(async (s) => (listed[s] || (await closed(s)) ? [] : [s])))).flat();
}

// fields: names the index expects in the collection; before any login is sent, the server must show that it is
// this project's Payload (it has the collection, with those fields as far as a visitor sees them, and every one of `collections`).
// hosted: also an https origin (the Content screen's production and staging, decision 0036).
// shortcut: logins go to the `users` collection (Payload's default admin.user); read admin.user from the config when a project uses another.
export function payloadApi(base: string, collection: string, secret?: PayloadSecret, http: Http = fetch, fields: string[] = [], opts: { collections?: string[]; hosted?: boolean } = {}) {
  const local = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base);
  const host = /^https:\/\/([^/:]+)(:\d+)?$/.exec(base)?.[1];
  if (!local && !(opts.hosted && host && publicHost(host))) throw new PayloadError(`Not a local dev server: ${base}`, "api");
  const send = async (path: string, init: RequestInit) => {
    try {
      return await http(`${base}/api${path}`, { ...init, redirect: "manual", signal: init.signal ?? AbortSignal.timeout(10_000) });
    } catch {
      throw new PayloadError(local ? `Geen dev-server op ${base}` : `${base} antwoordt niet`, "offline");
    }
  };
  const verify = async () => {
    const r = await send("/access", { headers: JSON_HEADERS });
    const body: any = await r.json().catch(() => undefined);
    const known = body?.collections?.[collection]?.fields; // an object, or true: every field
    const missing = known && typeof known === "object" ? fields.filter((f) => !(f in known)) : [];
    const absent = await missingCollections((path) => send(path, { headers: JSON_HEADERS }), r.ok ? body : undefined, [...new Set([collection, ...(opts.collections ?? [])])]);
    if (missing.length || absent.length)
      throw new PayloadError(`Op ${base} draait niet de Payload van dit project (geen collectie ${absent.length ? absent.join(", ") : `${collection}${missing.length ? ` met ${missing.join(", ")}` : ""}`})`, "api");
  };
  const key = createHash("sha256").update(JSON.stringify([base, secret?.email, secret?.password])).digest("hex");
  if (!sessionsOf.has(http)) sessionsOf.set(http, new Map());
  const sessions = sessionsOf.get(http)!;
  const sessionKey = createHash("sha256").update(JSON.stringify([base, collection, fields, opts.collections, secret])).digest("hex");
  const auth = (): Promise<Record<string, string>> => {
    if (!secret) return Promise.resolve({});
    const known = sessions.get(sessionKey);
    if (known && Date.now() - known.at < SESSION_MS) return known.headers;
    const headers = (async () => {
      await verify();
      if (secret.apiKey) {
        const header = { Authorization: `users API-Key ${secret.apiKey}` };
        const r = await send("/users/me", { headers: { ...JSON_HEADERS, ...header } });
        const body: any = await r.json().catch(() => undefined);
        if (!r.ok || !body?.user) throw new PayloadError("Payload accepteert deze API-sleutel niet", "auth");
        return header;
      }
      if (!tokens.has(key)) {
        const r = await send("/users/login", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ email: secret.email, password: secret.password }) });
        const body: any = await r.json().catch(() => undefined);
        if (!r.ok || typeof body?.token !== "string") throw new PayloadError(firstError(body) ?? `Inloggen bij Payload mislukt (${r.status})`, r.status === 404 ? "api" : "auth");
        tokens.set(key, body.token);
      }
      return { Authorization: `JWT ${tokens.get(key)}` };
    })().catch((e) => (sessions.delete(sessionKey), Promise.reject(e)));
    sessions.set(sessionKey, { at: Date.now(), headers });
    return headers;
  };
  const request = async (path: string, init: RequestInit = {}, retry = true): Promise<any> => {
    // A file upload sets its own multipart Content-Type.
    const r = await send(path, { ...init, headers: { ...(init.body instanceof FormData ? { Accept: "application/json" } : JSON_HEADERS), ...(await auth()) } });
    if (r.status === 401 && retry && secret?.email) {
      tokens.delete(key); // the JWT expired: log in again once
      sessions.delete(sessionKey);
      return request(path, init, false);
    }
    const body: any = await r.json().catch(() => undefined);
    if (r.status === 401 || r.status === 403) throw new PayloadError(firstError(body) ?? "Payload vraagt om in te loggen", "auth");
    if (!r.ok || body === undefined) throw new PayloadError(firstError(body) ?? `Payload gaf ${r.status} op /api${path.split("?")[0]}`, "api", r.status, fieldErrors(body));
    return body;
  };
  // Any of the project's collections, with the same login (the Content screen).
  const of = (slug: string) => {
    const c = encodeURIComponent(slug);
    return {
      count: async (): Promise<number> => Number((await request(`/${c}?limit=1&depth=0`)).totalDocs ?? 0),
      // One page, newest first; select (Payload 3) keeps the rows to the shown fields, older versions send whole documents.
      // ids: only these documents. draft false: the published versions; sort: another order than -updatedAt; locale
      // "all": every locale of a localized field (an object per locale); trash: also documents in the trash.
      // equals: only documents whose field has this value; a key ending in "!" means not this value (plan 0060).
      page: async (q: { page: number; limit: number; select: string[]; search?: { field: string; text: string }; ids?: (string | number)[]; draft?: boolean; sort?: string; locale?: string; trash?: boolean; equals?: Record<string, string> }): Promise<{ docs: PayloadDoc[]; totalDocs: number; totalPages: number; page: number; hasNextPage?: boolean }> => {
        const p = new URLSearchParams({ limit: String(q.limit), page: String(q.page), depth: "0", draft: String(q.draft ?? true), sort: q.sort ?? "-updatedAt" });
        if (q.locale) p.set("locale", q.locale);
        if (q.trash) p.set("trash", "true");
        for (const f of q.select) p.set(`select[${f}]`, "true");
        if (q.search?.text) p.set(`where[${q.search.field}][like]`, q.search.text);
        if (q.ids) p.set("where[id][in]", q.ids.join(","));
        for (const [f, v] of Object.entries(q.equals ?? {})) p.set(f.endsWith("!") ? `where[${f.slice(0, -1)}][not_equals]` : `where[${f}][equals]`, v);
        return request(`/${c}?${p}`);
      },
      // Whether a save can be a draft: Payload then has a `_status` field here. For an account that may do everything
      // /api/access says only `fields: true`; a query on a field that does not exist is answered with 400.
      drafts: async (): Promise<boolean> => {
        const fields = (await request("/access"))?.collections?.[slug]?.fields;
        if (fields && typeof fields === "object") return "_status" in fields;
        return request(`/${c}?limit=1&depth=0&where[_status][exists]=true`).then(
          () => true,
          (e) => (e instanceof PayloadError && e.status === 400 ? false : Promise.reject(e)),
        );
      },
      get: (id: string): Promise<PayloadDoc> => request(`/${c}/${encodeURIComponent(id)}?depth=0&draft=true`),
      // draft: a new document that is not live (a collection with drafts); without, it is saved as is.
      create: async (data: Record<string, unknown>, draft = true): Promise<PayloadDoc> =>
        (await request(`/${c}?depth=0&draft=${draft}`, { method: "POST", body: JSON.stringify(draft ? { ...data, _status: "draft" } : data) })).doc,
      // draft: saves a new draft version and leaves the published one as it is. unpublish: Payload's Unpublish (only
      // the status changes, so the document is not validated again).
      update: async (id: string, data: Record<string, unknown>, draft: boolean, unpublish?: boolean): Promise<PayloadDoc> =>
        (await request(`/${c}/${encodeURIComponent(id)}?depth=0&draft=${draft}${unpublish ? "&unpublishAllLocales=true" : ""}`, { method: "PATCH", body: JSON.stringify(data) })).doc,
      // A new file in an upload collection: Payload's multipart form, the other fields as `_payload`.
      upload: async (file: Blob, name: string, data: Record<string, unknown>): Promise<PayloadDoc> => {
        const form = new FormData();
        form.append("file", file, name);
        form.append("_payload", JSON.stringify(data));
        return (await request(`/${c}?depth=0`, { method: "POST", body: form, signal: AbortSignal.timeout(120_000) })).doc;
      },
      // Payload's own Duplicate (plan 0060): its beforeDuplicate hooks make unique values unique; a draft with drafts.
      duplicate: async (id: string, drafts: boolean): Promise<PayloadDoc> =>
        (await request(`/${c}/${encodeURIComponent(id)}/duplicate?depth=0`, { method: "POST", body: JSON.stringify(drafts ? { _status: "draft" } : {}) })).doc,
      // Only on a confirmed click (decisions 0084 and 0090).
      remove: async (id: string): Promise<void> => void (await request(`/${c}/${encodeURIComponent(id)}?depth=0`, { method: "DELETE" })),
      ...versionsAt(`/${c}`, (limit, id) => `where[parent][equals]=${encodeURIComponent(id ?? "")}&sort=-updatedAt&limit=${limit}`),
    };
  };
  // The versions of a document (plan 0060), newest first, and restoring one: as a draft (draft true) or live.
  // Payload answers a collection's restore with the document itself, a global's with { doc }.
  const versionsAt = (at: string, query: (limit: number, id?: string) => string) => ({
    versions: async (id: string | undefined, limit: number): Promise<PayloadVersion[]> => ((await request(`${at}/versions?depth=0&${query(limit, id)}`)).docs ?? []) as PayloadVersion[],
    restore: async (version: string, draft: boolean): Promise<PayloadDoc> => {
      const r = await request(`${at}/versions/${encodeURIComponent(version)}?depth=0&draft=${draft}`, { method: "POST" });
      return r.doc ?? r;
    },
  });
  // A global (plan 0059): one document; Payload 3 updates it with a POST and answers { result }. get(false): its
  // published version; locale "all": every locale (the Media usage scan).
  const global = (slug: string) => {
    const g = encodeURIComponent(slug);
    return {
      get: (draft = true, locale?: string): Promise<PayloadDoc> => request(`/globals/${g}?depth=0&draft=${draft}${locale ? `&locale=${encodeURIComponent(locale)}` : ""}`),
      update: async (data: Record<string, unknown>, draft: boolean, unpublish?: boolean): Promise<PayloadDoc> =>
        (await request(`/globals/${g}?depth=0&draft=${draft}${unpublish ? "&unpublishAllLocales=true" : ""}`, { method: "POST", body: JSON.stringify(data) })).result,
      ...versionsAt(`/globals/${g}`, (limit) => `sort=-updatedAt&limit=${limit}`),
    };
  };
  const c = encodeURIComponent(collection);
  const own = of(collection);
  return {
    of,
    global,
    // Checks the server and, with a login, signs in.
    open: async (): Promise<void> => void (await request("/access")),
    // What the login may do per collection and global (Payload's /api/access): also lists those the index does not know.
    access: (): Promise<{ collections?: Record<string, unknown>; globals?: Record<string, unknown> }> => request("/access"),
    drafts: own.drafts,
    // shortcut: the newest 200 posts, whole documents; page or use `select` (Payload 3) for blogs larger than that.
    list: async (): Promise<PayloadDoc[]> => (await request(`/${c}?limit=200&depth=0&draft=true&sort=-updatedAt`)).docs ?? [],
    get: own.get,
    // An image file of this same server (a media thumbnail), with the login, as a data: URL; anything else is not fetched.
    // Any same-origin path gets an authenticated GET, but only a plain image type up to IMAGE_MAX is returned.
    image: async (url: string): Promise<string | undefined> => {
      const u = URL.canParse(url, base) ? new URL(url, base) : undefined;
      if (u?.origin !== new URL(base).origin) return undefined;
      const r = await http(u.href, { headers: await auth(), redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
      if (!r) return undefined;
      const type = (r.headers.get("content-type") ?? "").split(";")[0].trim();
      if (!r.ok || !r.body || !/^image\/(png|jpeg|gif|webp|avif)$/.test(type) || Number(r.headers.get("content-length") ?? 0) > IMAGE_MAX) {
        await r.body?.cancel().catch(() => {});
        return undefined;
      }
      // Counted while it streams: a body without content-length is cut off at the limit.
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = r.body.getReader();
      try {
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
          size += part.value.byteLength;
          if (size > IMAGE_MAX) {
            await reader.cancel().catch(() => {});
            return undefined;
          }
          chunks.push(part.value);
        }
      } catch {
        return undefined;
      }
      return `data:${type};base64,${Buffer.concat(chunks).toString("base64")}`;
    },
    // Always a draft: a new post never goes live from Rigora without a click on Publiceren.
    create: (data: Record<string, unknown>): Promise<PayloadDoc> => own.create(data),
    update: own.update,
  };
}
