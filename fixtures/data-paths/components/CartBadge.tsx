"use client";

import { countCart } from "@/lib/cart";

export function CartBadge() {
  const count = () => countCart();
  return <span onClick={count}>Cart</span>;
}
