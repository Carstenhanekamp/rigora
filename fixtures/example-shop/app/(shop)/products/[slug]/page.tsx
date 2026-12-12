import { ProductCard } from "../../../../components/ProductCard";

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ProductCard name={slug} price={10} />;
}
