"use client";

export function PostLikes({ slug }: { slug: string }) {
  const load = () => fetch(`/api/posts/${slug}`);
  return <button onClick={load}>Likes</button>;
}
