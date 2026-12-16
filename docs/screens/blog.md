# Blog

The posts of the project's own Payload, edited in Rigora: title, intro, text, URL and meta description, with page checks for search engines and AI. Rigora reads and writes through the project's running dev server, or the live site's Payload, with your own Payload account; it never deploys.

## Before you start

- Start the project's dev server: *Dev-server starten* on the screen does it for you (as *Echte pagina* does), or run `pnpm dev` yourself. When the project's packages are not installed, it says so. Rigora uses `http://localhost:<port>`, with the port from the `dev` script in `package.json` (`-p`, `--port` or `PORT=`), else 3000.
- Sign in with your Payload e-mail and password, or an API key (when the users collection has `useAPIKey`; Rigora checks it with `/api/users/me` before keeping it). Before any login is sent, Rigora checks that the server on that port is this project's Payload: it must have the posts collection, with the fields the index found as far as a visitor may see them. Rigora keeps it in the keychain of your computer (macOS Keychain, Windows Credential Manager, Secret Service on Linux), never in a file. *Afmelden* removes it.

- **Productie** and **Staging**: the switch in the top bar, with the same addresses, *Koppel live site*, *Adres vertrouwen* and login per address as on [Content](content.md). *Publiceren op productie* puts a change on the live site at once. Posts, unsaved changes and logins are kept per place.

## The screen

- **Nog geen blog in Payload**: when no collection fits, the screen names the collections it did find, with *Naar Content* and *Blog laten maken door Claude*. That sends a task: a `posts` collection, `/blog` and `/blog/[slug]` in the site's style, as a pull request for you to check. Nothing is published, and after the merge the live site needs its usual deploy (and migration) before Blog can show *Productie*.

- **Posts**: concepts and published posts, newest first. A dot marks a post with unsaved changes.
- **Editor**: title, intro (the `excerpt` field) and the text as Markdown: `## heading`, `- list`, `1. list`, `> quote`, `**bold**`, `_italic_`, `` `code` `` and `[link](/path)`. Images, blocks, tables, code blocks, nested lists, underlined and struck-through text stay as they are in Payload and show as a `<!-- upload 1 -->` line; move or delete the line, but edit the content in Payload's admin. Each such line must stay alone on its line and appear once; otherwise Rigora does not save and says why. Unchanged blocks are saved exactly as they were (with their empty paragraphs); an edited block keeps its alignment, indent and link ids. An untouched text is never sent.
- **Headings**: a new heading gets a level the collection's editor allows (`enabledHeadingSizes` in the collection file); when the file does not say, `#` becomes `##`, since the post title is the page's H1. Strikethrough is not offered, because many editors leave it out.
- **Post**: status and date, the URL slug and the page it gives (such as `/blog/my-post`, or *Geen paginaroute*).
- **Categorie, Tags, Auteur**: only when the posts collection has such a field (see below). A relationship is a choice of the first 50 records of its collection, by their title field; a select offers its options; several values show as chips. Tags in a text field with `hasMany` are typed: Enter or a comma adds one. They are saved with the post, by *Opslaan als concept*, *Publiceren* or *Opslaan*, with the same check that nobody changed the post in the meantime.
- **Uitgelichte foto**: when the collection has an upload field. The image (a thumbnail, fetched by Rigora with your login and only from the same server), its file name and size. *Vervangen* picks another image that is already in Payload (search by file name, 20 at a time); *Weghalen* clears it. Both are saved with the post. Uploading a new image and cropping are done in Payload's admin. **Alt-tekst** shows when the media collection has an `alt` text field; *Alt-tekst opslaan* saves it on the image right away (an image has no concept and is shared by every post that uses it), and not when someone changed the image in Payload in the meantime.
- **Zoekmachines en AI**: a SEO and a GEO score, the focus keyword, the meta description (with the excerpt as fallback in the checks), and the checks in two groups. *Zoekmachines*: title length, meta description, no extra H1, internal links. *AI-antwoorden*: a short answer at the top, headings as questions, lists, concrete numbers, external sources.
- **Focus-zoekterm**: the same keyword as on Vindbaarheid › Pagina's, kept in `.rigora/config.json` under the first site and the post's page path. That path comes from the page route that reads the collection, such as `/blog/[slug]` with the saved slug. It saves when you leave the field (empty removes it). Without a site (no production address or domain yet) or without such a route, the field is not shown.
- **Laat Claude aanvullen** sends a task to Claude (as *Naar Claude* on Issues): fill in a missing meta description (as a concept, through `rigora_blog_draft`), the focus keyword and, when the post has a featured image, propose its alt text. While Claude works on it the button shows the task's state. Only on *Lokaal*, as *Concept door Claude*: Claude works through MCP, which uses the dev server only.
- **Voorbeeld** opens the post's page on the chosen place in your browser. It is off when no page route reads the collection. A concept shows only when the site shows concepts.
- **Concept door Claude** (top bar, collections with concepts) asks Claude for a new concept on a topic the blog does not cover yet, through `rigora_blog_draft`. Claude never publishes.
- **Opslaan als concept** saves a draft version and leaves the published one alone. **Publiceren** makes it the published version. A collection without drafts has one *Opslaan*, which saves directly. When the post changed in Payload since you started editing, Rigora does not save; copy your change and choose *Herstellen*.

## New posts

*Nieuwe post* (top bar, or the empty list) opens a dialog: pick a template, give the post a title, and *Concept maken* creates it as a draft in Payload and opens it. A new post is never published. Whether a collection has drafts is what Payload itself reports (`_status` among the collection's fields in `/api/access`, or when that says only `fields: true`, whether it accepts a query on `_status`), not what the collection file says. A collection without drafts gets no *Nieuwe post*, because a new post there would be live at once, and there *Opslaan* saves live. If Payload ever answers a new post without draft status, Rigora says so and asks you to check it in Payload.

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

The first Payload collection with a rich text field and a slug like `posts`, `blog` or `articles`. Fields are found by name: `title`, `slug`, `excerpt` (or `intro`, `summary`, `description`), the rich text field, a `meta` or `seo` group with `description`, and `publishedAt` or `date`. Category: `category`, `categories` or `categorie`; tags: `tags`, `tag` or `keywords`; author: `author`, `authors` or `auteur`; each a relationship to one collection or a select, tags also a text with `hasMany`. The featured image: an upload field (`heroImage`, `featuredImage`, `image`, `coverImage`, `cover` or `thumbnail`, else the first). Fields that are read only or hidden in the collection file are never shown or saved. The login goes to the `users` collection.

## Not yet

- *Voorbeeld* for a post whose page route has more than one parameter (such as `/blog/[year]/[slug]`): it stays off.
- Deleting posts, uploading or cropping images, relationships to more than one collection, and more than 50 choices: in Payload's admin.
- Checks on the focus keyword in the post itself (they run on Vindbaarheid after a crawl), and links to a post from other posts.
- *Opgeslagen · nog niet live* for a published post with a newer draft: Payload's `_status` does not tell that apart from a post that was never published.

## MCP

Both tools use the dev server only.

- `rigora_blog` gives one line per post; with `post` (slug or id) its fields (category, tags, author and featured image as ids or values on one line), checks, `updatedAt` and the start of the text as Markdown; with `templates` the templates. It is read only. It uses the login from the Blog screen when there is one; without it, it shows what Payload shows anyone.
- `rigora_blog_draft` lets an AI tool write drafts. It is off by default in every profile; switch it on for this project on the MCP screen. It refuses collections without drafts and collections with scheduled publishing (`schedulePublish`), where a draft could go live without a click. Without `post` it makes a new draft from a `template`; with `post` and `base` (the `updatedAt` it read) it saves the fields it gives (`title`, `slug`, `excerpt`, `description`, `body` as the whole Markdown text, and in `extra` the category, tags or author by field name, checked like the screen's) as a new draft version. The featured image is set on the screen only. A published post's live version stays as it is, and the tool never publishes: that is a click on *Publiceren*. When the post changed since `base`, or a `<!-- … -->` line is broken, nothing is saved. The answer is one line with what changed and the new `updatedAt`.
- Both read the Payload login the Blog screen keeps in the OS keychain, with the OS's own tool (`security` on macOS, `secret-tool` on Linux). On Windows MCP cannot read it yet, so sign in on the Blog screen and edit there.
