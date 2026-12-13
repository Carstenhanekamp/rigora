---
status: accepted
date: 2026-12-13
---

# 0023: recipes are JSON data and never overwrite a file

**Context.** The quick installer (4.4) adds packages and files to the user's project. A recipe could be a script, which can do anything, or a description of the changes.

**Decision.** A recipe is a JSON file in `recipes/` that lists packages, scripts, files to create, lines to append and env names. Rigora turns it into a list of changes, shows that list, and applies exactly that list after the click (a key on the list; when the project changed in between, nothing is applied). Files that exist are never overwritten, env values never go in a file (only names in `.env.example`), packages go in through the project's own package manager, and nothing is committed. The recipes are bundled into the sidecar with JSON imports.

**Why.** Data can be checked and shown completely before anything happens; a script cannot. It also lets a project bring its own recipes later in the same format without running its code.

**Rejected.** Recipes as TypeScript modules or shell scripts (run code we cannot show); merging into existing files (needs a code editor per file type; a manual step says what to add).
