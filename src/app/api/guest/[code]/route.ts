import { after } from "next/server";
import { boothByCode } from "@/lib/booths";
import { guestView } from "@/lib/guest";
import { settleBooth } from "@/lib/payments";

export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const booth = await boothByCode((await params).code);
  if (!booth) return Response.json({ error: "No such booth" }, { status: 404 });
  // Open pages keep payments and returned coins moving, so a missed message from NovaPay is caught.
  after(() => settleBooth(booth.id));
  return Response.json(await guestView(booth), { headers: { "Cache-Control": "private, no-store" } });
}
