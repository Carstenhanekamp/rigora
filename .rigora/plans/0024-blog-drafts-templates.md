---
status: approved
step: ship
branch: feat/blog-drafts
---

# Plan 0024: Blog drafts by AI, and templates for new posts

Approved by the maintainer (2026-12-14: "AI mag concepten bewerken en ja ik wil sjablonen"). Builds on plan 0023.

## Goal

An AI tool can write blog drafts in the project's own Payload, never publish them. The Blog screen gets *Nieuwe post* with a choice of templates, and every new post starts as a draft.

## MCP

- `rigora_blog` (read, profiles Ontwerpen and Bouwen): now also `templates`, and it uses the Blog screen's login when there is one, so it also sees drafts.
- `rigora_blog_draft` (write, off by default in every profile; the user switches it on per project on the MCP screen): without `post`, a new draft from a template; with `post` and `base` (updatedAt), the given fields as a new draft version. It uses the screen's save path: the `base` conflict check, only changed fields, the placeholder rules, the localhost guard and the `/api/access` check. It always saves with `?draft=true` and `_status: "draft"`. Whether drafts are on is what Payload reports in `/api/access` (`_status` among the fields), never the collection file. A collection without drafts or with `schedulePublish` is refused. After a create, the returned document must have `_status: "draft"`, or Rigora says it may be live.
- Example titles (`…`, `{field}`) are never used as a post title; a taken slug gets `-2`, `-3`. The answer is one line: what changed, and the new updatedAt.
- Login: `readKeychain("payload:<hash>")`, the way `rigora_visitors` reads its key (decision 0022). If there is none, the answer says to sign in once on the Blog screen. Windows has no reader yet.
- Post text in answers is untrusted: control and direction characters are removed, and lines and the body are cut short.

## Templates

- Markdown with frontmatter (`label`, `title`, `excerpt`, `description`, `slug` with `{title}` and `{date}`), in `.rigora/templates/blog/<name>.md` in the user's project. A project template overrides a built-in with the same name.
- Built-ins: artikel, how-to, lijst, faq. Each has a question as a heading, the short answer first, a list, concrete numbers and a sources line, so the GEO checks pass. They live in `packages/mcp/src/blogTemplates.ts` (decision 0026).
- New posts always start as drafts (`POST ?draft=true`, `_status: "draft"`). A collection without drafts gets no *Nieuwe post*.

## Screen

*Nieuwe post* sits in the top bar, and in the empty state when there are no posts. It opens a dialog with the templates (label, title, and a project tag) and a title. *Concept maken* creates the draft and opens it.

## Out of scope

- Editing templates in Rigora. They are files in the project, so the user edits them like any other file.
- Publishing through MCP. Going live always needs a click (AGENTS.md section 9).

## Done when

- [x] Templates, draft creation and AI draft saves, with tests on recorded answers
- [x] MCP tools with short answers
- [x] Dialog on the Blog screen
- [x] Docs `docs/screens/blog.md`
