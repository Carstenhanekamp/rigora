import { createHash } from "node:crypto";

// The project's own Payload REST API on its local dev server (plan 0023). Network goes through `http`, so tests
// use recorded answers. Rigora never talks to a hosted Payload: only localhost.

export type Http = (url: string, init?: RequestInit) => Promise<Response>;
export interface PayloadSecret {
  email?: string;
  password?: string;
  apiKey?: string;
}
export type PayloadDoc = Record<string, unknown> & { id: string | number; updatedAt?: string };

export class PayloadError extends Error {
  kind: "offline" | "auth" | "api";
  constructor(message: string, kind: PayloadError["kind"]) {
    super(message);
    this.kind = kind;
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

// The keychain entry of a project's Payload login, as the Blog screen writes it: `payload:` and 16 hex of SHA-256(path).
export const payloadKeyName = (projectPath: string) => `payload:${createHash("sha256").update(projectPath).digest("hex").slice(0, 16)}`;

const tokens = new Map<string, string>(); // a login's JWT per server, kept while the process runs; keyed by a hash
const JSON_HEADERS = { "Content-Type": "application/json", Accept: "application/json" };
const firstError = (body: any) => (Array.isArray(body?.errors) ? body.errors.map((e: any) => e?.message).filter(Boolean)[0] : undefined) as string | undefined;

// fields: names the index expects in the collection; before any login is sent, the server must show that it is
// this project's Payload (its /api/access lists the collection with those fields).
// shortcut: logins go to the `users` collection (Payload's default admin.user); read admin.user from the config when a project uses another.
export function payloadApi(base: string, collection: string, secret?: PayloadSecret, http: Http = fetch, fields: string[] = []) {
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new PayloadError(`Not a local dev server: ${base}`, "api");
  const send = async (path: string, init: RequestInit) => {
    try {
      return await http(`${base}/api${path}`, { ...init, redirect: "manual", signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new PayloadError(`Geen dev-server op ${base}`, "offline");
    }
  };
  const verify = async () => {
    const r = await send("/access", { headers: JSON_HEADERS });
    const body: any = await r.json().catch(() => undefined);
    const access = body?.collections?.[collection];
    const known = access?.fields ? Object.keys(access.fields) : undefined;
    const missing = known ? fields.filter((f) => !known.includes(f)) : [];
    if (!r.ok || !access || missing.length) throw new PayloadError(`Op ${base} draait niet de Payload van dit project (geen collectie ${collection}${missing.length ? ` met ${missing.join(", ")}` : ""})`, "api");
  };
  const key = createHash("sha256").update(JSON.stringify([base, secret?.email, secret?.password])).digest("hex");
  let ready: Promise<Record<string, string>> | undefined;
  const auth = (): Promise<Record<string, string>> => {
    if (!secret) return Promise.resolve({});
    return (ready ??= (async () => {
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
    })().catch((e) => ((ready = undefined), Promise.reject(e))));
  };
  const request = async (path: string, init: RequestInit = {}, retry = true): Promise<any> => {
    const r = await send(path, { ...init, headers: { ...JSON_HEADERS, ...(await auth()) } });
    if (r.status === 401 && retry && secret?.email) {
      tokens.delete(key); // the JWT expired: log in again once
      ready = undefined;
      return request(path, init, false);
    }
    const body: any = await r.json().catch(() => undefined);
    if (r.status === 401 || r.status === 403) throw new PayloadError(firstError(body) ?? "Payload vraagt om in te loggen", "auth");
    if (!r.ok || body === undefined) throw new PayloadError(firstError(body) ?? `Payload gaf ${r.status} op /api${path.split("?")[0]}`, "api");
    return body;
  };
  const c = encodeURIComponent(collection);
  return {
    // shortcut: the newest 200 posts, whole documents; page or use `select` (Payload 3) for blogs larger than that.
    list: async (): Promise<PayloadDoc[]> => (await request(`/${c}?limit=200&depth=0&draft=true&sort=-updatedAt`)).docs ?? [],
    get: (id: string): Promise<PayloadDoc> => request(`/${c}/${encodeURIComponent(id)}?depth=0&draft=true`),
    // Always a draft: a new post never goes live from Rigora without a click on Publiceren.
    create: async (data: Record<string, unknown>): Promise<PayloadDoc> => (await request(`/${c}?depth=0&draft=true`, { method: "POST", body: JSON.stringify({ ...data, _status: "draft" }) })).doc,
    // draft: saves a new draft version and leaves the published one as it is.
    update: async (id: string, data: Record<string, unknown>, draft: boolean): Promise<PayloadDoc> =>
      (await request(`/${c}/${encodeURIComponent(id)}?depth=0&draft=${draft}`, { method: "PATCH", body: JSON.stringify(data) })).doc,
  };
}
