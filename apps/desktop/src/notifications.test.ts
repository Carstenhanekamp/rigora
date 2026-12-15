import { expect, it } from "vitest";
import { decide, type NoticeSettings } from "./notifications.ts";

const on: NoticeSettings = { os: true, build: true, claude: true, security: true, domain: true };

it("shows a notice only when computer notifications and its kind are on", () => {
  const n = { kind: "build", title: "Build mislukt", body: "main" } as const;
  expect(decide(on, [], n)).toEqual([]);
  expect(decide({ ...on, os: false }, [], n)).toBeUndefined();
  expect(decide({ ...on, build: false }, [], n)).toBeUndefined();
});

it("shows a notice with a key once and keeps the last 200 keys", () => {
  const n = { kind: "domain", title: "Domein verloopt bijna", body: "a.nl · over 20 dagen", key: "registration:a.nl:1" } as const;
  const seen = decide(on, [], n)!;
  expect(seen).toEqual(["registration:a.nl:1"]);
  expect(decide(on, seen, n)).toBeUndefined();
  const many = Array.from({ length: 200 }, (_, i) => `k${i}`);
  expect(decide(on, many, n)).toHaveLength(200);
});
