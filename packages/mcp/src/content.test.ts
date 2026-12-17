import { payloadApi, publicHost, type Http } from "@rigora/adapters";
import type { Collection } from "@rigora/protocol";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { cleanValue, formatContent, formatRecords, readContent, readRecord, readRecords, readSample, saveRecord } from "./content.ts";
import { cellText, columnsOf, dateInput, editable, fromDateInput, humanize, titleField } from "./contentFields.ts";
import { contentTargets, findLive, linkLive } from "./payloadPlaces.ts";

const collections: Collection[] = [
  {
    slug: "customers",
    file: "src/collections/Customers.ts",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "email", type: "email" },
      { name: "invoices", type: "number" },
      { name: "notes", type: "textarea" },
      { name: "kind", type: "select", options: ["shop", "studio"] },
      { name: "logo", type: "upload", relationTo: ["media"] },
    ],
  },
  { slug: "pages", file: "src/collections/Pages.ts", fields: [{ name: "title", type: "text" }, { name: "body", type: "richText" }] },
  { slug: "settings", file: "src/globals/Settings.ts", fields: [], global: true },
];

const project = (environments: unknown[] = []) => {
  const root = mkdtempSync(join(tmpdir(), "rigora-content-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3005" } }));
  mkdirSync(join(root, "src", "collections"), { recursive: true });
  writeFileSync(
    join(root, "src", "collections", "Customers.ts"),
    `export const Customers: CollectionConfig = {\n  slug: "customers",\n  labels: { singular: "Klant", plural: "Klanten" },\n  admin: { useAsTitle: "email" },\n  fields: [{ name: "items", type: "array", labels: { singular: "Regel", plural: "Regels" }, fields: [] }],\n};\n`,
  );
  mkdirSync(join(root, ".rigora"));
  writeFileSync(join(root, ".rigora", "config.json"), JSON.stringify({ environments }));
  return root;
};
const secret = { email: "jij@example.com", password: "goed" };

// A recorded Payload with customers (with drafts) and pages (read for anyone); notes every request.
function fakePayload(base = "http://localhost:3005") {
  const calls: { method: string; url: string; auth?: string; body?: any }[] = [];
  let customer: Record<string, unknown> = { id: 7, name: "Bakkerij", email: "info@bakkerij.example", invoices: 14, notes: "Per kwartaal", hash: "secret", _status: "published", updatedAt: "2026-12-01T10:00:00.000Z" };
  const http: Http = async (url, init) => {
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", url, auth, body });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    const u = new URL(url);
    if (u.origin !== base) throw new Error("offline");
    if (u.pathname === "/api/access") return json(200, { collections: { customers: { fields: { name: {}, email: {}, _status: {} } }, pages: { fields: { title: {} } }, users: { fields: {} } } });
    if (u.pathname === "/api/users/login") return body.password === "goed" ? json(200, { token: "jwt-1" }) : json(401, { errors: [{ message: "The email or password provided is incorrect." }] });
    if (u.pathname === "/api/pages") return json(200, { docs: [{ id: 1, title: "Home" }], totalDocs: 8, totalPages: 1, page: 1 });
    if (auth !== "JWT jwt-1") return json(403, { errors: [{ message: "You are not allowed to perform this action." }] });
    if (u.pathname === "/api/customers" && init?.method === "POST") return json(201, { doc: { id: 8, ...body, updatedAt: "2026-12-15T09:00:00.000Z" } });
    if (u.pathname === "/api/customers") return json(200, { docs: [customer], totalDocs: 312, totalPages: 7, page: Number(u.searchParams.get("page")) });
    if (u.pathname === "/api/customers/7" && init?.method === "PATCH") return json(200, { doc: (customer = { ...customer, ...body, updatedAt: "2026-12-15T10:00:00.000Z" }) });
    if (u.pathname === "/api/customers/7") return json(200, customer);
    return json(404, { errors: [{ message: "Not Found" }] });
  };
  return { http, calls };
}

it("lists the dev server, then production and staging with an https address", async () => {
  expect(await contentTargets(project())).toEqual([{ id: "local", url: "http://localhost:3005" }]);
  const root = project([
    { kind: "staging", target: "vercel", url: "https://staging.example.com/" },
    { kind: "production", target: "vercel", url: "https://www.example.com/shop" },
    { kind: "preview", target: "vercel", url: "https://preview.example.com" },
  ]);
  expect(await contentTargets(root)).toEqual([
    { id: "local", url: "http://localhost:3005" },
    { id: "production", url: "https://www.example.com" },
    { id: "staging", url: "https://staging.example.com" },
  ]);
  expect((await contentTargets(project([{ kind: "production", target: "vps", url: "http://www.example.com" }]))).map((t) => t.id)).toEqual(["local"]);
});

it("asks for a login, then lists the collections with counts, labels and title fields", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  expect(await readContent(root, collections, "local", undefined, http)).toEqual({ state: "login", url: "http://localhost:3005" });
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/api/access"]); // no counts without a login
  expect(await readContent(root, collections, "local", { ...secret, password: "fout" }, http)).toMatchObject({ state: "login", message: "The email or password provided is incorrect." });

  const content = await readContent(root, collections, "local", secret, http);
  if (content.state !== "ready") throw new Error(content.state);
  expect(content.collections.map((c) => [c.slug, c.label, c.singular, c.title, c.count, c.columns.map((f) => f.name)])).toEqual([
    ["customers", "Klanten", "Klant", "email", 312, ["name", "invoices", "kind"]],
    ["pages", "Pages", "Pages", "title", 8, []],
    ["settings", "Settings", "Settings", "id", undefined, []], // a global: one document, no count (plan 0059)
  ]);
  expect(formatContent(content).split("\n")).toEqual([
    "2 collections and 1 globals in Payload on http://localhost:3005. Pass collection for its records.",
    "customers  312        src/collections/Customers.ts",
    "pages      8          src/collections/Pages.ts",
    "settings   global     src/globals/Settings.ts",
  ]);
});

it("counts without a login only for MCP, and marks collections it cannot read", async () => {
  const content = await readContent(project(), collections, "local", undefined, fakePayload().http, true);
  if (content.state !== "ready") throw new Error(content.state);
  expect(content.collections.map((c) => c.count)).toEqual([undefined, 8, undefined]);
  expect(formatContent(content)).toContain("customers  no access");
});

it("says when the dev server is off or there is no Payload", async () => {
  expect(await readContent(project(), collections, "local", secret, fakePayload("http://localhost:9999").http)).toEqual({ state: "offline", url: "http://localhost:3005" });
  expect(await readContent(project(), [], "local", secret)).toEqual({ state: "none" });
  await expect(readContent(project(), collections, "production", secret)).rejects.toThrow("Geen productie-adres");
});

it("sends a login to a hosted Payload only after it lists every collection of the project", async () => {
  const root = project([{ kind: "production", target: "vercel", url: "https://www.example.com" }]);
  const { http, calls } = fakePayload("https://www.example.com");
  expect(await readContent(root, collections, "production", secret, http)).toMatchObject({ state: "ready", url: "https://www.example.com" });
  const strange: Http = async (url, init) => (new URL(url).pathname === "/api/access" ? new Response(JSON.stringify({ collections: { customers: { fields: {} } } }), { status: 200 }) : http(url, init));
  await expect(readContent(root, collections, "production", secret, strange)).rejects.toThrow("(geen collectie pages)");
  expect(calls.filter((c) => c.url.endsWith("/api/users/login"))).toHaveLength(1); // only the first, trusted server got it
});

it("reads one page of 50 with only the shown fields, and searches the title field", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  const page = await readRecords(root, collections, "local", { collection: "customers", page: 2, search: " bakker " }, secret, http);
  expect(page).toEqual({ docs: [{ id: 7, updatedAt: "2026-12-01T10:00:00.000Z", _status: "published", email: "info@bakkerij.example", name: "Bakkerij", invoices: 14 }], total: 312, page: 2, pages: 7, drafts: true });
  const q = new URL(calls.at(-1)!.url).searchParams;
  expect(Object.fromEntries(q)).toMatchObject({ limit: "50", page: "2", depth: "0", sort: "-updatedAt", "select[email]": "true", "select[name]": "true", "where[email][like]": "bakker" });
  const lines = formatRecords((await readContent(root, collections, "local", secret, http) as any).collections[0], page, "bakker").split("\n");
  expect(lines).toEqual(['customers: 312 records matching "bakker", 51–51 (page 2 of 7), newest first. Fields: id, email, name, invoices, kind, updatedAt.', "7 · info@bakkerij.example · Bakkerij · 14 ·  · 2026-12-01", "Next: page 3."]);
  // A whole record: only the fields from the index, never others Payload sends (here a hash).
  expect(await readRecord(root, collections, "local", { collection: "customers", id: "7" }, secret, http)).not.toHaveProperty("hash");
  await expect(readRecords(root, collections, "local", { collection: "settings" }, secret, http)).rejects.toThrow("settings is een global: die heeft geen lijst");
});

it("reads five sample rows without hidden fields, never of an auth collection, only at the login's address", async () => {
  const root = project([{ kind: "production", target: "vercel", url: "https://www.example.com" }]);
  const { http, calls } = fakePayload();
  // A hidden field before the others would otherwise be a column.
  const own: Collection[] = [{ ...collections[0], fields: [collections[0].fields[0], { name: "token", type: "text", hidden: true }, ...collections[0].fields.slice(1)] }, collections[1], { slug: "users", file: "src/collections/Users.ts", fields: [{ name: "email", type: "email" }], auth: true }];
  const sample = await readSample(root, own, { id: "local", url: "http://localhost:3005" }, "customers", secret, http);
  expect(sample.docs).toEqual([{ id: 7, updatedAt: "2026-12-01T10:00:00.000Z", _status: "published", email: "info@bakkerij.example", name: "Bakkerij", invoices: 14 }]);
  expect(sample.total).toBe(312);
  const q = new URL(calls.at(-1)!.url).searchParams;
  expect(q.get("limit")).toBe("5");
  expect([...q.keys()].filter((k) => k.startsWith("select["))).toEqual(["select[email]", "select[name]", "select[invoices]", "select[kind]", "select[updatedAt]", "select[_status]"]);
  const before = calls.length;
  await expect(readSample(root, own, "local", "users", secret, http)).rejects.toThrow("login-collectie");
  await expect(readSample(root, [{ slug: "users", file: "u.ts", fields: [] }], "local", "users", secret, http)).rejects.toThrow("login-collectie");
  await expect(readSample(root, own, { id: "production", url: "https://old.example.com" }, "customers", secret, http)).rejects.toThrow("adres van Payload is gewijzigd");
  expect(calls.length).toBe(before); // nothing was asked, no login was sent
});

it("saves only changed, editable fields, and nothing after someone else saved", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  const base = "2026-12-01T10:00:00.000Z";
  await expect(saveRecord(root, collections, "local", { collection: "customers", id: "7", values: { hash: "x" }, base }, secret, http)).rejects.toThrow("kan hier niet worden bewerkt");
  await expect(saveRecord(root, collections, "local", { collection: "customers", id: "7", values: { notes: "x" }, base: "2026-11-01T00:00:00.000Z" }, secret, http)).rejects.toThrow("intussen gewijzigd");
  expect(calls.some((c) => c.method === "PATCH")).toBe(false);

  const saved = await saveRecord(root, collections, "local", { collection: "customers", id: "7", values: { notes: "Per maand", invoices: "15", name: "Bakkerij" }, base }, secret, http);
  expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: "http://localhost:3005/api/customers/7?depth=0&draft=false", body: { notes: "Per maand", invoices: 15 } });
  expect(saved).toMatchObject({ id: 7, notes: "Per maand", invoices: 15, updatedAt: "2026-12-15T10:00:00.000Z" });

  // New: a draft in a collection with drafts.
  await saveRecord(root, collections, "local", { collection: "customers", values: { name: "Studio Noord", kind: "studio" } }, secret, http);
  expect(calls.at(-1)).toMatchObject({ method: "POST", url: "http://localhost:3005/api/customers?depth=0&draft=true", body: { name: "Studio Noord", kind: "studio", _status: "draft" } });
});

it("checks each value against its field type", () => {
  const f = (type: string, options?: string[]) => ({ name: "x", type, options });
  expect(cleanValue(f("number"), "12,5")).toBe(12.5);
  expect(cleanValue(f("number"), "")).toBe(null);
  expect(() => cleanValue(f("number"), "twaalf")).toThrow("geen geldige waarde");
  expect(() => cleanValue(f("checkbox"), "true")).toThrow();
  expect(() => cleanValue(f("select", ["a"]), "b")).toThrow();
  expect(cleanValue(f("text"), "")).toBe("");
  expect(cleanValue(f("date"), "2026-12-03T11:00:00Z")).toBe("2026-12-03T11:00:00.000Z");
  expect(() => cleanValue(f("email"), { $ne: 1 })).toThrow();
});

it("picks title, columns and editable fields, and shows values in short lines", () => {
  const fields = collections[0].fields;
  expect(titleField(fields)).toBe("name");
  expect(titleField(fields, "email")).toBe("email");
  expect(titleField([{ name: "body", type: "richText" }])).toBe("id");
  expect(columnsOf(fields, "name").map((f) => f.name)).toEqual(["email", "invoices", "kind"]);
  expect(fields.filter(editable).map((f) => f.name)).toEqual(["name", "email", "invoices", "notes", "kind", "logo"]);
  expect(editable({ name: "tags", type: "select", list: true })).toBe(false);
  expect(humanize("vatNumber")).toBe("Vat number");
  expect(humanize("first_name")).toBe("First name");
  expect(cellText({ name: "a", type: "checkbox" }, false)).toBe("Nee");
  expect(cellText({ name: "a", type: "upload" }, 3)).toBe("#3");
  expect(cellText({ name: "a", type: "relationship" }, [{ relationTo: "x", value: 4 }, 5])).toBe("#4, #5");
  expect(cellText({ name: "a", type: "array" }, [{}, {}])).toBe("2 items");
  expect(cellText({ name: "a", type: "richText" }, { root: {} })).toBe("Opgemaakte tekst");
});

it("edits dates in local days without moving them", () => {
  const old = new Date(2026, 11, 3, 23, 30).toISOString(); // late in the evening, local time
  expect(dateInput(old)).toBe("2026-12-03");
  const moved = fromDateInput("2026-12-05", old)!;
  expect(dateInput(moved)).toBe("2026-12-05");
  expect(new Date(moved).getHours()).toBe(23);
  expect(new Date(fromDateInput("2026-01-02")!).getHours()).toBe(12);
  expect(fromDateInput("")).toBe(null);
  expect(dateInput("nope")).toBe("");
});

it("sends a login only to the address it was given for, and only to public hosted names", async () => {
  const root = project([
    { kind: "production", target: "vercel", url: "https://www.example.com" },
    { kind: "staging", target: "vps", url: "https://10.0.0.5" },
  ]);
  const { http, calls } = fakePayload("https://www.example.com");
  expect((await contentTargets(root)).map((t) => t.id)).toEqual(["local", "production"]); // an IP literal is no hosted Payload
  await expect(readContent(root, collections, { id: "production", url: "https://old.example.com" }, secret, http)).rejects.toThrow("adres van Payload is gewijzigd");
  expect(calls).toEqual([]);
  expect(await readContent(root, collections, { id: "production", url: "https://www.example.com" }, secret, http)).toMatchObject({ state: "ready" });
  for (const host of ["localhost", "127.0.0.1", "192.168.1.2", "intranet", "nas.local", "x.internal", "app.localhost"]) expect(publicHost(host)).toBe(false);
  expect(publicHost("cms.example.co.uk")).toBe(true);
  expect(() => payloadApi("https://192.168.1.2", "posts", secret, http, [], { hosted: true })).toThrow("Not a local dev server");
  expect(await readContent(root, collections, "production", secret, fakePayload("https://elsewhere.example").http)).toEqual({ state: "offline", url: "https://www.example.com" });
});

it("checks the server once per login for a few minutes, not on every call", async () => {
  const root = project();
  const { http, calls } = fakePayload();
  await readRecords(root, collections, "local", { collection: "customers" }, secret, http);
  await readRecord(root, collections, "local", { collection: "customers", id: "7" }, secret, http);
  expect(calls.filter((c) => c.url.endsWith("/api/access"))).toHaveLength(1); // the trust check before the first call only
});

it("refuses to save a record without updatedAt, and never edits read-only or hidden fields", async () => {
  const root = project();
  const { http } = fakePayload();
  const plain: Http = async (url, init) => {
    const r = await http(url, init);
    if (new URL(url).pathname !== "/api/customers/7" || init?.method) return r;
    const { updatedAt: _, ...doc } = (await r.json()) as Record<string, unknown>;
    return new Response(JSON.stringify(doc), { status: 200 });
  };
  await expect(saveRecord(root, collections, "local", { collection: "customers", id: "7", values: { notes: "x" } }, secret, plain)).rejects.toThrow("geen wijzigingstijd");
  const locked: Collection[] = [{ slug: "customers", file: "x.ts", fields: [{ name: "code", type: "text", readOnly: true }, { name: "token", type: "text", hidden: true }, { name: "name", type: "text" }] }, collections[1]];
  await expect(saveRecord(root, locked, "local", { collection: "customers", id: "7", values: { code: "A" }, base: "2026-12-01T10:00:00.000Z" }, secret, http)).rejects.toThrow("kan hier niet worden bewerkt");
  const content = await readContent(root, locked, "local", secret, http);
  if (content.state !== "ready") throw new Error(content.state);
  expect(content.collections[0].fields.map((f) => f.name)).toEqual(["code", "name"]); // hidden fields are not shown at all
});

it("finds the live Payload on the project's domains without a login, and connects it on a click", async () => {
  const root = project();
  const config = (value: unknown) => writeFileSync(join(root, ".rigora", "config.json"), JSON.stringify(value));
  config({ domains: ["other.example", "example.com", "intern.local"], environments: [{ kind: "production", target: "vps", branch: "live" }], findability: { keywords: { "https://example.com": { "/": "bakker" } } } });
  const asked: string[] = [];
  const web = (access: Record<string, unknown>, to = "https://www.example.com/api/access"): Http => async (url, init) => {
    asked.push(`${url} ${JSON.stringify(init?.headers)}`);
    if (url === "https://example.com/api/access") return new Response(null, { status: 308, headers: { location: to } });
    if (url === "https://www.example.com/api/access") return new Response(JSON.stringify({ collections: access }), { status: 200 });
    return new Response("<html>", { status: 200 }); // a site without Payload
  };
  const both = { customers: {}, pages: {}, users: {} };
  // A collection closed to visitors is left out of /api/access; it answers 403 itself, an unknown one 404.
  const closed = (status: number): Http => async (url, init) => (new URL(url).pathname === "/api/customers" ? new Response(JSON.stringify({ errors: [{ message: "x" }] }), { status }) : web({ pages: {}, users: {} })(url, init));
  expect(await findLive(root, collections, closed(403))).toBe("https://www.example.com");
  expect(await findLive(root, collections, closed(404))).toBeUndefined();
  expect(await findLive(root, collections, web(both))).toBe("https://www.example.com");
  expect(asked.some((c) => /Authorization|intern\.local/.test(c))).toBe(false); // no login, no local-network name
  expect(await findLive(root, collections, web({ customers: {} }))).toBeUndefined(); // another Payload
  expect(await findLive(root, collections, web(both, "https://evil.example/api/access"))).toBeUndefined(); // a redirect to another domain
  expect(await findLive(root, [collections[2]], web(both))).toBeUndefined(); // only globals

  await expect(linkLive(root, collections, "https://evil.example", web(both))).rejects.toThrow("niet meer gevonden");
  expect(await linkLive(root, collections, "https://www.example.com", web(both))).toEqual([
    { id: "local", url: "http://localhost:3005" },
    { id: "production", url: "https://www.example.com" },
  ]);
  const saved = JSON.parse(readFileSync(join(root, ".rigora", "config.json"), "utf8"));
  expect(saved.findability.keywords["https://www.example.com"]).toEqual({ "/": "bakker" }); // Vindbaarheid keeps its keywords
  expect(saved.environments).toEqual([{ kind: "production", target: "vps", branch: "live", url: "https://www.example.com" }]);
  asked.length = 0;
  expect(await findLive(root, collections, web(both))).toBeUndefined(); // connected: nothing is asked any more
  expect(asked).toEqual([]);
});
