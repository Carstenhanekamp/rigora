# Rigora: rules for AI coding agents

Rigora is an open source desktop app (Tauri 2) that sits around a vibe-coded web app as a harness: it reads the project, shows its structure, checks it, and gives AI tools the same view through an MCP server. First target stack: Next.js + React, with Payload as optional CMS.

The full plan is the project document (ask the maintainer for the link). This file holds the rules that apply to every change.

## 1. Never in this repository

This repo is public and licensed AGPL-3.0. The following never goes here, not even as a stub, a TODO or a commented-out example:

- The marketing website, pricing pages or sign-up flows
- Payments: Stripe or any other payment provider, checkout, invoices, webhooks for billing
- Accounts, subscriptions, entitlements management, tenant creation
- Infrastructure of the hosted cloud: Terraform, production Docker/Kubernetes config, monitoring of the cloud
- Secrets of any kind: API keys, tokens, private keys, `.env` files with real values
- Customer data, real client names, real domains of clients

All of that belongs in the private repository `rigora-cloud`. If a task asks for any of it, stop and say that it belongs in `rigora-cloud`. Do not work around this rule.

`pnpm guard` (and CI) fails on forbidden paths, payment packages, references to the private repo from code, and committed `.env` files. Never weaken or skip the guard.

## 2. One direction

The private repo may use this repo's published packages and Docker image. This repo never imports, calls or names code from `rigora-cloud`. The server has four plug points (sign-in, storage, notifications, permissions); in this repo all permissions are on. No paywalls in AGPL code.

## 3. Licensing

- Everything is AGPL-3.0-only, except `packages/protocol`, which is MIT so others can implement the API.
- Only add dependencies with licenses compatible with AGPL-3.0 (MIT, BSD, Apache-2.0, ISC, BlueOak-1.0.0, MPL-2.0, LGPL, GPL-3.0, AGPL-3.0). Ask before adding anything else.
- Do not copy code from sources with unknown or incompatible licenses. BoardUI Pro is not allowed; free BoardUI components (MIT) are fine with attribution.
- External contributions need a signed CLA (see CONTRIBUTING.md).

## 4. Layout and names

```
apps/desktop        Tauri: src-tauri (Rust) and src (React)
apps/server         same core as a service, with web dashboard (Docker)
packages/core       data model: project, site, environment, issue
packages/index      project index (ts-morph, Next.js, Payload)
packages/checks     SEO, GEO and technical rules, scores
packages/adapters   github, vercel, coolify, gsc, bing, pagespeed, payload, rybbit, rdap
packages/mcp        MCP server, tool registry and profiles
packages/protocol   API schemas and types (MIT)
packages/ui         design tokens and components from the canvas
recipes/            recipes for the quick installer
skills/             default workflows as SKILL.md templates
docs/               documentation
fixtures/           example project and recorded API responses
```

- CLI and sidecar binary: `rigora` (`rigora mcp` starts the MCP server without a window)
- MCP tool names: prefix `rigora_` (for example `rigora_list_components`)
- Project folder in a user's repo: `.rigora/` (config.json, memory/, plans/)
- npm scope: `@rigora/*`

The project document still says `appmanager`, `appmgr` and `.appmanager/` in places. Use the names above.

## 5. How we work

- Build in vertical slices: data and adapter, MCP tool, screen, tests. Order: `docs/roadmap.md`.
- Every feature starts as a plan in `.rigora/plans/`. Decisions go in `.rigora/memory/` (one file per decision).
- Work on a branch, open a PR. Never push to `main`. A PR merges only with green checks.
- A screen is done when it matches its board on the design canvas, has loading, empty and error states, has an MCP tool with short answers, is tested, and has a docs page.
- Keep changes small. Reuse existing components before writing new ones.

## 6. Cross-platform (macOS first, Windows and Linux must keep working)

- Paths: use `path.join` / `std::path::PathBuf`. Never build paths with `/` or `\` by hand.
- Scripts: write repo scripts in Node (`scripts/*.mjs`), not bash or PowerShell.
- Line endings are LF (`.gitattributes`). Do not add CRLF files.
- The UI runs in WebKit on macOS and Linux and in WebView2 on Windows. Avoid browser features without support in both.
- OS-specific Rust goes behind `#[cfg(target_os = "...")]` with a fallback.
- Secrets go in the OS keychain via the `keyring` crate, never in files or the local database.

## 7. MCP server rules

- Start with 10 to 15 broad tools, not one tool per button.
- Unique names with the `rigora_` prefix.
- Short answers: a summary of a few lines first; details via pagination or a file.
- Knowledge goes in skills, not in tools. Tool profiles per workflow phase.
- Only stdio or localhost, with a token per client.

## 8. Design rules (UI)

Tokens: `docs/design/tokens.css`. In short: floating sidebar card, Inter, pill buttons, dark grey accent. Work pages: white cards with a hairline, no shadow, UI text 13 px, top bar 48 px, buttons and inputs 28 px, labels in English and sentence case (decision 0096), monospace only for code, paths and domains. Colour only for data and status. No explanatory text except in empty states. Problems live on the Issues page, not as banners.

## 9. Safety in the app itself

- Never change DNS or registrar settings.
- Merging, deploying to production and moving sites always need a click from the user.
- Telemetry is off by default. No code leaves the computer in the free version.
