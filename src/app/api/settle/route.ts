import { settleAll } from "@/lib/payments";

export const maxDuration = 300;

/** The regular job in vercel.json. Vercel sends CRON_SECRET with it. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return Response.json({ error: "Not allowed" }, { status: 401 });
  const summary = await settleAll(240_000);
  if (summary.failures || summary.refundsFailed || summary.refundsStuck || summary.unconfirmed)
    console.error("Some payments need a look. See the README.", summary);
  return Response.json(summary, { status: summary.failures ? 500 : 200 });
}
