# 0056 Preview addresses come from GitHub deployments

Date: 2026-12-15

## Choice
The *Preview* column on the Git screen links the environment URL of the newest GitHub deployment of a branch. Rigora reads the newest 50 deployments in one `gh api graphql` call with the user's own `gh` login, cached for a minute like the other GitHub answers. A deployment belongs to a branch when its commit is the branch head or a commit on the branch's lane, or when its ref is the branch name (Vercel deploys a commit, so its ref is empty). Production environments are skipped; success and inactive both count, because GitHub marks a preview inactive as soon as another branch deploys to the same shared environment, while the address keeps working.

## Options
- Commit statuses (`target_url`): Vercel's status points at its dashboard, not at the preview; it would link the wrong page.
- Host APIs (Vercel, Coolify): one call per host and a key per host; GitHub already has what Vercel, Netlify and most other hosts post.
- GitHub deployments (chosen): one call, no extra key. Hosts that only comment on the pull request (Coolify) show no link yet.
