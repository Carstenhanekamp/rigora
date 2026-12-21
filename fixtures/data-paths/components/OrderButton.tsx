"use client";

export function OrderButton() {
  const order = () => fetch("/api/orders", { method: "POST", body: "{}" });
  return <button onClick={order}>Order</button>;
}
