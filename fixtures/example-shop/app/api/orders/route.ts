import config from "@/payload.config";
import { getPayload } from "payload";

export async function GET() {
  const payload = await getPayload({ config });
  return Response.json(await payload.find({ collection: "orders" }));
}

export async function POST(request: Request) {
  return Response.json(await request.json(), { status: 201 });
}
