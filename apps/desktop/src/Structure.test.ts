import type { StructureRoute } from "@rigora/protocol";
import { expect, it } from "vitest";
import { touched } from "./Structure.tsx";

it("marks a route changed through its file, a layout or a component", () => {
  const r = { kind: "page", path: "/blog", file: "app/blog/page.tsx", layouts: ["app/layout.tsx"], components: ["components/Card.tsx#Card"], apis: [], collections: [], client: false } as unknown as StructureRoute;
  expect(touched(r, new Set(["app/blog/page.tsx"]))).toBe(true);
  expect(touched(r, new Set(["app/layout.tsx"]))).toBe(true);
  expect(touched(r, new Set(["components/Card.tsx"]))).toBe(true);
  expect(touched(r, new Set(["components/Other.tsx"]))).toBe(false);
});
