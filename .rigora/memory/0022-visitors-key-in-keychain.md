---
status: accepted
---

# Rybbit API key in the OS keychain, handed to the sidecar per request

**Choice**: the app stores the Rybbit API key with the `keyring` crate (service `rigora`, account `rybbit:<address>`), through three Tauri commands (`secret_get`, `secret_set`, `secret_delete`). The screen reads the key and sends it with each `visitors.get`; the sidecar uses it for that request only. `rigora mcp` has no app around it, so it reads the same entry with the OS's own tool: `security` on macOS, `secret-tool` on Linux. macOS asks for access on each call: choose *Allow*, not *Always Allow*.

**Values**: paths and referrers come from visitors (referrer spam), so they are cut to 80 characters without control or bidi characters before they reach the screen or an MCP answer.

**Why**: AGENTS.md section 6 puts secrets in the keychain via `keyring`. The sidecar is a Node single-file binary, where a native keychain module would need its own packaging. Address and site ID are not secret and stay in `.rigora/config.json`.

**Risk**: *Always Allow* adds `/usr/bin/security` to the item's access list, and every process of the user can run `security`, so any of them could then read the key without a prompt. The key only reads statistics, but it should still be revocable in Rybbit when that happened.

**Limit**: on Windows `rigora mcp` has no built-in way to read Credential Manager, so `rigora_visitors` answers without numbers there and points to the screen. Upgrade when the sidecar can load a native module or the app exposes a local endpoint.
