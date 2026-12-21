import { getPost } from "@/lib";

// Reads through an imported helper, re-exported by the helper barrel lib/index.ts.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return Response.json(await getPost(id));
}
