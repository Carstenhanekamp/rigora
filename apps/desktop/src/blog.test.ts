import type { StructureRoute } from "@rigora/protocol";
import { expect, it } from "vitest";
import { fillPrompt, postPath } from "./Blog.tsx";

const route = (path: string, collections: string[]): StructureRoute => ({ path, kind: "page", file: "", client: false, layouts: [], components: [], apis: [], collections });

it("finds a post's page from the route that reads the collection", () => {
  const routes = [route("/", ["posts"]), route("/docs/[...slug]", ["posts"]), route("/blog/[slug]", ["posts"]), route("/shop/[id]", ["products"])];
  expect(postPath(routes, "posts", "eerste post")).toBe("/blog/eerste%20post");
  expect(postPath(routes, "products", "x")).toBe("/shop/x");
  expect(postPath(routes, "posts", undefined)).toBeUndefined();
  expect(postPath(routes, "pages", "x")).toBeUndefined();
});

it("asks Claude only for what the post can have", () => {
  const post = { id: "12", title: "Facturen", slug: "facturen", updatedAt: "t" };
  const full = fillPrompt("Shop", "posts", post, "/blog/facturen", "(media-id 5)");
  expect(full).toContain('rigora_blog (post "facturen")');
  expect(full).toContain("findability.keywords, bij de eerste site en het pad /blog/facturen");
  expect(full).toContain("uitgelichte foto (media-id 5)");
  const bare = fillPrompt("Shop", "posts", post);
  expect(bare).toContain("geen paginaroute");
  expect(bare).not.toContain("uitgelichte foto");
});
