---
status: draft
step: design
branch: none yet
---

# Plan 0073: two limits of the map on Structure

Follow-up of plan 0067 (part B, *As built*). Both limits were left on purpose when the map shipped; this plan fixes
them once a real project shows them or the maintainer picks it up.

## Goal

The map stays readable when API routes call each other, and when the window is narrow.

## Steps

1. **Lines between API routes.** Today every API route → API route line runs on one shared vertical just right of
   the API column (`StructureMap.tsx`, the `s.col === t.col` case), so two of them can look joined and the line
   crosses the stubs of API route → collection lines.
   - Give each such line its own lane (offset per pair, like the lanes between sections and collections).
   - Leave a small gap where it crosses another line, so a crossing never reads as a join.
   - A line from an API route to itself stays left out (already so in `map()`).
2. **Narrow window.** The map canvas has a fixed width, as the graph, and a narrow window cuts off the Collections
   column. Let the canvas scroll sideways when it does not fit, for the map and the graph alike; the columns keep
   their width, so lines keep their geometry.
3. **Fixture.** Add an API route that fetches another API route to `fixtures/data-paths`, so the drawing has a
   screenshot and not only a unit test.
4. **Tests.** Lane per pair (two API → API lines never share x), the fixture's map edges, and a check that the canvas
   scrolls instead of clipping at a narrow width.

## Files

- `apps/desktop/src/StructureMap.tsx`, `apps/desktop/src/Structure.tsx` (canvas width), `apps/desktop/src/StructureMap.test.ts`
- `fixtures/data-paths/` (one new API route), `packages/index/src/paths.test.ts` (expected edges)

## Data model

No change.

## MCP

No change: `rigora_get_structure` with `map: true` already lists API route → API route lines as text.

## Board

None, as plan 0067: screenshots of `fixtures/data-paths`, light and dark, are the acceptance.

## Done when

- Two API → API lines on the map can be told apart, with and without a selection.
- At a window narrower than the three columns, the map and the graph scroll sideways and nothing is cut off.
- Tests pass, screenshots checked, `docs/screens/structure.md` says nothing that is no longer true.

## Out of scope

- Changing what the map shows (sections, lines, lighting): that is plan 0067 and stays as built.
