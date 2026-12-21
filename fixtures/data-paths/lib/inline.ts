import { payload } from "./payload";

export async function sendFeedback(text: string) {
  "use server";
  await (await payload()).create({ collection: "feedback", data: { text } });
}
