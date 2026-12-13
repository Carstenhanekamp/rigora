---
status: accepted
date: 2026-12-14
---

# 0026: blog templates are Markdown files; the built-ins ship as text in the MCP package

**Context.** New posts start from a template. A project should be able to bring its own, and Rigora ships a few. Recipes are JSON files in `recipes/` that are bundled into the sidecar with JSON imports (decision 0023).

**Decision.** A template is Markdown with frontmatter (`label`, `title`, `excerpt`, `description`, `slug`), the post body in the same Markdown the editor uses. A project's templates live in `.rigora/templates/blog/<name>.md` and override a built-in with the same name. The built-ins (artikel, how-to, lijst, faq) are strings in `packages/mcp/src/blogTemplates.ts`, written in that same file format, the way `skillText.ts` holds SKILL.md text.

**Why.** Markdown in a JSON string is hard to write and read. `.md` files in a top-level folder cannot be imported by Node's type stripping or Vitest without a loader, and the sidecar is one bundled file with no data folder beside it. A TypeScript module bundles everywhere, and a user can copy a built-in into the project unchanged.

**Rejected.** `templates/blog/*.md` at the repo root, read at runtime (missing in the single-executable sidecar). Templates as JSON like recipes.
