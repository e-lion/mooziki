import { after } from "next/server";
import { boothByKey, boothView } from "@/lib/booths";
import { settleBooth } from "@/lib/payments";

/** The key comes in a header so it stays out of request logs. */
export async function GET(request: Request) {
  const key = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const booth = await boothByKey(key);
  if (!booth) return Response.json({ error: "No such booth" }, { status: 404 });
  after(() => settleBooth(booth.id));
  return Response.json(await boothView(booth), { headers: { "Cache-Control": "private, no-store" } });
}
