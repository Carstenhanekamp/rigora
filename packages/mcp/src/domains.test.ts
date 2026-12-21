import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildIssues } from "@rigora/core";
import type { Net } from "@rigora/adapters";
import { expect, it } from "vitest";
import { formatDomains, isStale, readDomains, refreshDomains, setDomain } from "./domains.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-dom-cache-"));
const now = Date.now();
const day = 86_400_000;
const net = (over: Partial<Net> = {}): Net => ({
  cname: async () => [],
  a: async (n) => (n.startsWith("gone.") ? [] : ["76.76.21.21"]),
  aaaa: async () => [],
  mx: async () => ["aspmx.l.google.com"],
  txt: async () => [],
  ns: async () => ["ns1.transip.net"],
  cert: async () => ({ validTo: now + 10 * day + 3_600_000 }),
  rdap: async () => ({ status: 429 }),
  ...over,
});

it("keeps domains in config.json and results on this computer, and answers in short lines", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-dom-"));
  await setDomain(root, "https://Shop.nl/winkel", true);
  await setDomain(root, "gone.shop.nl", true);
  // By hand in config.json: cleaned, invalid ones left out.
  const { updateConfig } = await import("@rigora/core");
  await updateConfig(root, "domains", (v) => [...(v as string[]), "Shop.nl.", "geen domein", 42]);
  expect((await readDomains(root)).names).toEqual(["shop.nl", "gone.shop.nl"]);
  await expect(setDomain(root, "geen domein", true)).rejects.toThrow("not a domain name");
  expect(JSON.parse(readFileSync(join(root, ".rigora", "config.json"), "utf8")).domains.slice(0, 2)).toEqual(["shop.nl", "gone.shop.nl"]);
  expect(isStale(await readDomains(root))).toBe(true);

  const o = await refreshDomains(root, undefined, net());
  expect(o.checks.map((c) => c.name)).toEqual(["shop.nl", "gone.shop.nl"]);
  expect(o.checks[0].registration).toEqual({ state: "none", error: "Registry gave no answer (429)" });
  expect(isStale(o)).toBe(false);
  expect(buildIssues([], null, o.checks).map((i) => i.title)).toEqual([
    "gone.shop.nl: No A or CNAME record", // a site that is down comes before mail
    "SPF and DMARC missing on shop.nl",
    "SSL certificate of shop.nl expires in 10 days",
    "DKIM not found on shop.nl",
  ]);
  const text = formatDomains(o, now);
  expect(text).toContain("shop.nl       A → Vercel  ·  SSL 10d");
  expect(o.checks[0].fixes.map((f) => f.record.value)).toContain("v=spf1 include:_spf.google.com ~all");
  expect(text).toContain('shop.nl  TXT _dmarc  "v=DMARC1; p=none; rua=mailto:dmarc@shop.nl"  (DMARC missing; DNS at TransIP)');

  // Offline: an error, and the last results stay.
  const offline = Object.assign(new Error("x"), { code: "ETIMEOUT" });
  await expect(refreshDomains(root, undefined, net({ a: async () => Promise.reject(offline) }))).rejects.toThrow("offline");
  expect((await readDomains(root)).checks).toHaveLength(2);
  // Dead name servers on the domain itself, while the internet works: the domain's own error.
  const dead = await refreshDomains(root, undefined, net({ a: async (n) => (n === "example.com" ? ["93.184.215.14"] : Promise.reject(offline)) }));
  expect(dead.checks[0].dns).toMatchObject({ state: "error", error: "No answer" });

  await setDomain(root, "gone.shop.nl", false);
  expect((await readDomains(root)).checks.map((c) => c.name)).toEqual(["shop.nl"]);
  expect(formatDomains({ names: [], checks: [] })).toContain("No domains yet");
});
