// Verouderd (Toestanden board): a refresh failed but earlier data stays, with the time it is from.

// By the error, not navigator.onLine: a machine can be online while the service is not reachable.
// Only failures of this computer's own connection (no DNS, no network). A refused or silent server, a timeout,
// an HTTP or TLS error or a bare "fetch failed" may be the other side: Niet bijgewerkt, with the reason shown.
const OFFLINE = /ENOTFOUND|EAI_AGAIN|ENETUNREACH|could not resolve host|failed to connect|couldn't connect|ben je offline/i;
export const isOffline = (error: unknown) => OFFLINE.test(error instanceof Error ? `${error.name} ${error.message}` : String(error));

// "14:05" today, "14 dec 14:05" on an earlier day.
export function standOf(at: number, now = Date.now()) {
  const d = new Date(at);
  const time = d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString("nl-NL", { day: "numeric", month: "short" })} ${time}`;
}

// "Offline · stand van 14:05" for a network failure, "Niet bijgewerkt · stand van 14:05" for any other.
export const staleText = (error: unknown, at?: number, now = Date.now()) => `${isOffline(error) ? "Offline" : "Niet bijgewerkt"}${at ? ` · stand van ${standOf(at, now)}` : ""}`;
