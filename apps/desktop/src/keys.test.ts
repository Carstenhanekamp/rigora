import { API_KEYS } from "@rigora/adapters";
import { expect, it } from "vitest";
import { KEY_SERVICES } from "./keys.ts";

it("has six services with unique keychain names, the same as the sidecar and MCP use", () => {
  expect(KEY_SERVICES).toHaveLength(6);
  expect(new Set(KEY_SERVICES.map((s) => s.keychain)).size).toBe(6);
  expect(Object.fromEntries(KEY_SERVICES.map((s) => [s.id, s.keychain]))).toEqual(API_KEYS);
  for (const s of KEY_SERVICES) {
    expect(s.steps.length).toBeGreaterThan(2);
    expect(s.console.url).toMatch(/^https:\/\//);
  }
});
