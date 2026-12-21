"use client";

import { subscribe } from "@/app/actions";
import { sendFeedback } from "@/lib/inline";

export function Subscribe() {
  return (
    <form action={() => subscribe("a@b.c")}>
      <button onClick={() => sendFeedback("hi")}>Subscribe</button>
    </form>
  );
}
