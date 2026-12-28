import "server-only";
import { createHash, createHmac, randomInt } from "node:crypto";
import { addPurchase, addRequest, expireOld, lockBooth, type Prompt } from "./booths.ts";
import { credit, returnCoins, spend } from "./coins.ts";
import { db } from "./db.ts";
import { sendPrompt } from "./novapay.ts";
import type { Result, Song } from "./types.ts";

/**
 * How money comes in. M-Pesa only buys coins; coins pay for songs (see coins.ts). NovaPay's
 * own record is the only proof of a payment; `settleBooth` reads it and moves our rows
 * forward. It can run any number of times, from any number of places at once: every change
 * happens under the booth's lock.
 */

const LETTERS = "BCDFGHJKMNPQRSTVWXZ23456789";
const fail = (error: string) => ({ ok: false as const, error });

/** Payments need every setting, so money is never taken without a way to confirm it. */
export function takesPayments(code: string) {
  const { NOVAPAY_APP_KEY, CRON_SECRET, SUPPORT_CONTACT, PAYMENTS_BOOTHS = "" } = process.env;
  if (!NOVAPAY_APP_KEY || !CRON_SECRET || !SUPPORT_CONTACT) return false;
  const booths = PAYMENTS_BOOTHS.split(",").map((b) => b.trim().toUpperCase());
  return booths.includes("ALL") || booths.includes(code);
}

/** 2547XXXXXXXX or 2541XXXXXXXX, however it was typed. Null if it isn't one. */
export function cleanPhone(input: unknown) {
  const digits = String(input ?? "").replace(/[\s().-]/g, "").match(/^(?:\+?254|0)?([17]\d{8})$/);
  return digits ? `254${digits[1]}` : null;
}

/** The same for everyone on one network: an IPv6 network has countless addresses, all with the same first half. */
function network(address: string) {
  if (!address.includes(":") || address.includes(".")) return address;
  const [start, end] = address.split("::").map((half) => half.split(":").filter(Boolean));
  const groups = end ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end] : start;
  return groups.slice(0, 4).map((g) => Number.parseInt(g, 16)).join(":");
}

/** What a prompt needs, or null if that isn't an M-Pesa number. */
async function preparePrompt(phoneInput: unknown, address: string | null): Promise<(Prompt & { phone: string }) | null> {
  const phone = cleanPhone(phoneInput);
  if (!phone) return null;
  const scramble = (text: string) => createHmac("sha256", process.env.NOVAPAY_APP_KEY!).update(text).digest("hex");
  // Not with NovaPay's key: that can change, and coins have to outlive it.
  const [{ salt }] = await db()`select salt from mooziki_salt`;
  return {
    phone,
    reference: `MZ${Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`,
    phoneHash: scramble(phone),
    walletHash: createHash("sha256").update(salt + phone).digest("hex"),
    addressHash: address ? scramble(`network ${network(address)}`) : null,
  };
}

/** Requests a song with the guest's coins. If they're short, M-Pesa is asked for the rest. */
export async function payToRequest(
  boothId: string,
  guestId: string,
  song: Song,
  phoneInput: unknown,
  price: number,
  /** Where the request came from, to limit prompts. Null if unknown. */
  address: string | null = null,
  shown: number | null = null,
): Promise<Result> {
  const prompt = await preparePrompt(phoneInput, address);
  // Saved before NovaPay is called, so a lost answer can't lose the payment.
  const added = await addRequest(boothId, guestId, song, price, { shown, prompt });
  if (!added.ok) return added;
  if (!added.data?.due) return { ok: true, data: null };
  return ask(boothId, prompt!, added.data.due);
}

/** Coins come in whole songs, so none are left over. */
export const packs = (price: number) => [3, 5, 10].map((songs) => songs * price);

export async function buyCoins(
  boothId: string,
  guestId: string,
  coins: number,
  phoneInput: unknown,
  price: number,
  address: string | null = null,
): Promise<Result> {
  if (!packs(price).includes(coins)) return fail("Pick how many coins you want.");
  const prompt = await preparePrompt(phoneInput, address);
  if (!prompt) return fail("Enter an M-Pesa number, like 0712 345 678.");
  const added = await addPurchase(boothId, guestId, coins, prompt);
  return added.ok ? ask(boothId, prompt, coins) : added;
}

/** Sends the prompt for a saved payment, and undoes the payment if it certainly wasn't sent. */
async function ask(boothId: string, { phone, reference }: { phone: string; reference: string }, amount: number): Promise<Result> {
  const answer = await sendPrompt({ phone, amount, reference });
  if (answer.sent) {
    await db()`
      update mooziki_payments set checkout_id = ${answer.checkoutId}, updated_at = now(),
        state = case when state = 'starting' then 'pending' else state end
      where reference = ${reference}`;
  } else if (answer.sent === false) {
    await db().begin(async (sql) => {
      await lockBooth(sql, boothId);
      const undone = await sql`
        update mooziki_payments set state = 'failed', updated_at = now(),
          failure = ${answer.why === "refused" ? "failed" : "not_sent"}
        where reference = ${reference} and state = 'starting' returning request_id`;
      if (undone[0]?.request_id)
        await sql`
          update mooziki_song_requests set status = 'expired', updated_at = now()
          where id = ${undone[0].request_id} and status = 'paying'`;
    });
    if (answer.why === "busy") return fail("Lots of people are paying right now. Try again in a minute.");
    if (answer.why === "refused") return fail("M-Pesa couldn't send a prompt to that number. Check it and try again.");
    return fail("Payments aren't working right now. You haven't been charged.");
  }
  return { ok: true, data: null };
}

const lastLook = new Map<string, number>();

/** Coins that should be back with their guest: skipped or expired songs that still hold them. */
const owed = (sql: ReturnType<typeof db>) => sql`(r.coins > 0 and (r.status = 'expired'
    or (r.status = 'skipped' and r.updated_at <= now() - interval '1 minute')
    or (r.status in ('waiting', 'queued') and r.created_at <= now() - interval '12 hours'))
  and not exists (select from mooziki_coins c where c.request_id = r.id and c.kind = 'returned'))`;

/**
 * Catches one booth up with NovaPay, then returns the coins of songs that weren't played.
 * `thorough` also rechecks payments given up on days ago; open pages skip that.
 */
export async function settleBooth(boothId: string, { thorough = false } = {}) {
  if (!thorough) {
    // Every open page asks every few seconds; once every two is plenty.
    if (Date.now() - (lastLook.get(boothId) ?? 0) < 2000) return;
    if (lastLook.size > 1000) lastLook.clear();
    lastLook.set(boothId, Date.now());
    const [open] = await db()`
      select 1 where exists (select from mooziki_payments where booth_id = ${boothId} and (state in ('starting', 'pending')
          or (state = 'failed' and created_at > now() - interval '15 minutes')))
        or exists (select from mooziki_song_requests r where r.booth_id = ${boothId} and ${owed(db())})`;
    if (!open) return;
  }
  await db().begin(async (sql) => {
    await lockBooth(sql, boothId);
    await expireOld(sql, boothId);
    await readResults(sql, boothId, thorough ? "7 days" : "15 minutes");
    await returnCoins(sql, boothId);
  });
}

/** NovaPay says something happened to this payment. Its word isn't taken for it: we look. */
export async function settleReference(reference: string) {
  const [found] = await db()`select booth_id from mooziki_payments where reference = ${reference} and booth_id is not null`;
  if (found) await settleBooth(found.booth_id, { thorough: true });
}

/** The regular job (vercel.json). Works through every booth with something unfinished until time runs out. */
export async function settleAll(milliseconds: number) {
  const stop = Date.now() + milliseconds;
  const booths = await db()`
    select booth_id from mooziki_payments where booth_id is not null and (state in ('starting', 'pending')
      or (state = 'failed' and created_at > now() - interval '7 days'))
    union select r.booth_id from mooziki_song_requests r where ${owed(db())}`;
  let failures = 0;
  for (const { booth_id } of booths) {
    if (Date.now() >= stop) break;
    // One booth's trouble mustn't hold up everyone else's coins.
    try {
      await settleBooth(booth_id, { thorough: true });
    } catch (e) {
      failures++;
      console.error(`Couldn't settle booth ${booth_id}:`, e);
    }
  }
  // The same payments the README's query lists.
  const [left] = await db()`
    select count(*)::int as unconfirmed from mooziki_payments
    where state = 'failed' and failure = 'unconfirmed' and created_at > now() - interval '7 days'`;
  return { booths: booths.length, failures, unconfirmed: left.unconfirmed as number };
}

async function readResults(sql: Parameters<typeof lockBooth>[0], boothId: string, lookBack: string) {
  const waiting = await sql`
    select p.id, p.guest_id, p.wallet_hash, p.request_id, p.state, p.failure, n.status as result, n.receipt,
      floor(coalesce(n.amount, p.amount))::int as amount, p.created_at <= now() - interval '5 minutes' as overdue
    from mooziki_payments p left join mooziki.novapay_payments n on n.reference = p.reference
    where p.booth_id = ${boothId} and (p.state in ('starting', 'pending')
      or (p.state = 'failed' and p.created_at > now() - ${lookBack}::interval))
    order by p.created_at`;
  for (const p of waiting) {
    if (p.result === "COMPLETED") {
      // Whatever arrived becomes coins, even late or for an odd amount.
      await credit(sql, { id: p.id, guestId: p.guest_id, walletHash: p.wallet_hash, amount: p.amount });
      await sql`
        update mooziki_payments set state = 'paid', failure = null, receipt = ${p.receipt}, updated_at = now()
        where id = ${p.id}`;
      const [request] = await sql`
        select id, fee_amount, exists (select from mooziki_song_requests q where q.booth_id = r.booth_id
          and q.track_id = r.track_id and q.status = 'queued') as queued
        from mooziki_song_requests r where id = ${p.request_id} and status = 'paying'`;
      if (request) {
        const sent = await spend(sql, p.guest_id, request.id, request.fee_amount);
        await sql`
          update mooziki_song_requests set updated_at = now(),
            status = ${sent ? (request.queued ? "queued" : "waiting") : "expired"} where id = ${request.id}`;
      }
    } else if (p.result === "FAILED" ? p.failure !== "failed" : p.state !== "failed" && p.overdue) {
      await sql`
        update mooziki_payments set state = 'failed', updated_at = now(),
          failure = ${p.result === "FAILED" ? "failed" : "unconfirmed"} where id = ${p.id}`;
    }
  }
}
