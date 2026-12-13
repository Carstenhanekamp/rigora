---
status: accepted
---

# Deploy state from GitHub Deployments, not host APIs

**Choice**: the Hosting screen reads deploy state from the GitHub Deployments API through `gh`, not from Vercel, Amplify or Coolify APIs.

**Why**: Vercel, Netlify and Amplify already write each deploy (state, address, log link) to GitHub. Reading it there needs no host token, no keychain code, and works the same for every Git-connected host. `gh` is already required for pull requests and CI.

**Limit**: hosts without Git integration (a plain VPS, Coolify without the GitHub app) show no deploy; env variables on the host cannot be compared. Host adapters come when an action needs them (staging wizard, deploy button), with the token in the OS keychain.
