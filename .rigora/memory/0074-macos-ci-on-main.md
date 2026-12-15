# 0074 macOS in CI runs on main, not on every pull request

On 2026-12-15 GitHub had no free macOS runners for hours: jobs were cancelled after 15 minutes in the queue without running a step, which blocked pull requests that were green on Windows and Ubuntu.

Decision: pull requests run on Windows and Ubuntu; every push to main also runs on macOS. macOS is the platform we develop on, so run `pnpm guard`, `pnpm typecheck`, `pnpm test` and `pnpm tauri build --no-bundle` on a Mac before a merge. Without a Mac, start the workflow by hand on the branch (*Run workflow*), which includes macOS. Windows stays on every pull request, because nobody develops on it and it finds real problems.

A new commit on a pull request cancels the run of the commit before it. Runs on main are never cancelled this way.

Cost was no reason: standard runners are free for a public repository.
