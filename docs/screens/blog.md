# Blog

The posts of the project's own Payload, edited in Rigora: title, intro, text, URL and meta description, with page checks for search engines and AI. Rigora reads and writes through the project's running dev server, with your own Payload account; it never deploys.

## Before you start

- Start the project's dev server: *Dev-server starten* on the screen does it for you (as *Echte pagina* does), or run `pnpm dev` yourself. When the project's packages are not installed, it says so. Rigora uses `http://localhost:<port>`, with the port from the `dev` script in `package.json` (`-p`, `--port` or `PORT=`), else 3000.
- Sign in with your Payload e-mail and password, or an API key (when the users collection has `useAPIKey`; Rigora checks it with `/api/users/me` before keeping it). Before any login is sent, Rigora checks that the server on that port is this project's Payload: its `/api/access` must list the posts collection with the fields the index found. Rigora keeps it in the keychain of your computer (macOS Keychain, Windows Credential Manager, Secret Service on Linux), never in a file. *Afmelden* removes it.

## The screen

- **Posts**: concepts and published posts, newest first. A dot marks a post with unsaved changes.
- **Editor**: title, intro (the `excerpt` field) and the text as Markdown: `## heading`, `- list`, `1. list`, `> quote`, `**bold**`, `_italic_`, `` `code` `` and `[link](/path)`. Images, blocks, tables, code blocks, nested lists, underlined and struck-through text stay as they are in Payload and show as a `<!-- upload 1 -->` line; move or delete the line, but edit the content in Payload's admin. Each such line must stay alone on its line and appear once; otherwise Rigora does not save and says why. Unchanged blocks are saved exactly as they were (with their empty paragraphs); an edited block keeps its alignment, indent and link ids. An untouched text is never sent.
- **Headings**: a new heading gets a level the collection's editor allows (`enabledHeadingSizes` in the collection file); when the file does not say, `#` becomes `##`, since the post title is the page's H1. Strikethrough is not offered, because many editors leave it out.
- **Post**: status and date, and the URL slug.
- **Zoekmachines en AI**: a SEO and a GEO score, the focus keyword, the meta description (with the excerpt as fallback in the checks), and the checks in two groups. *Zoekmachines*: title length, meta description, no extra H1, internal links. *AI-antwoorden*: a short answer at the top, headings as questions, lists, concrete numbers, external sources.
- **Focus-zoekterm**: the same keyword as on Vindbaarheid › Pagina's, kept in `.rigora/config.json` under the first site and the post's page path. That path comes from the page route that reads the collection, such as `/blog/[slug]` with the saved slug. It saves when you leave the field (empty removes it). Without a site (no production address or domain yet) or without such a route, the field is not shown.
- **Opslaan als concept** saves a draft version and leaves the published one alone. **Publiceren** makes it the published version. A collection without drafts has one *Opslaan*, which saves directly. When the post changed in Payload since you started editing, Rigora does not save; copy your change and choose *Herstellen*.

## New posts

*Nieuwe post* (top bar, or the empty list) opens a dialog: pick a template, give the post a title, and *Concept maken* creates it as a draft in Payload and opens it. A new post is never published. Whether a collection has drafts is what Payload itself reports (`_status` among the collection's fields in `/api/access`, for the signed-in user), not what the collection file says. A collection without drafts gets no *Nieuwe post*, because a new post there would be live at once, and there *Opslaan* saves live. If Payload ever answers a new post without draft status, Rigora says so and asks you to check it in Payload.

A new post is the collection's main document with `_status: "draft"`. Payload's REST API and its local API return drafts to signed-in users, so the site's front end must only show posts with `_status` equal to `published` (most Payload templates do this already).

A template title with `…` or a `{field}` is only an example: the dialog starts empty and asks for a real title. When the slug is taken, Rigora adds `-2`, `-3` and so on.

Templates are Markdown with frontmatter:

```markdown
---
label: How-to
title: Hoe … je …?
excerpt: Stap voor stap: zo regel je het.
description: Meta description, 120 to 155 characters.
slug: "{title}"
---
Short answer first.

## A question as heading?

1. A step
```

`slug` may use `{title}` and `{date}`. Rigora ships *Artikel*, *How-to*, *Lijst* and *FAQ*, written for search engines and AI: a question as heading, the short answer first, a list, concrete numbers and a sources line. Put your own in `.rigora/templates/blog/<name>.md`; a file named like a built-in (`faq.md`) replaces it.

## Which collection

The first Payload collection with a rich text field and a slug like `posts`, `blog` or `articles`. Fields are found by name: `title`, `slug`, `excerpt` (or `intro`, `summary`, `description`), the rich text field, a `meta` or `seo` group with `description`, and `publishedAt` or `date`. The login goes to the `users` collection.

## Not yet

- Deleting posts, category, tags, author, featured image and alt texts: in Payload's admin.
- Checks on the focus keyword in the post itself (they run on Vindbaarheid after a crawl), and links to a post from other posts.
- *Opgeslagen · nog niet live* for a published post with a newer draft: Payload's `_status` does not tell that apart from a post that was never published.
- *Voorbeeld* and *Concept door Claude*.

## MCP

- `rigora_blog` gives one line per post; with `post` (slug or id) its fields, checks, `updatedAt` and the start of the text as Markdown; with `templates` the templates. It is read only. It uses the login from the Blog screen when there is one; without it, it shows what Payload shows anyone.
- `rigora_blog_draft` lets an AI tool write drafts. It is off by default in every profile; switch it on for this project on the MCP screen. It refuses collections without drafts and collections with scheduled publishing (`schedulePublish`), where a draft could go live without a click. Without `post` it makes a new draft from a `template`; with `post` and `base` (the `updatedAt` it read) it saves the fields it gives (`title`, `slug`, `excerpt`, `description`, `body` as the whole Markdown text) as a new draft version. A published post's live version stays as it is, and the tool never publishes: that is a click on *Publiceren*. When the post changed since `base`, or a `<!-- … -->` line is broken, nothing is saved. The answer is one line with what changed and the new `updatedAt`.
- Both read the Payload login the Blog screen keeps in the OS keychain, with the OS's own tool (`security` on macOS, `secret-tool` on Linux). On Windows MCP cannot read it yet, so sign in on the Blog screen and edit there.
