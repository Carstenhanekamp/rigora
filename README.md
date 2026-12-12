# Rigora

Rigora is an open source desktop app that sits around your vibe-coded web app as a harness: one place to understand your code, ship it safely, make it findable, and work on it with AI.

It reads your project, shows its structure, components, Git and issues, and gives Claude Code, Codex and Cursor the same view through a local MCP server.

**Status:** pre-alpha. Nothing to install yet. The first builds are for macOS, built from source.

## What it is

- A desktop app (Tauri 2) for makers who build a web app with Claude, Codex or Cursor and miss the management layer around it.
- First target stack: Next.js + React, with Payload as optional CMS.
- A local MCP server, so your AI tool sees what you see.

## What it is not

- Not a hosting platform.
- Not a replacement for your AI coding tool. It is the layer around it.

## Build from source

You need Node 22.18 or later, pnpm (`corepack enable`), Rust (rustup) and the Tauri prerequisites for your system (Xcode Command Line Tools on macOS, C++ Build Tools on Windows, WebKitGTK on Linux).

```
pnpm install
pnpm tauri dev      # run the app
pnpm tauri build    # build it locally, unsigned
```

### Use the MCP server with Claude Code

Run this in your own project folder, with the path to your Rigora checkout:

```
claude mcp add rigora -- pnpm -s --dir /path/to/rigora rigora mcp
```

Then ask Claude about your project; it can call `rigora_project_info`.

## License

Rigora is licensed under the GNU Affero General Public License v3.0 only (AGPL-3.0-only). See [LICENSE](LICENSE).

`packages/protocol` (API schemas and types) is licensed under MIT, so anyone can implement the API.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Contributions require signing a contributor license agreement (CLA).

## Security

See [SECURITY.md](SECURITY.md).
