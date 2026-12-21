import { payload } from "@/lib/payload";

export async function L5() {
  const logs = await (await payload()).find({ collection: "logs" });
  return <pre>{logs.totalDocs}</pre>;
}
