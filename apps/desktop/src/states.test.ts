import { describe, expect, it } from "vitest";
import { isOffline, staleText } from "./states.ts";

describe("isOffline", () => {
  it("knows network failures by their error", () => {
    for (const m of [
      "fetch failed",
      "getaddrinfo ENOTFOUND example.nl",
      "connect ECONNREFUSED 127.0.0.1:3000",
      "Rybbit is niet bereikbaar",
      "Bing antwoordt niet",
      "Geen antwoord van DNS; ben je offline? De vorige controle blijft staan.",
      "https://voorbeeld.nl is niet bereikbaar: fetch failed",
      "fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com",
    ])
      expect(isOffline(m), m).toBe(true);
    expect(isOffline(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }))).toBe(true);
  });
  it("does not call other failures offline", () => {
    for (const m of ["Rybbit gaf fout 401", "Ongeldige API-sleutel", "fatal: Authentication failed for 'https://github.com/a/b.git/'", "De achtergrondtaak is gestopt."]) expect(isOffline(m), m).toBe(false);
  });
});

describe("staleText", () => {
  const now = new Date(2026, 11, 15, 16, 0).getTime();
  it("says offline or not updated, with the time of the data", () => {
    expect(staleText("fetch failed", new Date(2026, 11, 15, 14, 5).getTime(), now)).toBe("Offline · stand van 14:05");
    expect(staleText("Rybbit gaf fout 500", new Date(2026, 11, 15, 9, 30).getTime(), now)).toBe("Niet bijgewerkt · stand van 09:30");
  });
  it("adds the date for an older stand, and leaves the time out when unknown", () => {
    expect(staleText("fetch failed", new Date(2026, 11, 14, 14, 5).getTime(), now)).toBe("Offline · stand van 14 dec 14:05");
    expect(staleText("fetch failed")).toBe("Offline");
  });
});
