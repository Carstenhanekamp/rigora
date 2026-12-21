<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/rigora-wordmark-white.png">
    <img src="docs/brand/rigora-wordmark.png" alt="Rigora" width="260">
  </picture>
</p>

<p align="center"><strong>The open-source desktop app around your vibe-coded web app.</strong></p>

<p align="center">
Rigora reads your project and shows its structure, components, Git, content and issues in one place.
It gives Claude Code, Codex and Cursor the same view through a local MCP server, and sends any issue to Claude as a task with one click.
Everything runs on your own machine, and nothing merges, deploys or publishes without your click.
</p>

<p align="center">
  <a href="https://github.com/Carstenhanekamp/rigora/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/Carstenhanekamp/rigora?style=flat&logo=github&label=stars&color=3f3f46&cacheSeconds=3600"></a>
  <a href="https://github.com/Carstenhanekamp/rigora/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Carstenhanekamp/rigora/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-3f3f46"></a>
  <img alt="macOS, Windows and Linux" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-3f3f46">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-3f3f46?logo=tauri&logoColor=white">
  <img alt="Node 22.18+" src="https://img.shields.io/badge/node-22.18%2B-3f3f46?logo=node.js&logoColor=white">
</p>

> **Status: pre-alpha.** There is no installer yet: you build it from source (below).

## The app

**Overview** opens with what changed in the last two weeks, split between you and Claude Code, what needs attention, and where each environment stands.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png">
  <img alt="The overview: routes, components, branches and decisions, a chart of commits by you and by Claude Code over 14 days, the open issues, and the production and staging environments" src="docs/screenshots/overview-light.png">
</picture>

**Issues** gathers every problem in one list: from the code, the build, security scans, domains and findability. Each one has a fix that **Copy for your agent** hands to Claude Code, Codex or Cursor as a task; Rigora checks the work with `rigora_check` before the pull request is ready for you.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/issues-dark.png">
  <img alt="The Issues page: four errors and two warnings from the crawl and the Payload config (a page returns an error code, anyone can update posts, the Payload secret falls back to a fixed text), each with Send to Claude and Ignore" src="docs/screenshots/issues-light.png">
</picture>

**Structure** shows every route with the components and data it uses, read from the code with the TypeScript compiler.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/structure-dark.png">
  <img alt="The structure graph: the home page uses CtaButton, ProjectCard and Nav, and ProjectCard reads the Payload projects collection" src="docs/screenshots/structure-light.png">
</picture>

**Content** edits your Payload CMS, locally or on production: collections, globals, blocks, media, drafts and versions, with Payload's own field labels.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/content-dark.png">
  <img alt="The Content page: the Projects collection with filters and status, and the project Harbour Hotel open in the editor beside it" src="docs/screenshots/content-light.png">
</picture>

<sub>The demo project is invented: "studio-site", a design studio's site on Next.js and Payload, with `example.com` as its domain.</sub>

## What it does

| | What you get |
|---|---|
| **Understand** | Routes, components and their near-duplicates, the database schema, Payload collections, and the decisions in `.rigora/memory/` |
| **Ship safely** | Git and environments, a staging wizard, workflows, hosting, domain checks and a security dashboard |
| **Grow** | Findability (SEO and answers in AI search), visitor stats, a blog editor, content and media for Payload, and package updates |
| **Work with AI** | A local MCP server with `rigora_` tools in three profiles (Design, Build, Ship), and **Copy for your agent** on every issue, with `rigora_check` to judge the work |

First target stack: Next.js and React, with Payload as an optional CMS.

## Nothing leaves without you

- Merging, deploying, publishing content and moving sites always need a click in the app.
- Rigora never changes DNS or registrar settings.
- Your code stays on your computer. Telemetry is off.
- Tokens and passwords go in the OS keychain, never in a file.
- Fixes run through Claude Code or Codex on your own plan.

## Build from source

You need Node 22.18 or later, pnpm (`corepack enable`), Rust (rustup) and the Tauri prerequisites for your system (Xcode Command Line Tools on macOS, C++ Build Tools on Windows, WebKitGTK on Linux).

```bash
git clone https://github.com/Carstenhanekamp/rigora.git
cd rigora
pnpm install
pnpm tauri dev
```

`pnpm tauri build` builds the app locally, unsigned.

### Connect your AI tool

Open your project in Rigora, go to **MCP and AI tools** and press **Connect** for Claude Code, Codex or Cursor. Or add it by hand, from your own project folder, with the path to your Rigora checkout:

```bash
claude mcp add rigora -- pnpm -s --dir /path/to/rigora rigora mcp
```

Then ask Claude about your project; it can call `rigora_project_info`, `rigora_list_issues` and the rest.

## Documentation

| Guide | What's in it |
|---|---|
| [Screens](docs/screens/) | One page per screen: what it shows and the MCP tool behind it |
| [MCP and AI tools](docs/screens/mcp.md) | The tools, the profiles and how connecting works |
| [Tasks](docs/tasks.md) | How your agent works on a task, and how Rigora checks it |
| [Windows](docs/windows.md) | Building and testing on Windows |
| [Roadmap](docs/roadmap.md) | What is built and what comes next |

## Contributing

Pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first: contributions require signing a contributor license agreement (CLA). Found a security problem? Follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## License

Rigora is licensed under the GNU Affero General Public License v3.0 only (AGPL-3.0-only). See [LICENSE](LICENSE).

`packages/protocol` (API schemas and types) is licensed under MIT, so anyone can implement the API.
