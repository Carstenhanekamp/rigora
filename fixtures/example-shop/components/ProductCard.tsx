"use client";

import { Button } from "./Button";

export const ProductCard = ({ name, price }: { name: string; price: number }) => {
  const order = () => fetch("/api/orders", { method: "POST", body: JSON.stringify({ product: name }) });
  return (
    <div>
      <h2>{name}</h2>
      <Button onClick={order}>€ {price}</Button>
    </div>
  );
};
