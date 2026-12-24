<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/rigora-wordmark-white.png">
    <img src="docs/brand/rigora-wordmark.png" alt="Rigora" width="260">
  </picture>
</p>

<p align="center"><strong>The open-source desktop app around your vibe-coded web app.</strong></p>

<p align="center">
Rigora reads your project and shows its structure, components, Git, content and issues in one place.
It gives Claude Code, Codex and Cursor the same view through a local MCP server: your own agent does the work, Rigora follows it and checks the result.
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

**Overview** opens with what changed in the last two weeks, split between you and Claude Code, the task your agent is working on, what needs attention, and where each environment stands.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png">
  <img alt="The overview: routes, components, branches and decisions, a chart of commits by you and by Claude Code over 14 days, a running task of Claude Code at step 3 of 4, the issues that need attention, and the production and staging environments" src="docs/screenshots/overview-light.png">
</picture>

**Issues** gathers every problem in one list: from the code, the build, security scans, domains and findability. **Copy for your agent** gives you a line to paste into Claude Code, Codex or Cursor. The agent opens a task, you follow its steps here, and `rigora_check` tests its last commit before the pull request is ready for you.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/issues-dark.png">
  <img alt="The Issues page: a running task of Claude Code at the top, then three errors and two warnings (an API key in the Git history, anyone can update posts, the Payload secret falls back to a fixed text), with Copy for your agent and Ignore" src="docs/screenshots/issues-light.png">
</picture>

**Structure** shows every route with the components and data it uses, read from the code with the TypeScript compiler. Select an API route or collection to see the path to it, file by file, and where it crosses from the browser to the server. **Map** shows the whole app at once.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/structure-dark.png">
  <img alt="The structure graph of the journal page, with the path from the page through NewsletterForm to the newsletter API route lit, and each step with its file and line beside it" src="docs/screenshots/structure-light.png">
</picture>

**Database** draws your data model from the code: Payload collections, a Prisma schema or Supabase migrations with their access rules. For Payload it adds row counts and a few sample rows.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/database-dark.png">
  <img alt="The Database page: eight Payload collections and globals with their fields and relations, and the projects collection open beside them with its rules, relations and sample rows" src="docs/screenshots/database-light.png">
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
| **Understand** | Routes, data paths, components and their near-duplicates, the data model (Payload, Prisma or Supabase), and the decisions in `.rigora/memory/` |
| **Ship safely** | Git and environments, a staging wizard, workflows, hosting, domain checks, a security dashboard, and scans of any branch before you merge it |
| **Grow** | Findability (SEO and answers in AI search), visitor stats, a blog editor, content and media for Payload, and package updates |
| **Work with AI** | A local MCP server with `rigora_` tools in three profiles (Design, Build, Ship), slash commands in Claude Code, tasks you can follow step by step, and `rigora_check` to judge the work |

First target stack: Next.js and React, with Payload as an optional CMS.

## Nothing leaves without you

- Merging, deploying, publishing content and moving sites always need a click in the app.
- Rigora never changes DNS or registrar settings.
- Your code stays on your computer. Telemetry is off.
- Tokens and passwords go in the OS keychain, never in a file.
- Rigora starts no AI that writes code. Your own agent does that, in your own session and on your own plan.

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

Start a new session in your project and ask about it in your own words, or type `/rigora` in Claude Code for the [slash commands](docs/screens/mcp.md#slash-commands), such as `/rigora:issues` to see what Rigora found and `/rigora:fix` to solve the worst of it.

## Documentation

| Guide | What's in it |
|---|---|
| [Screens](docs/screens/) | One page per screen: what it shows and the MCP tool behind it |
| [MCP and AI tools](docs/screens/mcp.md) | The tools, the profiles, the slash commands and how connecting works |
| [Tasks](docs/tasks.md) | How your agent works on a task, and how Rigora checks it |
| [Windows](docs/windows.md) | Building and testing on Windows |
| [Roadmap](docs/roadmap.md) | What is built and what comes next |

## Contributing

Pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first: contributions require signing a contributor license agreement (CLA). Found a security problem? Follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## License

Rigora is licensed under the GNU Affero General Public License v3.0 only (AGPL-3.0-only). See [LICENSE](LICENSE).

`packages/protocol` (API schemas and types) is licensed under MIT, so anyone can implement the API.
