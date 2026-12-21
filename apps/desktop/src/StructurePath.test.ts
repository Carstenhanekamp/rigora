import type { PathEdge } from "@rigora/protocol";
import { expect, it } from "vitest";
import { lightTo } from "./StructurePath.tsx";

const edge = (from: string, to: string, crosses = false): PathEdge => ({ from, to, crosses });

it("lights every line on a route from the page to the target, not only the listed paths", () => {
  // fixtures/data-paths /many: seven components and the page's own helper reach products; the hop list stops at 6.
  const parts = ["P1", "P2", "P3", "P4", "P5", "P6", "P7"].map((p) => `c:components/many/${p}.tsx#${p}`);
  const edges = [...parts.flatMap((c) => [edge("page:/many", c), edge(c, "col:products")]), edge("page:/many", "col:products"), edge("page:/many", "c:components/Header.tsx#Header")];
  const lit = lightTo(edges, "page:/many", "col:products");
  expect(lit.edges).toEqual(new Set([...parts.flatMap((c) => [`page:/many>${c}`, `${c}>col:products`]), "page:/many>col:products"]));
  expect(lit.nodes.has("c:components/Header.tsx#Header")).toBe(false); // reaches no data
});

it("lights through an API route and leaves lines to other targets dark", () => {
  const edges = [
    edge("page:/shop", "c:components/Order.tsx#Order"),
    edge("c:components/Order.tsx#Order", "api:/api/orders", true),
    edge("api:/api/orders", "col:orders"),
    edge("page:/shop", "c:components/Cart.tsx#Cart"),
    edge("c:components/Cart.tsx#Cart", "col:carts"),
  ];
  expect(lightTo(edges, "page:/shop", "col:orders").edges).toEqual(new Set(["page:/shop>c:components/Order.tsx#Order", "c:components/Order.tsx#Order>api:/api/orders", "api:/api/orders>col:orders"]));
  expect(lightTo(edges, "page:/shop", "col:missing").edges.size).toBe(0);
});
