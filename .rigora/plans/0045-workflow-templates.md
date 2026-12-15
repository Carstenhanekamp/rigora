---
status: approved
step: done
branch: feat/workflow-templates
---

# Plan 0045: Workflow templates

Approved by the lead as part of building the designed boards (board WerkwijzeBewerken: *Sjabloon: Next.js + Payload | Alleen frontend | API-service*).

## Goal

The Werkwijze bewerken screen offers three templates per kind of project. A template sets the checks of the five steps that fit the project; it never touches the rules.

## Data

- `TEMPLATES` in `packages/mcp/src/skillText.ts`: one row per kind with three flags (build, e2e, Payload types). The default skills are parametrised by these flags (`templateSteps(catalog, kind)`), no extra files per template.
  - Next.js + Payload: lint, typecheck, test, e2e, build, `generate:types` (in Bouwen).
  - Alleen frontend: lint, typecheck, test, e2e, build.
  - API-service: lint, typecheck, test; no build, no e2e (and no e2e rule in Testen).
- Only scripts that the project's `package.json` has, through the existing check catalog. The catalog now also knows `build` and `generate:types`.
- Default from the project index (`kindOf`): Payload → Next.js + Payload; Next.js without Payload → Alleen frontend; else API-service.
- `templateOf(steps, catalog)`: the template whose checks the current steps have, or none when they were changed. Steps are matched to the template by their place (Ontwerpen/design … Uitrollen/ship).
- A step with `build` warns instead of repairing (a build often fails on a missing env variable) and gets a rule that says so; checks are matched on their command only, so a hand-written `make build` stays kept text.
- `applyTemplate(steps, template)`: sets only the checks of matched steps (plus warn and the build rule when build is added); every other field (name, when, rules, on, approve, fail, kept text, source) stays. Without steps it is the whole template.
- All of this is pure (no Node), so the screen computes it from the catalog it already has; the `workflow.template` call goes.

## Screen

- Under *Stap toevoegen*: *Sjabloon* with a select (28 px). It shows the matching template, or *Eigen checks* when none matches; disabled when no step has a known place.
- Choosing one changes the editor state only. *Opslaan* writes, *Herstellen* undoes.
- When the current steps match no template, choosing one first asks in a small dialog (*Checks vervangen?*).
- *Begin met de standaard werkwijze* starts with the default template of the project.

## MCP

`rigora_workflow` says the template in its summary line (`template Alleen frontend` or `own checks`). No new tool.

## Tests

Default template from the index, checks limited to existing scripts, applying keeps unrelated fields, the match.

## Docs

`docs/screens/workflows.md`: the Sjabloon choice; *templates per kind of project* leaves Not yet.
