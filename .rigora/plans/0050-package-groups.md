---
status: approved
step: done
branch: feat/package-groups
---

# Plan 0050: merged pull requests show, one row per package, and leaks checked again by themselves

Asked for by the user after the first merged task: Rigora still said *Klaar voor review*, and 168 of the 187 issues were leaks in 29 packages.

## 1. A merged pull request ends its task

While the tasks are on screen, the sidecar asks GitHub at most once a minute about tasks with an open PR.

- Merged: the task shows *Gemerged*, and Rigora runs `git fetch`, so the next task starts from the new main. Nothing in the user's folder changes.
- Closed without a merge: the task leaves the list and its issues can be sent again.
- The issues come from the user's own folder. While that folder does not have the merge, the task says so, and its code issues show *Gemerged* instead of *Naar Claude*. Once the merge is in the folder, the scanners the user has run before run once, and only then the mark goes: otherwise solved issues are offered to Claude again. Leaks only do when the task was a package task: a mixed task may have left them.

## 2. One row per package

Leaks of one package version in one lockfile are one issue with `leaks`: the number of leaks, the version that fixes them, and the leaks themselves under *Lekken*. `rigora_list_issues` gives the same rows. Beveiliging keeps one row per finding. *Negeren* ignores the leaks of that moment, so a new leak in the same package shows again.

*Pakketten bijwerken* sends all packages in one task, and waits while such a task or its PR is open. No *Naar Claude* per package: two tasks on one lockfile collide.

## 3. Leaks checked again by themselves

When a lockfile is newer than the last OSV scan, the sidecar runs OSV-Scanner again (only that one, and only after the user has scanned once). After a failed scan it tries again after ten minutes at the earliest.

## 4. Why a button is grey

*Fouten naar Claude* and *Pakketten bijwerken* say why they are off, on hover and to a screen reader.

## 5. Bij Claude stays visible

Above a list longer than the window the block was squeezed to nothing, with its buttons.

## Done

Tests for grouping, merge detection and the lockfile check; docs for Issues, Beveiliging and Taken; checked in the preview.

## Out of scope

Pulling into the user's folder, webhooks from GitHub.
