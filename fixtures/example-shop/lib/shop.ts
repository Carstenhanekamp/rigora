import config from "@/payload.config";
import { getPayload } from "payload";

export async function getProduct(slug: string) {
  const payload = await getPayload({ config });
  const { docs } = await payload.find({ collection: "products", where: { slug: { equals: slug } }, limit: 1 });
  return docs[0];
}

export async function getSettings() {
  const payload = await getPayload({ config });
  return payload.findGlobal({ slug: "settings" });
}
