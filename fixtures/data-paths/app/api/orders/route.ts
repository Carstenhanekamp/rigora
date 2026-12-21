import { payload } from "@/lib/payload";

export async function GET() {
  return Response.json(await (await payload()).find({ collection: "products" }));
}

export async function POST(request: Request) {
  const data = await request.json();
  return Response.json(await (await payload()).create({ collection: "orders", data }), { status: 201 });
}
