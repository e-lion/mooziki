/**
 * A pretend NovaPay for this computer: same answers and records, no phones, no money.
 * `npm run fake:novapay` runs it for the app. Numbers ending in 1 cancel, 2 never answer,
 * 3 are refused; the rest pay after a few seconds. Tests drive it by hand.
 */
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

export async function fakeNovaPay({ port = 0, auto = false } = {}) {
  const url = new URL(process.env.OWNER_DATABASE_URL ?? process.env.DATABASE_URL ?? "");
  // It writes to NovaPay's tables, so it must never meet the real ones.
  if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("The fake only works with a local database.");
  const sql = postgres(url.href, { max: 3, onnotice: () => {} });

  const fake = {
    sql,
    url: "",
    prompts: [] as { phone: string; amount: number; reference: string }[],
    /** Set this to make the next calls go wrong. */
    prompt: "ok" as "ok" | "refused" | "busy" | "lost",

    async finish(reference: string, result: "COMPLETED" | "FAILED", amount?: number) {
      const receipt = result === "COMPLETED" ? `F${randomBytes(5).toString("hex").toUpperCase().slice(0, 9)}` : null;
      const [row] = await sql`
        update novapay_mpesa_transactions set status = ${result}, receipt_number = ${receipt},
          amount = coalesce(${amount ?? null}, amount)
        where account_reference = ${reference} and status = 'PENDING' returning client_callback_url as url`;
      if (row?.url) await fetch(row.url, { method: "POST", body: "{}" }).catch(() => {});
      return receipt;
    },
    async stop() {
      server.close();
      server.closeAllConnections();
      await sql.end();
    },
  };

  const server = createServer(async (request, response) => {
    const answer = (status: number, body: object) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text || "{}");

    if (request.url === "/stkpush") {
      const prompt = { phone: body.phone, amount: body.amount, reference: body.accountReference };
      if (fake.prompt === "busy") return answer(429, { error: "Too many" });
      if (fake.prompt === "refused" || (auto && body.phone.endsWith("3")))
        return answer(500, { error: "Failed to initiate STK Push", details: { errorMessage: "Invalid PhoneNumber" } });
      fake.prompts.push(prompt);
      const checkout = `ws_CO_${randomBytes(8).toString("hex")}`;
      await sql`
        insert into novapay_mpesa_transactions
          (checkout_request_id, amount, phone_number, status, account_reference, app_id, client_callback_url)
        values (${checkout}, ${prompt.amount}, ${prompt.phone}, 'PENDING', ${prompt.reference}, 'mooziki', ${body.callbackUrl ?? null})`;
      if (auto && !body.phone.endsWith("2"))
        setTimeout(() => fake.finish(prompt.reference, body.phone.endsWith("1") ? "FAILED" : "COMPLETED"), 6000);
      if (fake.prompt === "lost") return request.socket.destroy();
      return answer(200, { ResponseCode: "0", CheckoutRequestID: checkout });
    }

    answer(404, {});
  });
  await new Promise<void>((ready) => server.listen(port, "127.0.0.1", ready));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fake;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(`Fake NovaPay on ${(await fakeNovaPay({ port: 4001, auto: true })).url}`);
