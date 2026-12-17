import type { Http } from "@rigora/adapters";
import type { Collection } from "@rigora/protocol";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { deleteRecord, duplicateRecord, readRecords, readVersions, restoreRecordVersion } from "./content.ts";

// Plan 0060: sorting and filters, Dupliceren, Verwijderen, Versies and Terugzetten.
const collections: Collection[] = [
  {
    slug: "projects",
    file: "src/collections/Projects.ts",
    drafts: true,
    fields: [
      { name: "title", type: "text" },
      { name: "kind", type: "select", options: ["site", "shop"] },
      { name: "secret", type: "json" },
    ],
  },
  { slug: "users", file: "src/collections/Users.ts", auth: true, fields: [{ name: "email", type: "email" }] },
];
const secret = { email: "jij@example.com", password: "goed" };
const at = "2026-12-01T10:00:00.000Z";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "rigora-manage-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3007" } }));
  const calls: { method: string; url: URL; body?: any }[] = [];
  const http: Http = async (url, init) => {
    const u = new URL(url);
    calls.push({ method: init?.method ?? "GET", url: u, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    if (u.pathname === "/api/access") return json({ collections: { projects: { fields: true }, users: { fields: true } } });
    if (u.pathname === "/api/users/login") return json({ token: "jwt" });
    if (u.pathname === "/api/projects/versions") return json({ docs: [{ id: "v2", updatedAt: at, latest: true, version: { _status: "draft" } }, { id: "v1", updatedAt: "2026-11-01T10:00:00.000Z", version: { _status: "published" } }] });
    if (u.pathname === "/api/projects/versions/v1") return json({ id: 1, title: "Oud", message: "Restored" });
    if (u.pathname === "/api/projects/1/duplicate") return json({ doc: { id: 2, title: "Bakkerij - Copy", _status: "draft", updatedAt: at }, message: "ok" });
    if (u.pathname === "/api/projects/1" && init?.method === "DELETE") return json({ doc: { id: 1 }, message: "ok" });
    if (u.pathname === "/api/projects/1") return json({ id: 1, title: "Bakkerij", _status: "published", updatedAt: at });
    if (u.pathname === "/api/projects") return json({ docs: [], totalDocs: 0, totalPages: 1, page: 1 });
    return json({ errors: [{ message: "Not Found" }] }, 404);
  };
  return { root, http, calls };
}

it("sorts and filters only on shown columns and known values", async () => {
  const { root, http, calls } = setup();
  await readRecords(root, collections, "local", { collection: "projects", sort: "-kind", equals: { kind: "shop", _status: "draft", secret: "x" } }, secret, http);
  const q = calls.at(-1)!.url.searchParams;
  expect(q.get("sort")).toBe("-kind");
  expect(q.get("where[kind][equals]")).toBe("shop");
  expect(q.get("where[_status][equals]")).toBe("draft");
  expect(q.has("where[secret][equals]")).toBe(false);
  await readRecords(root, collections, "local", { collection: "projects", equals: { kind: "other" } }, secret, http);
  expect(calls.at(-1)!.url.searchParams.has("where[kind][equals]")).toBe(false); // not one of the options
  await readRecords(root, collections, "local", { collection: "projects", sort: "secret", equals: { _status: "gone" } }, secret, http);
  expect(calls.at(-1)!.url.searchParams.get("sort")).not.toBe("secret");
  expect(calls.at(-1)!.url.searchParams.has("where[_status][equals]")).toBe(false);
});

it("lists versions and restores one as a draft, only when the record is as shown", async () => {
  const { root, http, calls } = setup();
  expect(await readVersions(root, collections, "local", { collection: "projects", id: "1" }, secret, http)).toEqual([
    { id: "v2", updatedAt: at, status: "draft", latest: true },
    { id: "v1", updatedAt: "2026-11-01T10:00:00.000Z", status: "published" },
  ]);
  expect(calls.at(-1)!.url.searchParams.get("where[parent][equals]")).toBe("1");
  await restoreRecordVersion(root, collections, "local", { collection: "projects", id: "1", version: "v1", base: at }, secret, http);
  const post = calls.find((c) => c.method === "POST" && c.url.pathname === "/api/projects/versions/v1")!;
  expect(post.url.searchParams.get("draft")).toBe("true");
  await expect(restoreRecordVersion(root, collections, "local", { collection: "projects", id: "1", version: "v1", base: "2026-01-01" }, secret, http)).rejects.toThrow("intussen gewijzigd");
  await expect(restoreRecordVersion(root, collections, "local", { collection: "projects", id: "1", version: "v9", base: at }, secret, http)).rejects.toThrow("hoort niet bij");
});

it("restores a global with drafts as a new draft, not through Payload's restore (that overwrites the live one)", async () => {
  const { root, http: base, calls } = setup();
  const g: Collection[] = [...collections, { slug: "header", file: "src/globals/Header.ts", global: true, drafts: true, fields: [{ name: "tagline", type: "text" }] }];
  const http: Http = async (url, init) => {
    const u = new URL(url);
    const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
    if (u.pathname === "/api/globals/header/versions") return json({ docs: [{ id: "h1", updatedAt: "2026-11-01T10:00:00.000Z", version: { tagline: "Oud", _status: "published", globalType: "header", updatedAt: "x" } }] });
    if (u.pathname === "/api/globals/header" && init?.method === "POST") return (calls.push({ method: "POST", url: u, body: JSON.parse(String(init.body)) }), json({ result: { tagline: "Oud", _status: "draft", updatedAt: at } }));
    if (u.pathname === "/api/globals/header") return json({ tagline: "Nu", _status: "published", updatedAt: at });
    return base(url, init);
  };
  await restoreRecordVersion(root, g, "local", { collection: "header", id: "header", version: "h1", base: at }, secret, http);
  const post = calls.find((c) => c.method === "POST" && c.url.pathname === "/api/globals/header")!;
  expect(post.url.searchParams.get("draft")).toBe("true");
  expect(post.body).toEqual({ tagline: "Oud" });
  expect(calls.some((c) => c.url.pathname.startsWith("/api/globals/header/versions/"))).toBe(false);
});

it("duplicates as a draft and deletes only what was shown, never an account", async () => {
  const { root, http, calls } = setup();
  expect((await duplicateRecord(root, collections, "local", { collection: "projects", id: "1" }, secret, http)).id).toBe(2);
  expect(calls.find((c) => c.url.pathname === "/api/projects/1/duplicate")!.body).toEqual({ _status: "draft" });
  await expect(deleteRecord(root, collections, "local", { collection: "projects", id: "1", base: "2026-01-01" }, secret, http)).rejects.toThrow("intussen gewijzigd");
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  await deleteRecord(root, collections, "local", { collection: "projects", id: "1", base: at }, secret, http);
  expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
  await expect(deleteRecord(root, collections, "local", { collection: "users", id: "1", base: at }, secret, http)).rejects.toThrow("Accounts");
});
