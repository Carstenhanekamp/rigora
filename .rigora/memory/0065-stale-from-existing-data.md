# 0065 Verouderd shows only data that already exists; offline is told by the error

Date: 2026-12-15

## Choice
When a refresh fails, a screen keeps the data it already has: the sidecar's existing caches (findability crawl, domain checks) or what the screen holds in memory for this session (Rybbit numbers per site and period, the time of the last *Ophalen*). No new persistent cache is added for the Verouderd state. Whether it says *Offline* or *Niet bijgewerkt* is decided by the error message (`isOffline` in `apps/desktop/src/states.ts`), not by `navigator.onLine`.

## Why
A new cache of visitor numbers or GitHub answers would be one more place with data on disk and one more thing to keep fresh, for a state that is rare. `navigator.onLine` says only whether there is a network interface; it is true when DNS, the site or the service is down. Only DNS and network errors count as offline: a refused connection, a timeout or an HTTP error can be the site or service itself, and calling that *Offline* would hide the reason (a dead live site is a finding on Vindbaarheid).
