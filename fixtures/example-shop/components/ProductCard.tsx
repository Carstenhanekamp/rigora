import { Button } from "./Button";

export const ProductCard = ({ name, price }: { name: string; price: number }) => (
  <div>
    <h2>{name}</h2>
    <Button>€ {price}</Button>
  </div>
);
