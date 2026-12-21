import { payload } from "@/lib/payload";

export async function M3() {
  const metrics = await (await payload()).find({ collection: "metrics" });
  return <p>{metrics.totalDocs}</p>;
}
