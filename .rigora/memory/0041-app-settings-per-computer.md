# 0041 App settings live per computer in the webview's storage

Date: 2026-12-15

## Choice
Algemeen, Weergave and the default MCP profile are settings of the app on this computer, not of a project. They go in one localStorage entry, `rigora.settings`, like the recent projects. Project settings stay in `.rigora/config.json`, keys in the OS keychain. Values that are missing or broken fall back to the defaults.

Thema starts at Licht, as on the board; Systeem follows the OS live. Minder beweging follows `prefers-reduced-motion` until the user flips the switch, then the choice wins either way.

The default MCP profile is written to a project's `.rigora/config.json` only when the user clicks *Verbinden* for an AI tool and the project has no profile yet (and the default is not Bouwen, the built-in default). Opening a project never writes to the user's repo (review of PR 56).

## Options
- A settings file in the app data folder through Rust: survives a webview reset, but needs a command and a file format for a handful of values.
- localStorage (chosen): already used for recent projects and hidden branches; read synchronously before the first render, so a dark theme does not flash light.
