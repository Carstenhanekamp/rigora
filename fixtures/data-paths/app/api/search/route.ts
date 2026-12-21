import { getPosts } from "@/lib";

export async function GET() {
  return Response.json(await getPosts());
}
