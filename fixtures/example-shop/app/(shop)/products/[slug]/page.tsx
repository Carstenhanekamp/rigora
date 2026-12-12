import { ProductCard } from "../../../../components/ProductCard";
import { getProduct } from "@/lib/shop";

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await getProduct(slug);
  return <ProductCard name={product?.title ?? slug} price={product?.price ?? 0} />;
}
