import { apexOf, devUrl, missingCollections, publicHost, targetFromFiles, type Http } from "@rigora/adapters";
import { updateConfig } from "@rigora/core";
import type { Collection, ContentTarget } from "@rigora/protocol";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sitesOf } from "./findability.ts";
import { addEnvironment, readEnvironments } from "./hosting.ts";

// Where the Content, Blog and Database screens reach the project's Payload (decisions 0036 and 0081): the dev server,
// or production and staging at their https address from Hosting.

// The dev server first, then production and staging when Hosting has an https address with a public name for them.
export async function contentTargets(root: string): Promise<{ id: ContentTarget; url: string }[]> {
  const local = devUrl(await readFile(join(root, "package.json"), "utf8").catch(() => "{}"));
  const out: { id: ContentTarget; url: string }[] = [{ id: "local", url: local }];
  for (const kind of ["production", "staging"] as const) {
    const e = (await readEnvironments(root).catch(() => [])).find((x) => x.kind === kind && x.url && isPublic(x.url));
    if (e) out.push({ id: kind, url: new URL(e.url!).origin });
  }
  return out;
}
const isPublic = (url: string) => /^https:\/\//.test(url) && URL.canParse(url) && publicHost(new URL(url).hostname);

// Where a call goes: a target, and from the screen also the address its login belongs to. When the address in
// package.json or Hosting changed since, the login is not sent (it was given for the old address).
export type ContentWhere = ContentTarget | { id: ContentTarget; url: string };

export async function placeOf(root: string, where: ContentWhere): Promise<{ url: string; hosted: boolean }> {
  const target = typeof where === "string" ? where : where.id;
  const t = (await contentTargets(root)).find((x) => x.id === target);
  if (!t) throw new Error(`Geen ${target === "production" ? "productie" : "staging"}-adres met https in Hosting`);
  if (typeof where === "object" && where.url !== t.url) throw new Error("Het adres van Payload is gewijzigd; log opnieuw in");
  return { url: t.url, hosted: target !== "local" };
}

export const payloadCollections = (collections: Collection[]) => collections.filter((c) => !c.global);

// The project's live Payload when Hosting has no production address yet: the first domain from Domeinen whose
// Payload has every collection of the project. Asked without a login.
export async function findLive(root: string, collections: Collection[], http: Http = fetch): Promise<string | undefined> {
  const slugs = payloadCollections(collections).map((c) => c.slug);
  const { production, domains } = await sitesOf(root);
  if (!slugs.length || production) return undefined;
  const ask = async (site: string, retry = true): Promise<string | undefined> => {
    const get = (path: string) => http(`${site}/api${path}`, { headers: { Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(10_000) });
    const r = await get("/access");
    const to = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && to && retry) {
      // example.com → www.example.com, once and only within the same domain
      await r.body?.cancel().catch(() => {});
      const next = URL.canParse(to, site) ? new URL(to, site) : undefined;
      return next && isPublic(next.href) && apexOf(next.hostname) === apexOf(new URL(site).hostname) ? ask(next.origin, false) : undefined;
    }
    return (await missingCollections(get, r.ok ? await r.json() : undefined, slugs)).length ? undefined : site;
  };
  const found = await Promise.all(domains.filter(isPublic).map((d) => ask(d).catch(() => undefined)));
  return found.find(Boolean);
}

// Koppel live site: the found address becomes production in Hosting; its host and branch there stay.
export async function linkLive(root: string, collections: Collection[], url: string, http?: Http) {
  if (!url || (await findLive(root, collections, http)) !== url) throw new Error("Op dit adres is de Payload van dit project niet meer gevonden");
  const old = (await readEnvironments(root)).find((e) => e.kind === "production");
  const same = (await sitesOf(root)).domains.filter((d) => apexOf(new URL(d).hostname) === apexOf(new URL(url).hostname));
  await addEnvironment(root, { ...(old ?? { kind: "production", target: targetFromFiles(root) ?? "other" }), url });
  // Vindbaarheid now reads this address: what was kept for example.com goes along to www.example.com.
  await updateConfig(root, "findability", (f: any) => {
    const along = (all: any) => {
      const from = all?.[url] ? undefined : same.find((d) => all?.[d]);
      return from ? { ...all, [url]: all[from] } : all;
    };
    return f && typeof f === "object" ? { ...f, ...(f.keywords ? { keywords: along(f.keywords) } : {}), ...(f.questions ? { questions: along(f.questions) } : {}) } : f;
  });
  return contentTargets(root);
}
