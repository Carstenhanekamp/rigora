// Verouderd (Toestanden board): a refresh failed but earlier data stays, with the time it is from.

// By the error, not navigator.onLine: a machine can be online while the service is not reachable.
// Covers Node's codes, undici's "fetch failed", timeouts, git's messages and the adapters' Dutch texts.
const OFFLINE = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|fetch failed|TimeoutError|timed? ?out|could not resolve host|unable to access|niet bereikbaar|antwoordt niet|geen antwoord|offline/i;
export const isOffline = (error: unknown) => OFFLINE.test(error instanceof Error ? `${error.name} ${error.message}` : String(error));

// "14:05" today, "14 dec 14:05" on an earlier day.
export function standOf(at: number, now = Date.now()) {
  const d = new Date(at);
  const time = d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString("nl-NL", { day: "numeric", month: "short" })} ${time}`;
}

// "Offline · stand van 14:05" for a network failure, "Niet bijgewerkt · stand van 14:05" for any other.
export const staleText = (error: unknown, at?: number, now = Date.now()) => `${isOffline(error) ? "Offline" : "Niet bijgewerkt"}${at ? ` · stand van ${standOf(at, now)}` : ""}`;
