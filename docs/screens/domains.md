# Domains

Per domain of the project, one look tells whether DNS, SSL, registration and mail are right. Rigora only checks: it never changes DNS or registrar settings.

## The screen

- **Key figures**: domains with a DNS record, the next SSL renewal, the next registration expiry, and the first mail problem.
- **Table**: per domain where DNS points (`A → Vercel`, `CNAME → Cloudflare Tunnel`), days until the certificate expires, days until the registration expires, and SPF, DKIM and DMARC. Registration and mail are checked on the registrable domain only (`shop.nl`, not `www.shop.nl`).
- **Detail**: the registrar and where the DNS lives. A missing DMARC record, or a missing SPF record for a known mail host (Google, Microsoft 365, Zoho, Proton), shows the exact record to add, with *Copy record* and *Open DNS at …* for the provider's dashboard.
- **Check now** checks again; otherwise Rigora checks when you open the project or this screen and the last result is older than a day.
- **Add domain** takes a name or a URL; *Delete* in the detail removes it.
- **Notify me of problems** in the detail is the domain switch of Settings › Notifications: on, the computer tells you when a certificate or registration reaches its warning above. Switching it on also switches on *Computer notifications*. See [settings](settings.md#notifications).

## What is checked

| Check | How | Error | Warning |
|---|---|---|---|
| DNS | CNAME, else A or AAAA | no record | |
| SSL | TLS handshake on port 443 | invalid, wrong name, expired | expires within 14 days |
| Registration | RDAP, straight to the registry via the IANA list | not registered, expired | expires within 30 days |
| Mail | only when the domain has MX records | SPF or DMARC missing | DKIM not found under common selectors |

A registry that does not answer (rate limit, down) gives *unknown*, not an error. When no DNS lookup gets an answer at all, Rigora assumes you are offline and keeps the last results.

The suggested DMARC record starts with `p=none`, so reports come in and no mail is lost; tighten it to `quarantine` once the reports are clean.

## Where it is stored

- The domain names: `.rigora/config.json` under `domains`, shared through Git.
- The last results: Rigora's cache folder, on this computer only.
- Problems appear on the Issues page with the source *domain*.

## MCP

`rigora_check_domains({ fresh? })`: one line per domain, then the records to add. On in the Build and Ship profiles.

## Not yet

- A background check from the menu bar (while the app is open, the Notifications check runs; see [settings](settings.md#notifications)).
- Whether a domain points to the *right* host: that needs the hosting targets (Hosting screen).

Adding or removing a domain writes the list back cleaned: `Shop.nl.` becomes `shop.nl`, and a name that is not a domain is left out.
