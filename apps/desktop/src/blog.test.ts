import type { StructureRoute } from "@rigora/protocol";
import { expect, it } from "vitest";
import { postPath } from "./Blog.tsx";

const route = (path: string, collections: string[]): StructureRoute => ({ path, kind: "page", file: "", client: false, layouts: [], components: [], apis: [], collections });

it("finds a post's page from the route that reads the collection", () => {
  const routes = [route("/", ["posts"]), route("/docs/[...slug]", ["posts"]), route("/blog/[slug]", ["posts"]), route("/shop/[id]", ["products"])];
  expect(postPath(routes, "posts", "eerste post")).toBe("/blog/eerste%20post");
  expect(postPath(routes, "products", "x")).toBe("/shop/x");
  expect(postPath(routes, "posts", undefined)).toBeUndefined();
  expect(postPath(routes, "pages", "x")).toBeUndefined();
});
