import type { Http } from "@rigora/adapters";
import type { Collection, Field } from "@rigora/protocol";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { formatContent, formatDoc, readContent, readRecord, saveRecord } from "./content.ts";
import { pathLabel, problems } from "./contentFields.ts";

// Plan 0059: globals, a check before Opslaan, Publiceren and Offline halen, Payload's refusals in Dutch.
const gallery: Field = { name: "gallery", type: "array", label: "Galerij", maxRows: 2, fields: [{ name: "image", type: "upload", relationTo: ["media"], required: true, label: "Foto" }] };
const collections: Collection[] = [
  {
    slug: "projects",
    file: "src/collections/Projects.ts",
    fields: [{ name: "title", type: "text", required: true, maxLength: 20 }, { name: "slug", type: "text", required: true, filled: true }, gallery],
  },
  { slug: "notes", file: "src/collections/Notes.ts", fields: [{ name: "title", type: "text" }] },
  { slug: "settings", file: "src/globals/Settings.ts", global: true, fields: [{ name: "phone", type: "text" }, { name: "year", type: "number", min: 2000, max: 2100 }] },
];

function setup() {
  const root = mkdtempSync(join(tmpdir(), "rigora-publish-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { dev: "next dev -p 3007" } }));
  mkdirSync(join(root, "src", "globals"), { recursive: true });
  writeFileSync(join(root, "src", "globals", "Settings.ts"), `export const Settings = { slug: "settings", label: "Site-instellingen", fields: [] };\n`);
  const calls: { method: string; url: string; body?: any }[] = [];
  let settings: Record<string, unknown> = { phone: "010", year: 2020, updatedAt: "2026-12-01T10:00:00.000Z" };
  let project: Record<string, unknown> = { id: 1, title: "Bakkerij", slug: "bakkerij", gallery: [], _status: "draft", updatedAt: "2026-12-01T10:00:00.000Z" };
  const http: Http = async (url, init) => {
    const sent = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", url, body: sent });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    const u = new URL(url);
    if (u.pathname === "/api/access") return json(200, { collections: { projects: { fields: true }, notes: { fields: true } } });
    if (u.pathname === "/api/users/login") return json(200, { token: "jwt" });
    if (u.pathname === "/api/globals/settings" && init?.method === "POST") return json(200, { message: "ok", result: (settings = { ...settings, ...sent, updatedAt: "2026-12-02T10:00:00.000Z" }) });
    if (u.pathname === "/api/globals/settings") return json(200, settings);
    if (u.pathname === "/api/projects/1" && init?.method === "PATCH") {
      if (Array.isArray(sent.gallery) && sent.gallery.some((r: any) => !r.image))
        return json(400, { errors: [{ name: "ValidationError", message: "The following field is invalid: Galerij 1 > Foto", data: { collection: "projects", errors: [{ path: "gallery.0.image", message: "This field is required." }] } }] });
      return json(200, { doc: (project = { ...project, ...sent, updatedAt: "2026-12-02T10:00:00.000Z" }) });
    }
    if (u.pathname === "/api/projects/1") return json(200, project);
    if (u.pathname === "/api/notes/4") return json(200, { id: 4, title: "Zonder concepten", updatedAt: "2026-12-01T10:00:00.000Z" });
    if (/^\/api\/(projects|notes)$/.test(u.pathname)) return json(200, { docs: [], totalDocs: 1, totalPages: 1, page: 1 });
    return json(404, { errors: [{ message: "Not Found" }] });
  };
  return { root, http, calls };
}
const secret = { email: "jij@example.com", password: "goed" };

it("checks before a save what Payload would refuse, with the field's own labels", () => {
  const [p] = collections;
  expect(problems(p.fields, { title: "", slug: "", gallery: [] })).toEqual([{ path: "title", message: "verplicht" }]); // slug: Payload fills it
  expect(problems(p.fields, { title: "Een titel die veel te lang is", gallery: [{ image: 5 }, { image: null }, { image: 6 }] })).toEqual([
    { path: "title", message: "hoogstens 20 tekens (nu 29)" },
    { path: "gallery", message: "hoogstens 2 rijen" },
    { path: "gallery.1.image", message: "verplicht" },
  ]);
  expect(problems(collections[2].fields, { phone: "", year: "1999" })).toEqual([{ path: "year", message: "minstens 2000" }]);
  expect(problems([{ name: "mail", type: "email" }], { mail: "geen-adres" })).toEqual([{ path: "mail", message: "geen geldig e-mailadres" }]);
  expect(problems([{ name: "info", type: "group", fields: [{ name: "hours", type: "text", required: true }] }], { info: {} })).toEqual([{ path: "info.hours", message: "verplicht" }]);
  expect(problems([{ name: "legacy", type: "json", required: true }], {})).toEqual([]); // not editable here: not checked
  expect(pathLabel(p.fields, "gallery.1.image")).toBe("Galerij 2 › Foto");
  expect(problems([{ name: "url", type: "text", required: true, filled: true }], { url: "" })).toEqual([]); // admin.condition: Payload may skip it
  expect(problems(p.fields, { gallery: [] })).toEqual([]); // a stored record: title was not returned, so Payload keeps it
  expect(problems([{ name: "price", type: "number", min: 1 }], { price: "1,5" })).toEqual([]);
});

it("shows a global as one document and saves it with Payload's POST", async () => {
  const { root, http, calls } = setup();
  const content = await readContent(root, collections, "local", secret, http);
  if (content.state !== "ready") throw new Error(content.state);
  const g = content.collections.find((c) => c.slug === "settings")!;
  expect([g.global, g.label, g.count]).toEqual([true, "Site-instellingen", undefined]);
  expect(formatContent(content)).toContain("settings  global");

  const doc = await readRecord(root, collections, "local", { collection: "settings", id: "settings" }, secret, http);
  expect(doc).toEqual({ id: "settings", phone: "010", year: 2020, updatedAt: "2026-12-01T10:00:00.000Z" });
  expect(new URL(calls.at(-1)!.url).search).toBe("?depth=0&draft=true");
  expect(formatDoc(g, doc).split("\n")).toEqual(["settings (global), updatedAt 2026-12-01T10:00:00.000Z.", 'phone: "010"', "year: 2020"]);

  const saved = await saveRecord(root, collections, "local", { collection: "settings", id: "settings", base: doc.updatedAt, values: { phone: "020", year: 2020 } }, secret, http);
  const post = calls.at(-1)!;
  expect([post.method, new URL(post.url).pathname, post.body]).toEqual(["POST", "/api/globals/settings", { phone: "020" }]); // only what changed
  expect(saved.phone).toBe("020");
  await expect(saveRecord(root, collections, "local", { collection: "settings", id: "settings", base: doc.updatedAt, values: { phone: "030" } }, secret, http)).rejects.toThrow("intussen gewijzigd");
});

it("publishes with what is typed, takes a record offline with only its status, and refuses both without drafts", async () => {
  const { root, http, calls } = setup();
  const base = "2026-12-01T10:00:00.000Z";
  const live = await saveRecord(root, collections, "local", { collection: "projects", id: "1", base, values: { title: "Bakkerij Noord" }, publish: "publish" }, secret, http);
  const sent = calls.at(-1)!;
  expect([sent.method, new URL(sent.url).searchParams.get("draft"), sent.body]).toEqual(["PATCH", "false", { title: "Bakkerij Noord", _status: "published" }]);
  expect(live._status).toBe("published");

  await saveRecord(root, collections, "local", { collection: "projects", id: "1", base: live.updatedAt, values: { title: "Niet mee" }, publish: "unpublish" }, secret, http);
  expect(calls.at(-1)!.body).toEqual({ _status: "draft" }); // a typed change does not go along
  expect(new URL(calls.at(-1)!.url).searchParams.get("unpublishAllLocales")).toBe("true"); // as Payload's Unpublish: no validation

  await expect(saveRecord(root, collections, "local", { collection: "notes", id: "4", base, values: {}, publish: "publish" }, secret, http)).rejects.toThrow("heeft geen concepten");
});

it("saves a global that was never saved, which has no updatedAt yet", async () => {
  const { root, http, calls } = setup();
  const fresh: Http = async (url, init) => (new URL(url).pathname === "/api/globals/settings" && !init?.method ? new Response(JSON.stringify({ phone: null }), { headers: { "Content-Type": "application/json" } }) : http(url, init));
  await saveRecord(root, collections, "local", { collection: "settings", id: "settings", values: { phone: "010" } }, secret, fresh);
  expect(calls.at(-1)!.method).toBe("POST");
  await expect(saveRecord(root, collections, "local", { collection: "projects", id: "1", values: { title: "x" } }, secret, http)).rejects.toThrow("intussen gewijzigd");
});

it("says what Payload refused per field, in Dutch with the field's labels", async () => {
  const { root, http } = setup();
  await expect(saveRecord(root, collections, "local", { collection: "projects", id: "1", base: "2026-12-01T10:00:00.000Z", values: { gallery: [{ image: null }] } }, secret, http)).rejects.toThrow("Payload weigerde: Galerij 1 › Foto: verplicht");
});
