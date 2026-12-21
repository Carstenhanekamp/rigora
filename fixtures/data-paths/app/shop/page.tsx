import { CartBadge } from "@/components/CartBadge";
import { Lookup } from "@/components/Lookup";
import { OrderButton } from "@/components/OrderButton";
import { Subscribe } from "@/components/Subscribe";

export default function ShopPage() {
  return (
    <main>
      <CartBadge />
      <OrderButton />
      <Subscribe />
      <Lookup kind="orders" url="/x" />
    </main>
  );
}
