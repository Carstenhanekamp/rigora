import { payload } from "./payload";

export async function getProducts() {
  return (await payload()).find({ collection: "products" });
}
