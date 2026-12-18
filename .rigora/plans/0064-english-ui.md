---
status: approved
step: build
branch: feat/english
---

# Plan 0064: the app in English

Goal: every text a user or an AI tool reads is English: screens, notices, issue titles and fixes, MCP answers, the
prompts Rigora gives Claude, the native menu and the docs. Decision 0096.

## Steps

1. Screens (`apps/desktop/src`), in four parts with no file in two parts. Dates and numbers use the `en-GB` locale
   (day before month, 24-hour clock) instead of `nl-NL`.
2. Packages (`core`, `index`, `checks`, `mcp`, `adapters`), the sidecar and the Rust menu (`src-tauri/src/menu.rs`).
3. Tests that check a text follow the new text.
4. Docs: `docs/screens/*.md`, `docs/*.md`, AGENTS.md section 8 ("English UI"), the README (no "Dutch for now",
   screenshots taken again).

## Rules

- Change text only, never behaviour. A Dutch string that is compared, stored or used as a key stays unless every
  place that reads it changes with it (old values in `.rigora/` or `localStorage` keep working).
- Text about a user's website (its language, the questions an AI test asks about it) keeps following that site.
- Same tone as now: short, plain, sentence case, no exclamation marks. "You", never "the user".
- Fixture data (`fixtures/`) is example content and stays as it is.

## Glossary

Use these words everywhere; a text that names a button uses the button's English label.

| Dutch | English |
|---|---|
| Overzicht | Overview |
| Structuur | Structure |
| Componenten | Components |
| Geheugen | Memory |
| Werkwijzen | Workflows |
| Git en omgevingen | Git and environments |
| Domeinen | Domains |
| Beveiliging | Security |
| Vindbaarheid | Findability |
| Bezoekers | Visitors |
| Pakketten | Packages |
| MCP en AI-tools | MCP and AI tools |
| Instellingen | Settings |
| Bouwen en uitrollen (nav group) | Build and ship |
| Groei en content (nav group) | Growth and content |
| AI en koppelingen (nav group) | AI and connections |
| Ontwerpen / Bouwen / Uitrollen (profiles) | Design / Build / Ship |
| Naar Claude | Send to Claude |
| Fouten naar Claude | Send errors to Claude |
| Kopieer opdracht | Copy prompt |
| Bij Claude / Taken bij Claude | With Claude / Claude tasks |
| Aandacht nodig | Needs attention |
| Fouten / Waarschuwingen | Errors / Warnings |
| Negeren / Genegeerd | Ignore / Ignored |
| Opslaan | Save |
| Publiceren / Offline halen | Publish / Unpublish |
| Gepubliceerd / Concept | Published / Draft |
| Bekijk op site | View on site |
| Dupliceren | Duplicate |
| Verwijderen | Delete |
| Versies / Terugzetten | Versions / Restore |
| Laat Claude aanvullen | Let Claude fill in |
| Groot openen | Open large |
| Meer | More |
| Lokaal / Productie / Staging | Local / Production / Staging |
| Inloggen / Afmelden | Sign in / Sign out |
| Verbinden / Verbonden | Connect / Connected |
| Opnieuw indexeren / Index actueel | Reindex / Index up to date |
| Opnieuw proberen | Try again |
| Annuleren / Sluiten | Cancel / Close |
| Overslaan / Verder / Terug | Skip / Next / Back |
| Kiezen… | Choose… |
| Zoeken | Search |
| Open in editor | Open in editor |
| Project toevoegen… / Project wisselen | Add project… / Switch project |
| Mislukt / Bezig / Klaar | Failed / Running / Done |
| zojuist / N min geleden | just now / N min ago |
| Gewijzigd | Changed |
| Besluit / Besluiten | Decision / Decisions |
| Omgeving / Omgevingen | Environment / Environments |
| Werkwijze | Workflow |

## Done when

No Dutch text left in the files above (a grep for common Dutch words finds only fixtures, Payload labels given in a
user's own config, and comments), typecheck, tests, guard and `pnpm tauri build --no-bundle` pass, and the README
screenshots show the English app.

## Out of scope

A language switch (Dutch as a second language), translating old task logs or plans in `.rigora/`.
