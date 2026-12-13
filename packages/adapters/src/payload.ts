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
// shortcut: a port set in .env or next.config is not seen; read those when a user's server is missed.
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

const tokens = new Map<string, string>(); // a login's JWT per server, kept while the process runs
const JSON_HEADERS = { "Content-Type": "application/json", Accept: "application/json" };
const firstError = (body: any) => (Array.isArray(body?.errors) ? body.errors.map((e: any) => e?.message).filter(Boolean)[0] : undefined) as string | undefined;

// shortcut: logins go to the `users` collection (Payload's default admin.user); read admin.user from the config when a project uses another.
export function payloadApi(base: string, collection: string, secret?: PayloadSecret, http: Http = fetch) {
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new PayloadError(`Not a local dev server: ${base}`, "api");
  const send = async (path: string, init: RequestInit) => {
    try {
      return await http(`${base}/api${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new PayloadError(`Geen dev-server op ${base}`, "offline");
    }
  };
  const key = `${base}\0${secret?.email}\0${secret?.password}`;
  const auth = async (): Promise<Record<string, string>> => {
    if (secret?.apiKey) return { Authorization: `users API-Key ${secret.apiKey}` };
    if (!secret?.email) return {};
    if (!tokens.has(key)) {
      const r = await send("/users/login", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ email: secret.email, password: secret.password }) });
      const body: any = await r.json().catch(() => undefined);
      if (!r.ok || typeof body?.token !== "string") throw new PayloadError(firstError(body) ?? `Inloggen bij Payload mislukt (${r.status})`, r.status === 404 ? "api" : "auth");
      tokens.set(key, body.token);
    }
    return { Authorization: `JWT ${tokens.get(key)}` };
  };
  const request = async (path: string, init: RequestInit = {}, retry = true): Promise<any> => {
    const r = await send(path, { ...init, headers: { ...JSON_HEADERS, ...(await auth()) } });
    if (r.status === 401 && retry && secret?.email) {
      tokens.delete(key); // the JWT expired: log in again once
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
    // draft: saves a new draft version and leaves the published one as it is.
    update: async (id: string, data: Record<string, unknown>, draft: boolean): Promise<PayloadDoc> =>
      (await request(`/${c}/${encodeURIComponent(id)}?depth=0&draft=${draft}`, { method: "PATCH", body: JSON.stringify(data) })).doc,
  };
}
