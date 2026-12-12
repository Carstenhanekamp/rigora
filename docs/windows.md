# Working on Windows

macOS is the main development machine. The Windows PC is for testing: pull, run, fix what breaks, open a PR.

## One-time setup

1. **Microsoft C++ Build Tools**: install with the workload "Desktop development with C++".
2. **WebView2**: already present on Windows 10 (1803 and later) and Windows 11.
3. **Rust** via rustup, with the MSVC toolchain (the default on Windows).
4. **Node 22.18 or later** and **pnpm** (`corepack enable`).
5. **Git** with `core.autocrlf=false` (the repo enforces LF through `.gitattributes`).
6. **Claude Code**, signed in with the same account.

## Each test round

```
git pull
pnpm install
pnpm tauri dev
```

If something is off, ask Claude Code on the Windows PC to fix it on a branch named `fix/windows-<topic>` and open a PR. CI runs the same checks as on the Mac.

## What usually differs

- **Paths**: backslashes and drive letters. Always `path.join` / `PathBuf`.
- **WebView2 vs WebKit**: fonts, scrollbars, `backdrop-filter`, date inputs, focus rings.
- **Window chrome**: no traffic lights. The sidebar top stays a drag area; custom window buttons come from `tauri-plugin-decorum`.
- **Keychain**: Windows Credential Manager via the `keyring` crate.
- **File watching**: case-insensitive file system; long paths over 260 characters.
- **Shell**: no bash. Repo scripts are Node (`scripts/*.mjs`).
- **SmartScreen**: an unsigned build shows a warning. That is expected until signing is set up.
