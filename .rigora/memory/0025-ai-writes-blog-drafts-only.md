---
status: accepted
date: 2026-12-14
---

# 0025: AI tools write blog drafts only, with the Blog screen's login

**Context.** The maintainer wants AI tools to edit blog posts. Going live always needs a click in Rigora (AGENTS.md section 9). `rigora mcp` runs without the app, so it cannot use the Tauri keychain commands.

**Decision.** A separate tool, `rigora_blog_draft`, creates and edits drafts in the project's own Payload. It always uses `?draft=true` and `_status: "draft"`. It never publishes, and it refuses a collection without drafts (as Payload reports it: `_status` among the collection's fields in `/api/access`), because a save there would go live, and a collection with scheduled publishing. The tool is off by default in every profile; the user switches it on per project. It goes through the same save path as the screen: the `base` conflict check, only changed fields, placeholder rules, localhost only, and the `/api/access` check. It reads the login the Blog screen stored, as `payload:<hash>` under service `rigora`, with the OS's own tool, the same way `rigora_visitors` does (decision 0022). Without a login it asks the user to sign in once on the Blog screen.

**Why.** A separate tool can be switched off per profile on its own, while `rigora_blog` stays read only. Draft versions leave the live post untouched until the user clicks *Publiceren*.

**Rejected.** An `action` on `rigora_blog`: read and write could then not be switched separately. Publishing through MCP. A separate MCP login stored in a file.
