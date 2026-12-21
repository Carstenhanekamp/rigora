import { getPosts } from "@/lib";

export async function PostList() {
  const { docs } = await getPosts();
  return <ul>{docs.map((d: { id: string; title: string }) => <li key={d.id}>{d.title}</li>)}</ul>;
}
