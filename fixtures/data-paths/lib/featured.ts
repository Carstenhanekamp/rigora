import { getPosts } from "./posts";
import { formatDate } from "./format";

// A helper of a helper: getPosts has data below it (a gap), formatDate has none.
export async function getFeatured() {
  const { docs } = await getPosts();
  return docs.slice(0, 3).map((d: { date: string }) => formatDate(d.date));
}
