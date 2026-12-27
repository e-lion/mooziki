import { after } from "next/server";
import { settleReference } from "@/lib/payments";

/**
 * NovaPay calls this when a payment finishes. The message itself is ignored: anyone could
 * send one, so it only makes us check NovaPay's own record of that payment.
 */
export async function POST(_: Request, { params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  if (/^MZ[A-Z0-9]{10}$/.test(reference)) after(() => settleReference(reference));
  return Response.json({ ok: true });
}
