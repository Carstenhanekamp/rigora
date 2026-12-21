import { payload } from "@/lib/payload";

export async function P4() {
  const { docs } = await (await payload()).find({ collection: "products" });
  return <p>{docs.length}</p>;
}
