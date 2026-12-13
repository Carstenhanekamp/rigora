import { describe, expect, it } from "vitest";
import { apexOf, checkDomain, domainOf, type Net } from "./domains.ts";

const now = Date.parse("2026-12-13T12:00:00Z");
const day = 86_400_000;

// Recorded answers for a shop on Vercel with DNS at Cloudflare, mail without DMARC, registration ending soon.
function net(over: Partial<Net> = {}): Net {
  const txt: Record<string, string[]> = {
    "shop.nl": ["v=spf1 include:_spf.google.com ~all", "google-site-verification=x"],
    "google._domainkey.shop.nl": ["v=DKIM1; k=rsa; p=MIIB"],
  };
  return {
    cname: async (n) => (n === "www.shop.nl" ? ["cname.vercel-dns.com."] : []),
    a: async (n) => (n === "shop.nl" ? ["76.76.21.21"] : []),
    aaaa: async () => [],
    mx: async () => ["aspmx.l.google.com"],
    txt: async (n) => txt[n] ?? [],
    ns: async () => ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"],
    cert: async () => ({ validTo: now + 71 * day, issuer: "Let's Encrypt" }),
    rdap: async () => ({
      status: 200,
      json: {
        events: [{ eventAction: "expiration", eventDate: new Date(now + 14 * day).toISOString() }],
        entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["version", {}, "text", "4.0"], ["fn", {}, "text", "TransIP B.V."]]] }],
      },
    }),
    ...over,
  };
}

describe("domains", () => {
  it("checks DNS, SSL, registration and mail, and gives the record to add", async () => {
    const d = await checkDomain("shop.nl", net(), now);
    expect(d.dns).toMatchObject({ state: "ok", type: "A", target: "Vercel" });
    expect(d.ssl).toMatchObject({ state: "ok", issuer: "Let's Encrypt" });
    expect(d.registration).toMatchObject({ state: "warning", registrar: "TransIP B.V." });
    expect(d.mail).toEqual({ state: "error", spf: true, dkim: true, dmarc: false });
    expect(d.provider).toEqual({ name: "Cloudflare", url: "https://dash.cloudflare.com" });
    expect(d.fixes).toEqual([{ title: "DMARC ontbreekt", record: { type: "TXT", name: "_dmarc", value: "v=DMARC1; p=none; rua=mailto:dmarc@shop.nl" } }]);
  });

  it("checks only DNS and SSL for a subdomain, and names what is wrong", async () => {
    const www = await checkDomain("www.shop.nl", net(), now);
    expect(www).toMatchObject({ apex: "shop.nl", dns: { type: "CNAME", target: "Vercel" }, registration: { state: "none" }, mail: { state: "none" } });
    const expired = await checkDomain("www.shop.nl", net({ cert: async () => ({ validTo: now - day, error: "CERT_HAS_EXPIRED" }) }), now);
    expect(expired.ssl).toMatchObject({ state: "error", error: "Certificaat verlopen" });
    const missing = await checkDomain("old.shop.nl", net(), now);
    expect(missing).toMatchObject({ dns: { state: "error", error: "Geen A- of CNAME-record" }, ssl: { state: "none" } });
    const offline = await checkDomain("shop.nl", net({ cname: async () => Promise.reject(Object.assign(new Error("x"), { code: "ETIMEOUT" })) }), now);
    expect(offline.dns).toMatchObject({ state: "error", error: "Geen antwoord" });
  });

  it("reads what a user types", () => {
    expect(domainOf("https://Shop.nl/pagina?x=1")).toBe("shop.nl");
    expect(domainOf("www.shop.nl.")).toBe("www.shop.nl");
    expect(domainOf("bücher.de")).toBe("xn--bcher-kva.de");
    expect(domainOf("localhost")).toBeUndefined();
    expect(domainOf("not a domain")).toBeUndefined();
    expect(apexOf("www.shop.co.uk")).toBe("shop.co.uk");
  });
});
