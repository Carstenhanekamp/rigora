import { Footer, PostList } from "@/components";
import { PostLikes } from "@/components/PostLikes";
import { getFeatured } from "@/lib/featured";

export default async function BlogPage() {
  const featured = await getFeatured();
  return (
    <main>
      <p>{featured.join(", ")}</p>
      <PostList />
      <PostLikes slug="first" />
      <Footer />
    </main>
  );
}
