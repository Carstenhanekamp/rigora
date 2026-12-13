---
status: accepted
date: 2026-12-13
---

# 0020: Echte pagina runs the project's dev script under a guard

**Context.** Plan 0018, step 6: the detail panel of a screen shows the route live from the project's own dev server, only on the user's click, and Rigora stops a server it started when the project closes or the app quits.

**Decision.**
- **Script**: the first of `dev`, `develop`, `start:dev` in package.json, run with the package manager of the lockfile (as Werkwijzen does).
- **Port**: read from the server's own output (its `Local:` line, else the first `http://localhost:<port>`). Rigora sets no `PORT`, so projects that expect their usual port (Payload's server URL) keep it; Next.js moves to the next free port by itself. A server that stops with `EADDRINUSE` or "already in use" gives "Poort … is al in gebruik"; Next.js' "Port 3000 is in use, using 3001" does not.
- **Reuse**: before starting, Rigora asks the ports in the script and 3000–3003 for up to three files from the project's `public/` and compares the bytes; all must match. Template files (`next.svg`, `vercel.svg`, `file.svg`, `globe.svg`, `window.svg`, favicons, `robots.txt`) and dotfiles never count, because every project from a template serves the same ones. Without a file of its own the project is never matched and Rigora starts its own server. A match is used, never stopped by Rigora, and checked again every time it is used. Two checkouts of the same project still match each other.
- **Stopping**: the script runs under a guard, the sidecar binary itself in `devguard` mode, in its own process group. The guard checks every second whether the sidecar still lives and otherwise stops the whole tree; Tauri kills the sidecar without warning when the app quits, so the sidecar cannot do this itself. Opening another project, or *Annuleren* while starting, stops the servers Rigora started (SIGTERM to the process group, SIGKILL three seconds later, on macOS and Linux; `taskkill /T /F` on Windows). A server of Rigora's whose process lives is not stopped for answering slowly.
- **Dynamic routes**: the first same-site link that matches the route on `/`, the route's static parent (`/blog` for `/blog/[slug]`) or `/sitemap.xml`. An optional catch-all shows its parent.
- **Frame**: a 1280 × 800 iframe scaled to the panel, `sandbox="allow-scripts allow-same-origin allow-forms"`. It runs on its own localhost origin, so same-origin does not reach the app; no popups or top navigation. The app CSP allows `frame-src` on localhost only. A page that sends `X-Frame-Options` or `frame-ancestors` shows its address instead.

**Rejected.** Picking a free port and passing `PORT` (breaks projects whose config names their port); finding a running server by its process' working folder (`lsof`, not on Windows); stopping on window close from the UI (does not run on Cmd+Q or a crash).
