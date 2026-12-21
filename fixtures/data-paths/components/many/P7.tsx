import { getProducts } from "@/lib/products";

export async function P7() {
  const { docs } = await getProducts();
  return <p>{docs.length}</p>;
}
