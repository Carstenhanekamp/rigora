import { payload } from "@/lib/payload";

export async function P3() {
  const { docs } = await (await payload()).find({ collection: "products" });
  return <p>{docs.length}</p>;
}
