# Blog

The posts of the project's own Payload, edited in Rigora: title, intro, text, URL and meta description, with page checks for search engines and AI. Rigora reads and writes through the project's running dev server, with your own Payload account; it never deploys.

## Before you start

- Start the project's dev server (for example `pnpm dev`). Rigora uses `http://localhost:<port>`, with the port from the `dev` script in `package.json` (`-p`, `--port` or `PORT=`), else 3000.
- Sign in with your Payload e-mail and password, or an API key (when the users collection has `useAPIKey`; Rigora checks it with `/api/users/me` before keeping it). Before any login is sent, Rigora checks that the server on that port is this project's Payload: its `/api/access` must list the posts collection with the fields the index found. Rigora keeps it in the keychain of your computer (macOS Keychain, Windows Credential Manager, Secret Service on Linux), never in a file. *Afmelden* removes it.

## The screen

- **Posts**: concepts and published posts, newest first. A dot marks a post with unsaved changes.
- **Editor**: title, intro (the `excerpt` field) and the text as Markdown: `## heading`, `- list`, `1. list`, `> quote`, `**bold**`, `_italic_`, `` `code` `` and `[link](/path)`. Images, blocks, tables, code blocks, nested lists, underlined and struck-through text stay as they are in Payload and show as a `<!-- upload 1 -->` line; move or delete the line, but edit the content in Payload's admin. Each such line must stay alone on its line and appear once; otherwise Rigora does not save and says why. Unchanged blocks are saved exactly as they were (with their empty paragraphs); an edited block keeps its alignment, indent and link ids. An untouched text is never sent.
- **Headings**: a new heading gets a level the collection's editor allows (`enabledHeadingSizes` in the collection file); when the file does not say, `#` becomes `##`, since the post title is the page's H1. Strikethrough is not offered, because many editors leave it out.
- **Post**: status and date, and the URL slug.
- **Zoekmachines en AI**: the meta description (with the excerpt as fallback in the checks), a SEO and a GEO score, and the checks: title length, meta description, no extra H1, internal links; a short answer at the top, headings as questions, lists, concrete numbers, external sources.
- **Opslaan als concept** saves a draft version and leaves the published one alone. **Publiceren** makes it the published version. A collection without drafts has one *Opslaan*, which saves directly. When the post changed in Payload since you started editing, Rigora does not save; copy your change and choose *Herstellen*.

## Which collection

The first Payload collection with a rich text field and a slug like `posts`, `blog` or `articles`. Fields are found by name: `title`, `slug`, `excerpt` (or `intro`, `summary`, `description`), the rich text field, a `meta` or `seo` group with `description`, and `publishedAt` or `date`. The login goes to the `users` collection.

## Not yet

- New posts, deleting posts, category, tags, author, featured image and alt texts: in Payload's admin.
- A focus keyword and links to a post from other posts.
- *Voorbeeld* and *Concept door Claude*.

## MCP

`rigora_blog` gives one line per post; with `post` (slug or id) its fields, checks and the start of the text as Markdown. It is read only and has no login, so it shows what Payload shows anyone.
