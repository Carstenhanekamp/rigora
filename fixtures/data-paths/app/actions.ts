"use server";

import { payload } from "@/lib/payload";

export async function subscribe(email: string) {
  await (await payload()).create({ collection: "subscribers", data: { email } });
}
