import { payload } from "./payload";

export async function getPosts() {
  return (await payload()).find({ collection: "posts" });
}

export async function getPost(id: string) {
  return (await payload()).findByID({ collection: "posts", id });
}
