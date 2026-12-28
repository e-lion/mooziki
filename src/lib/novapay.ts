import "server-only";

/** Calls to NovaPay, our M-Pesa gateway. This asks a real phone for real money. */

// Only tests and the local fake set NOVAPAY_URL.
const base = () => process.env.NOVAPAY_URL || "https://pay.novaworks.pro/api/mpesa";

async function call(path: string, body: object) {
  const response = await fetch(base() + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.NOVAPAY_APP_KEY}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

export type PromptAnswer =
  | { sent: true; checkoutId: string }
  /** Definitely not sent, so nobody can be charged. */
  | { sent: false; why: "busy" | "refused" | "setup" }
  /** The answer was lost. The prompt may be on the phone, so keep looking for a result. */
  | { sent: null };

export async function sendPrompt(prompt: { phone: string; amount: number; reference: string }): Promise<PromptAnswer> {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  try {
    const { status, body } = await call("/stkpush", {
      phone: prompt.phone,
      amount: prompt.amount,
      accountReference: prompt.reference,
      transactionDesc: "Muziki coins",
      // Without a public address nothing is lost: open pages look for the result too.
      ...(host && { callbackUrl: `https://${host}/api/mpesa/${prompt.reference}` }),
    });
    if (status === 200 && body?.ResponseCode === "0") return { sent: true, checkoutId: String(body.CheckoutRequestID) };
    if (status === 429) return { sent: false, why: "busy" };
    if (status === 401 || status === 403) {
      console.error(`NovaPay refused Muziki's key (${status}). Check NOVAPAY_APP_KEY.`);
      return { sent: false, why: "setup" };
    }
    // `details` is M-Pesa's own refusal. Without it, NovaPay never heard back.
    if (status === 400 || body?.details || (status === 200 && body?.ResponseCode)) {
      console.error(`M-Pesa refused prompt ${prompt.reference} (${status}).`);
      return { sent: false, why: "refused" };
    }
    console.error(`NovaPay's answer to prompt ${prompt.reference} was unclear (${status}).`);
    return { sent: null };
  } catch (e) {
    const code = ((e as Error).cause as { code?: string } | undefined)?.code;
    console.error(`NovaPay didn't answer prompt ${prompt.reference}: ${code ?? (e as Error).name}`);
    // It never connected, so nothing was asked for.
    return code === "ECONNREFUSED" || code === "ENOTFOUND" ? { sent: false, why: "setup" } : { sent: null };
  }
}
