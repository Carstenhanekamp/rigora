import { getProducts } from "@/lib/products";

export async function P5() {
  const { docs } = await getProducts();
  return <p>{docs.length}</p>;
}
