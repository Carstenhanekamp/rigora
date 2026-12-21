import { payload } from "./payload";

export async function countCart() {
  return (await payload()).count({ collection: "carts" });
}
