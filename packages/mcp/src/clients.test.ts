import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { serviceStates } from "./clients.ts";
import { readHosts } from "./hosting.ts";

const state = (s: ReturnType<typeof serviceStates>) => Object.fromEntries(s.map((x) => [x.id, x.reason ? `${x.state}: ${x.reason}` : x.state]));

it("shows each service as connected, not connected or failed", () => {
  expect(state(serviceStates("ok", []))).toEqual({ github: "ok", vercel: "off", homeserver: "off" });
  expect(state(serviceStates("missing", [{ kind: "production", target: "vercel" }]))).toEqual({ github: "error: gh niet gevonden", vercel: "ok", homeserver: "off" });
  expect(state(serviceStates("login", [{ kind: "staging", target: "homeserver" }]))).toMatchObject({ github: "error: niet ingelogd bij gh", homeserver: "error: geen adres ingesteld" });
  expect(serviceStates("ok", [{ kind: "staging", target: "homeserver", url: "https://staging.example.test" }])[2].state).toBe("ok");
  expect(state(serviceStates("ok", new Error("x")))).toMatchObject({ vercel: "error: .rigora/config.json onleesbaar", homeserver: "error: .rigora/config.json onleesbaar" });
});

it("reads the hosts from the project's config and files", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-services-"));
  writeFileSync(join(root, "vercel.json"), "{}");
  expect(state(serviceStates("ok", await readHosts(root)))).toMatchObject({ vercel: "ok", homeserver: "off" });
  mkdirSync(join(root, ".rigora"));
  writeFileSync(join(root, ".rigora", "config.json"), "{ broken");
  expect(state(serviceStates("ok", await readHosts(root).catch((e: Error) => e)))).toMatchObject({ vercel: "error: .rigora/config.json onleesbaar" });
});
