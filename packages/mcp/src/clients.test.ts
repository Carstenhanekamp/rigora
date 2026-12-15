import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { serviceStates } from "./clients.ts";
import { readHosts } from "./hosting.ts";

const state = (s: ReturnType<typeof serviceStates>) => Object.fromEntries(s.map((x) => [x.id, x.reason ? `${x.state}: ${x.reason}` : x.state]));

it("shows GitHub and only the hosts the project uses", () => {
  expect(state(serviceStates("ok", []))).toEqual({ github: "ok", none: "off" });
  expect(state(serviceStates("missing", [{ kind: "production", target: "vercel" }, { kind: "preview", target: "vercel" }]))).toEqual({ github: "error: gh niet gevonden", vercel: "ok" });
  expect(state(serviceStates("login", [{ kind: "staging", target: "homeserver" }]))).toEqual({ github: "error: niet ingelogd bij gh", homeserver: "error: geen adres ingesteld" });
  expect(state(serviceStates("ok", [{ kind: "staging", target: "homeserver", url: "https://staging.example.test" }, { kind: "production", target: "amplify" }]))).toEqual({ github: "ok", homeserver: "ok", amplify: "ok" });
  expect(serviceStates("ok", [{ kind: "production", target: "amplify" }])[1].name).toBe("AWS Amplify");
  expect(state(serviceStates("ok", new Error("x")))).toEqual({ github: "ok", none: "error: .rigora/config.json onleesbaar" });
});

it("reads the hosts from the project's config and files", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-services-"));
  writeFileSync(join(root, "vercel.json"), "{}");
  expect(state(serviceStates("ok", await readHosts(root)))).toEqual({ github: "ok", vercel: "ok" });
  mkdirSync(join(root, ".rigora"));
  writeFileSync(join(root, ".rigora", "config.json"), "{ broken");
  expect(state(serviceStates("ok", await readHosts(root).catch((e: Error) => e)))).toEqual({ github: "ok", none: "error: .rigora/config.json onleesbaar" });
});
