# 0043 Instellingen: what is left out for now

Date: 2026-12-15

## Choice
- Account, Server en team: rigora-cloud (AGENTS.md section 1).
- Meldingen: built in a separate branch; it is one more entry in the section list.
- Updates, open at login, keep running in the background: the app has no updater, autostart or tray plugin. Each needs a new Tauri plugin (Rust and JS), capabilities and, for updates, signing; that is its own plan.
- Taal: the app is Dutch only.
- Dichtheid and Cijfers laten oplopen: the app has no density switch or count-up animation to turn off.
- Maximaal aantal tools: the MCP server only advises a maximum (`ADVISED_MAX`); a setting that enforces nothing would mislead.
- Gekoppelde tools and Adres: the MCP page already shows and connects the clients per project, and the server runs on stdio, not on a port. AI-tools links to that page instead.
