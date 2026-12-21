import { payload } from "@/lib/payload";
import { CycleA } from "./CycleA";

export async function CycleB() {
  const cycles = await (await payload()).find({ collection: "cycles" });
  return <div>{cycles.totalDocs}<CycleA again /></div>;
}
