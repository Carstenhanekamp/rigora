import { describe, expect, it } from "vitest";
import { isOffline, staleText } from "./states.ts";

describe("isOffline", () => {
  it("knows a computer without DNS or network by its error", () => {
    for (const m of [
      "getaddrinfo ENOTFOUND example.nl",
      "getaddrinfo EAI_AGAIN api.rybbit.io",
      "connect ENETUNREACH 1.2.3.4:443",
      "Geen antwoord van DNS; ben je offline? De vorige controle blijft staan.",
      "No answer from DNS; are you offline? The last check stays.",
      "fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com",
      "ssh: Could not resolve hostname github.com: nodename nor servname provided, or not known",
      "fatal: unable to access 'https://github.com/a/b.git/': Failed to connect to github.com port 443 after 75003 ms: Couldn't connect to server",
    ])
      expect(isOffline(m), m).toBe(true);
  });
  it("does not call the other side's failures offline", () => {
    for (const m of [
      "fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 403",
      "fatal: unable to access 'https://github.com/a/b.git/': SSL certificate problem: certificate has expired",
      "fatal: Authentication failed for 'https://github.com/a/b.git/'",
      "https://voorbeeld.nl is niet bereikbaar: fetch failed",
      "connect ECONNREFUSED 127.0.0.1:3000",
      "read ECONNRESET",
      "Rybbit is niet bereikbaar",
      "Bing antwoordt niet",
      "Rybbit gaf fout 401",
      "Ophalen duurde te lang",
      "The background process stopped.",
    ])
      expect(isOffline(m), m).toBe(false);
  });
});

describe("staleText", () => {
  const now = new Date(2026, 11, 15, 16, 0).getTime();
  it("says offline or not updated, with the time of the data", () => {
    expect(staleText("getaddrinfo ENOTFOUND x.nl", new Date(2026, 11, 15, 14, 5).getTime(), now)).toBe("Offline · as of 14:05");
    expect(staleText("Rybbit gaf fout 500", new Date(2026, 11, 15, 9, 30).getTime(), now)).toBe("Not updated · as of 09:30");
  });
  it("adds the date for an older stand, and leaves the time out when unknown", () => {
    expect(staleText("getaddrinfo ENOTFOUND x.nl", new Date(2026, 11, 14, 14, 5).getTime(), now)).toBe("Offline · as of 14 Dec 14:05");
    expect(staleText("getaddrinfo ENOTFOUND x.nl")).toBe("Offline");
  });
});
