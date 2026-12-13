import type { CheckState, DomainCheck } from "@rigora/protocol";
import { Resolver } from "node:dns/promises";
import { connect } from "node:tls";

// Domeinen (project document 4.6): DNS, SSL, registration (RDAP) and mail. Only reads; nothing here changes DNS.

export interface Net {
  cname(name: string): Promise<string[]>;
  a(name: string): Promise<string[]>;
  aaaa(name: string): Promise<string[]>;
  mx(name: string): Promise<string[]>;
  txt(name: string): Promise<string[]>; // each record joined
  ns(name: string): Promise<string[]>;
  cert(name: string): Promise<{ validTo: number; issuer?: string; error?: string }>;
  rdap(apex: string): Promise<{ status: number; json?: any } | undefined>; // undefined: the TLD has no RDAP
}

const DAY = 86_400_000;
export const NO_RECORD = "Geen A- of CNAME-record";

// "No such record" is an empty list; anything else (offline, a timeout) is an error.
const none = (e: any) => (e?.code === "ENODATA" || e?.code === "ENOTFOUND" ? [] : Promise.reject(e));

export function liveNet(): Net {
  const dns = new Resolver({ timeout: 5000, tries: 2 });
  let bootstrap: Promise<[string[], string[]][]> | undefined;
  const services = () =>
    (bootstrap ??= fetch("https://data.iana.org/rdap/dns.json", { signal: AbortSignal.timeout(10_000) })
      .then((r) => r.json())
      .then((j: any) => j.services)
      .catch((e) => ((bootstrap = undefined), Promise.reject(e))));
  return {
    cname: (n) => dns.resolveCname(n).catch(none),
    a: (n) => dns.resolve4(n).catch(none),
    aaaa: (n) => dns.resolve6(n).catch(none),
    mx: (n) => dns.resolveMx(n).then((l) => l.map((m) => m.exchange).filter((e) => e && e !== "."), none), // a null MX (RFC 7505): no mail
    txt: (n) => dns.resolveTxt(n).then((l) => l.map((parts) => parts.join("")), none),
    ns: (n) => dns.resolveNs(n).catch(none),
    cert: (name) =>
      new Promise((resolve, reject) => {
        // Not rejecting lets an expired or wrong certificate be read and named; nothing is sent over this connection.
        const socket = connect({ host: name, port: 443, servername: name, rejectUnauthorized: false, timeout: 8000 }, () => {
          const c = socket.getPeerCertificate();
          const error = socket.authorized ? undefined : String(socket.authorizationError);
          socket.destroy();
          resolve({ validTo: Date.parse(c.valid_to), issuer: [c.issuer?.O].flat()[0], error });
        });
        socket.on("timeout", () => (socket.destroy(), reject(new Error("Geen antwoord op poort 443"))));
        socket.on("error", reject);
      }),
    rdap: async (apex) => {
      const tld = apex.split(".").pop()!;
      const base = (await services()).find(([tlds]: [string[], string[]]) => tlds.includes(tld))?.[1].find((u: string) => u.startsWith("https:"));
      if (!base) return undefined;
      const r = await fetch(`${base.replace(/\/?$/, "/")}domain/${apex}`, { headers: { accept: "application/rdap+json" }, signal: AbortSignal.timeout(10_000) });
      if (!r.ok) await r.body?.cancel(); // free the connection
      return { status: r.status, json: r.ok ? await r.json() : undefined };
    },
  };
}

// shortcut: a short list of two-level suffixes instead of the Public Suffix List; add one when a user needs it.
const twoLevel = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.nz", "co.za", "com.br", "co.jp", "com.tr", "com.mx", "co.in"]);
export function apexOf(name: string): string {
  const parts = name.split(".");
  return parts.slice(twoLevel.has(parts.slice(-2).join(".")) ? -3 : -2).join(".");
}

// What a user typed (a URL, a name with a port or a trailing dot) as a host name, or undefined.
export function domainOf(input: string): string | undefined {
  try {
    const host = new URL(/^[a-z]+:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`).hostname.replace(/\.$/, "");
    return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(xn--[a-z0-9-]+|[a-z]{2,63})$/.test(host) ? host : undefined;
  } catch {
    return undefined;
  }
}

const clean = (v: string) => v.toLowerCase().replace(/\.$/, "");
const cloudflareIp = (ip: string) => /^(104\.(1[6-9]|2[0-3])|172\.(6[4-9]|7[01])|188\.114\.(9[6-9]|1[01][0-9])|162\.15[89])\./.test(ip);
export function targetOf(values: string[]): string | undefined {
  const v = values.map(clean);
  const any = (test: (x: string) => boolean) => v.some(test);
  if (any((x) => x.endsWith("vercel-dns.com") || x.endsWith(".vercel.app") || x === "76.76.21.21")) return "Vercel";
  if (any((x) => x.endsWith(".cfargotunnel.com"))) return "Cloudflare Tunnel";
  if (any((x) => x.endsWith(".netlify.app") || x === "75.2.60.5")) return "Netlify";
  if (any((x) => x.endsWith(".github.io") || /^185\.199\.1(08|09|10|11)\./.test(x))) return "GitHub Pages";
  if (any((x) => x.endsWith(".amplifyapp.com") || x.endsWith(".cloudfront.net"))) return "AWS";
  if (any(cloudflareIp)) return "Cloudflare"; // proxied: the host behind it is hidden
  return undefined;
}

const providers: [RegExp, string, string?][] = [
  [/\.ns\.cloudflare\.com$/, "Cloudflare", "https://dash.cloudflare.com"],
  [/vercel-dns\.com$/, "Vercel", "https://vercel.com/dashboard/domains"],
  [/transip\.(net|nl|eu)$/, "TransIP", "https://www.transip.nl/cp/"],
  [/awsdns/, "Route 53", "https://console.aws.amazon.com/route53/v2/hostedzones"],
  [/domaincontrol\.com$/, "GoDaddy", "https://dcc.godaddy.com/control/portfolio"],
  [/registrar-servers\.com$/, "Namecheap", "https://ap.www.namecheap.com/domains/list/"],
  [/digitalocean\.com$/, "DigitalOcean", "https://cloud.digitalocean.com/networking/domains"],
  [/googledomains\.com$/, "Google Cloud DNS", "https://console.cloud.google.com/net-services/dns"],
  [/netlify/, "Netlify", "https://app.netlify.com"],
  [/hostnet\.nl$/, "Hostnet"],
  [/versio\.(nl|eu)$/, "Versio"],
];
export function providerOf(ns: string[]): DomainCheck["provider"] {
  if (!ns.length) return undefined;
  const host = clean(ns[0]);
  for (const [test, name, url] of providers) if (test.test(host)) return { name, url };
  return { name: apexOf(host) };
}

// The SPF record of the mail host the MX points to. Unknown hosts get none: a guess could send good mail to spam.
export function spfFor(mx: string[]): string | undefined {
  const hosts = mx.map(clean);
  if (hosts.some((h) => h.endsWith("google.com") || h.endsWith("googlemail.com"))) return "v=spf1 include:_spf.google.com ~all";
  if (hosts.some((h) => h.endsWith("mail.protection.outlook.com"))) return "v=spf1 include:spf.protection.outlook.com -all";
  if (hosts.some((h) => h.endsWith("zoho.eu"))) return "v=spf1 include:zoho.eu ~all";
  if (hosts.some((h) => h.endsWith("zoho.com"))) return "v=spf1 include:zoho.com ~all";
  if (hosts.some((h) => h.endsWith("protonmail.ch"))) return "v=spf1 include:_spf.protonmail.ch ~all";
  return undefined;
}

const DKIM_SELECTORS = ["google", "selector1", "selector2", "default", "k1", "k2", "s1", "s2", "dkim", "mail", "resend", "mandrill", "sig1", "protonmail", "fm1"];

const daysLeft = (at: number, now: number) => Math.floor((at - now) / DAY);
const sslError: Record<string, string> = {
  CERT_HAS_EXPIRED: "Certificaat verlopen",
  ERR_TLS_CERT_ALTNAME_INVALID: "Certificaat hoort niet bij dit domein",
  DEPTH_ZERO_SELF_SIGNED_CERT: "Zelfondertekend certificaat",
  SELF_SIGNED_CERT_IN_CHAIN: "Zelfondertekend certificaat",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Certificaatketen onvolledig",
};
const message = (e: unknown) => {
  const code = (e as any)?.code;
  if (code === "ECONNREFUSED") return "Verbinding geweigerd";
  if (code === "ETIMEOUT" || code === "ETIMEDOUT") return "Geen antwoord";
  if (code === "ESERVFAIL") return "DNS-server gaf een fout";
  return (e as Error)?.message ?? String(e);
};

export async function checkDomain(name: string, net: Net = liveNet(), now = Date.now()): Promise<DomainCheck> {
  const apex = apexOf(name);
  const isApex = name === apex;
  const result: DomainCheck = {
    name,
    apex,
    dns: { state: "none", values: [] },
    ssl: { state: "none" },
    registration: { state: "none" },
    mail: { state: "none" },
    fixes: [],
    checkedAt: now,
  };

  const dns = async () => {
    try {
      const cname = await net.cname(name);
      const [type, values] = cname.length ? (["CNAME", cname] as const) : await net.a(name).then(async (a) => (a.length ? (["A", a] as const) : (["AAAA", await net.aaaa(name)] as const)));
      result.dns = values.length ? { state: "ok", type, values: values.map(clean), target: targetOf(values) } : { state: "error", values: [], error: NO_RECORD };
    } catch (e) {
      result.dns = { state: "error", values: [], error: message(e) };
    }
    if (result.dns.state !== "ok") return;
    try {
      const c = await net.cert(name);
      if (!Number.isFinite(c.validTo)) return void (result.ssl = { state: "error", error: "Geen certificaat" });
      const days = daysLeft(c.validTo, now);
      const state: CheckState = c.error || days < 0 ? "error" : days < 14 ? "warning" : "ok";
      result.ssl = { state, expires: c.validTo, issuer: c.issuer, error: c.error ? (sslError[c.error] ?? c.error) : days < 0 ? "Certificaat verlopen" : undefined };
    } catch (e) {
      result.ssl = { state: "error", error: message(e) };
    }
  };

  const registration = async () => {
    if (!isApex) return;
    try {
      const r = await net.rdap(apex);
      if (!r) return void (result.registration = { state: "none", error: `Geen RDAP voor .${apex.split(".").pop()}` });
      if (r.status === 404) return void (result.registration = { state: "error", error: "Niet geregistreerd" });
      // A busy or broken registry says nothing about the domain: unknown, not an error.
      if (!r.json) return void (result.registration = { state: "none", error: `Registry gaf geen antwoord (${r.status})` });
      const at = r.json.events?.find((e: any) => e.eventAction === "expiration")?.eventDate;
      const expires = at ? Date.parse(at) : undefined;
      const card = r.json.entities?.find((e: any) => e.roles?.includes("registrar"))?.vcardArray?.[1];
      const registrar = card?.find((f: any[]) => f[0] === "fn")?.[3];
      const days = expires === undefined ? Infinity : daysLeft(expires, now);
      result.registration = { state: days < 0 ? "error" : days < 30 ? "warning" : "ok", expires, registrar, error: days < 0 ? "Registratie verlopen" : undefined };
    } catch (e) {
      result.registration = { state: "none", error: `Registry niet bereikbaar: ${message(e)}` };
    }
  };

  const mail = async () => {
    if (!isApex) return;
    try {
      const mx = await net.mx(apex);
      if (!mx.length) return; // no mail on this domain
      const [txt, dmarcTxt, dkim] = await Promise.all([
        net.txt(apex),
        net.txt(`_dmarc.${apex}`),
        Promise.all(DKIM_SELECTORS.map((s) => net.txt(`${s}._domainkey.${apex}`).catch(() => []))).then((all) => all.some((l) => l.some((t) => /p=/.test(t)))),
      ]);
      const spf = txt.some((t) => /^v=spf1\b/i.test(t));
      const dmarc = dmarcTxt.some((t) => /^v=DMARC1\b/i.test(t));
      result.mail = { state: !spf || !dmarc ? "error" : dkim ? "ok" : "warning", spf, dkim, dmarc };
      const spfValue = spfFor(mx);
      if (!spf && spfValue) result.fixes.push({ title: "SPF ontbreekt", record: { type: "TXT", name: "@", value: spfValue } });
      // p=none first: reports come in and no mail is lost; tighten to quarantine once the reports are clean.
      if (!dmarc) result.fixes.push({ title: "DMARC ontbreekt", record: { type: "TXT", name: "_dmarc", value: `v=DMARC1; p=none; rua=mailto:dmarc@${apex}` } });
    } catch (e) {
      result.mail = { state: "error", error: message(e) };
    }
  };

  const provider = async () => {
    result.provider = providerOf(await net.ns(apex).catch(() => []));
  };

  await Promise.all([dns(), registration(), mail(), provider()]);
  return result;
}

export const checkDomains = (names: string[], net: Net = liveNet(), now = Date.now()) => Promise.all(names.map((n) => checkDomain(n, net, now)));
