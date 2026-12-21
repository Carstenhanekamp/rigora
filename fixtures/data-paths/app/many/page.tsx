import { P1 } from "@/components/many/P1";
import { P2 } from "@/components/many/P2";
import { P3 } from "@/components/many/P3";
import { P4 } from "@/components/many/P4";
import { P5 } from "@/components/many/P5";
import { P6 } from "@/components/many/P6";
import { P7 } from "@/components/many/P7";
import { getProducts } from "@/lib/products";

export default async function ManyPage() {
  const { docs } = await getProducts();
  return (
    <main>
      {docs.length}
      <P1 />
      <P2 />
      <P3 />
      <P4 />
      <P5 />
      <P6 />
      <P7 />
    </main>
  );
}
