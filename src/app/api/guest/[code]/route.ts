import { boothByCode, guestRequests } from "@/lib/booths";
import { guestId } from "@/lib/guest";
import type { GuestView } from "@/lib/types";

export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const booth = await boothByCode((await params).code);
  if (!booth) return Response.json({ error: "No such booth" }, { status: 404 });
  const guest = await guestId();
  const view: GuestView = {
    open: booth.open,
    requests: guest ? await guestRequests(booth.id, guest) : [],
  };
  return Response.json(view, { headers: { "Cache-Control": "private, no-store" } });
}
