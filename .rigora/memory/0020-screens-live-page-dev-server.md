---
status: accepted
date: 2026-12-13
---

# 0020: Echte pagina runs the project's dev script under a guard

**Context.** Plan 0018, step 6: the detail panel of a screen shows the route live from the project's own dev server, only on the user's click, and Rigora stops a server it started when the project closes or the app quits.

**Decision.**
- **Script**: the first of `dev`, `develop`, `start:dev` in package.json, run with the package manager of the lockfile (as Werkwijzen does).
- **Port**: read from the server's own output (the first `http://localhost:<port>` it prints). Rigora sets no `PORT`, so projects that expect their usual port (Payload's server URL) keep it; Next.js moves to the next free port by itself. A server that stops with `EADDRINUSE` gives "Poort … is al in gebruik".
- **Reuse**: before starting, Rigora asks the ports in the script and 3000–3003 for a small file from the project's `public/` (or the app favicon) and compares the bytes. A match is the project's own server: it is used and never stopped by Rigora. Without such a file nothing is reused.
- **Stopping**: the script runs under a guard, the sidecar binary itself in `devguard` mode, in its own process group. The guard checks every second whether the sidecar still lives and otherwise stops the whole tree; Tauri kills the sidecar without warning when the app quits, so the sidecar cannot do this itself. Opening another project stops the servers Rigora started for others (process group on macOS and Linux, `taskkill /T` on Windows).
- **Dynamic routes**: the first same-site link that matches the route on `/`, the route's static parent (`/blog` for `/blog/[slug]`) or `/sitemap.xml`. An optional catch-all shows its parent.
- **Frame**: a 1280 × 800 iframe scaled to the panel, `sandbox="allow-scripts allow-same-origin allow-forms"`. It runs on its own localhost origin, so same-origin does not reach the app; no popups or top navigation. The app CSP allows `frame-src` on localhost only.

**Rejected.** Picking a free port and passing `PORT` (breaks projects whose config names their port); finding a running server by its process' working folder (`lsof`, not on Windows); stopping on window close from the UI (does not run on Cmd+Q or a crash).
