import "server-only";
import { createHmac, randomInt } from "node:crypto";
import { addRequest, expireOld, lockBooth } from "./booths.ts";
import { db } from "./db.ts";
import { askRefund, sendPrompt } from "./novapay.ts";
import type { Result, Song } from "./types.ts";

/**
 * How money moves. NovaPay's own record is the only proof of a payment or refund;
 * `settleBooth` reads it and moves our rows forward. It can run any number of times,
 * from any number of places at once: every change happens under the booth's lock.
 */

const LETTERS = "BCDFGHJKMNPQRSTVWXZ23456789";
const fail = (error: string) => ({ ok: false as const, error });

/** Payments need every setting, so money is never taken that couldn't be given back. */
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

export async function payToRequest(
  boothId: string,
  guestId: string,
  song: Song,
  phoneInput: unknown,
  amount: number,
  /** Where the request came from, to limit prompts. Null if unknown. */
  address: string | null = null,
): Promise<Result> {
  const phone = cleanPhone(phoneInput);
  if (!phone) return fail("Enter an M-Pesa number, like 0712 345 678.");

  const reference = `MZ${Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`;
  const scramble = (text: string) => createHmac("sha256", process.env.NOVAPAY_APP_KEY!).update(text).digest("hex");
  const phoneHash = scramble(phone);
  const addressHash = address ? scramble(`network ${network(address)}`) : null;
  // Saved before NovaPay is called, so a lost answer can't lose the payment.
  const added = await addRequest(boothId, guestId, song, amount, { reference, phoneHash, addressHash });
  if (!added.ok) return added;
  if (!added.data) return { ok: true, data: null };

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
      if (undone.length)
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

/**
 * Catches one booth up with NovaPay, then sends refunds that are due.
 * `thorough` also rechecks payments given up on days ago; open pages skip that.
 */
export async function settleBooth(boothId: string, { thorough = false, refunds = 3 } = {}) {
  if (!process.env.NOVAPAY_APP_KEY) return;
  if (!thorough) {
    // Every open page asks every few seconds; once every two is plenty.
    if (Date.now() - (lastLook.get(boothId) ?? 0) < 2000) return;
    if (lastLook.size > 1000) lastLook.clear();
    lastLook.set(boothId, Date.now());
    const [open] = await db()`
      select 1 from mooziki_payments p join mooziki_song_requests r on r.id = p.request_id
      where r.booth_id = ${boothId} and (
        p.state in ('starting', 'pending', 'refunding')
        or (p.state = 'failed' and p.created_at > now() - interval '15 minutes')
        or (p.state = 'refund_due' and p.refund_due_at <= now())
        or (p.state = 'paid' and r.status in ('waiting', 'queued', 'expired')
          and r.created_at <= now() - interval '12 hours'))
      limit 1`;
    if (!open) return;
  }
  await readResults(boothId, thorough ? "7 days" : "15 minutes");
  for (let i = 0; i < refunds; i++) if ((await sendRefund(boothId)) !== "sent") return;
}

/** NovaPay says something happened to this payment. Its word isn't taken for it: we look. */
export async function settleReference(reference: string) {
  const [found] = await db()`
    select r.booth_id from mooziki_payments p join mooziki_song_requests r on r.id = p.request_id
    where p.reference = ${reference}`;
  if (found) await settleBooth(found.booth_id, { thorough: true });
}

/** The regular job (vercel.json). Works through every booth with unfinished money until time runs out. */
export async function settleAll(milliseconds: number) {
  const stop = Date.now() + milliseconds;
  const booths = await db()`
    select r.booth_id, min(p.created_at) from mooziki_payments p join mooziki_song_requests r on r.id = p.request_id
    where p.state in ('starting', 'pending', 'refund_due', 'refunding', 'refund_failed')
      or (p.state = 'failed' and p.created_at > now() - interval '7 days')
      or (p.state = 'paid' and r.status <> 'played')
    group by 1 order by 2`;
  let failures = 0;
  // One booth's trouble mustn't hold up everyone else's refunds.
  const attempt = async <T>(boothId: string, work: () => Promise<T>) => {
    try {
      return await work();
    } catch (e) {
      failures++;
      console.error(`Couldn't settle booth ${boothId}:`, e);
      return null;
    }
  };

  for (const { booth_id } of booths) {
    if (Date.now() >= stop) break;
    await attempt(booth_id, () => settleBooth(booth_id, { thorough: true, refunds: 0 }));
  }
  // One refund per booth at a time, so a big night at one doesn't make the others wait.
  let turns = booths.map((b) => b.booth_id as string);
  while (turns.length && Date.now() < stop) {
    const next: string[] = [];
    let busy = false;
    for (const id of turns) {
      const answer = busy || Date.now() >= stop ? "busy" : await attempt(id, () => sendRefund(id));
      if (answer === "busy") busy = true;
      if (answer === "busy" || answer === "sent") next.push(id);
    }
    turns = next;
    // NovaPay takes 30 refunds a minute, so a long list has to wait its turn.
    if (busy && Date.now() < stop) await new Promise((done) => setTimeout(done, 3000));
  }

  // The same payments the README's query lists.
  const [left] = await db()`
    select (count(*) filter (where p.state = 'refund_failed'))::int as failed,
      (count(*) filter (where p.state in ('refund_due', 'refunding') and r.updated_at < now() - interval '2 hours'))::int as stuck,
      (count(*) filter (where p.state = 'failed' and p.failure = 'unconfirmed' and p.created_at > now() - interval '7 days'))::int as unconfirmed
    from mooziki_payments p join mooziki_song_requests r on r.id = p.request_id`;
  return {
    booths: booths.length,
    failures,
    refundsFailed: left.failed as number,
    refundsStuck: left.stuck as number,
    unconfirmed: left.unconfirmed as number,
  };
}

async function readResults(boothId: string, lookBack: string) {
  await db().begin(async (sql) => {
    await lockBooth(sql, boothId);
    await expireOld(sql, boothId);

    const waiting = await sql`
      select p.id, p.request_id, p.state, r.track_id, n.status as result, n.receipt,
        coalesce(r.status = 'paying' and n.amount = p.amount, false) as wanted, p.failure,
        p.created_at <= now() - interval '5 minutes' as overdue
      from mooziki_payments p
      join mooziki_song_requests r on r.id = p.request_id
      left join mooziki.novapay_payments n on n.reference = p.reference
      where r.booth_id = ${boothId} and (p.state in ('starting', 'pending')
        or (p.state = 'failed' and p.created_at > now() - ${lookBack}::interval))
      order by p.created_at`;
    for (const p of waiting) {
      if (p.result === "COMPLETED") {
        // Too late to be played, or not the right amount: send it straight back.
        await sql`
          update mooziki_payments set state = ${p.wanted ? "paid" : "refund_due"}, failure = null,
            receipt = ${p.receipt}, refund_due_at = ${p.wanted ? null : sql`now()`}, updated_at = now()
          where id = ${p.id}`;
        await sql`
          update mooziki_song_requests r set updated_at = now(), status = case
            when not ${p.wanted}::boolean then 'expired'
            when exists (select from mooziki_song_requests q where q.booth_id = r.booth_id
              and q.track_id = r.track_id and q.status = 'queued') then 'queued'
            else 'waiting' end
          where id = ${p.request_id} and status = 'paying'`;
      } else if (p.result === "FAILED" ? p.failure !== "failed" : p.state !== "failed" && p.overdue) {
        await sql`
          update mooziki_payments set state = 'failed', updated_at = now(),
            failure = ${p.result === "FAILED" ? "failed" : "unconfirmed"} where id = ${p.id}`;
      }
    }

    // Songs nobody played in time.
    await sql`
      update mooziki_payments p set state = 'refund_due', refund_due_at = now(), updated_at = now()
      from mooziki_song_requests r
      where r.id = p.request_id and r.booth_id = ${boothId} and p.state = 'paid' and r.status = 'expired'`;

    const refunding = await sql`
      select p.id, p.state, n.status as result,
        p.refund_sent_at <= now() - interval '30 seconds' as answered,
        p.refund_sent_at <= now() - interval '5 minutes' as lost
      from mooziki_payments p
      join mooziki_song_requests r on r.id = p.request_id
      left join mooziki.novapay_refunds n on n.receipt = p.receipt
      where r.booth_id = ${boothId} and p.state in ('refunding', 'refund_failed')`;
    for (const p of refunding) {
      if (p.result === "REVERSED")
        await sql`update mooziki_payments set state = 'refunded', updated_at = now() where id = ${p.id}`;
      else if (p.state !== "refunding") continue;
      // For the first moments this could still be the previous try's result.
      else if ((p.result === "FAILED" || p.result === "TIMED_OUT") && p.answered) await refundFailed(sql, p.id);
      // Never reached M-Pesa. Asking again is safe: NovaPay refunds a receipt once.
      else if ((!p.result || p.result === "REQUESTED") && p.lost)
        await sql`
          update mooziki_payments set state = 'refund_due', refund_due_at = now(), updated_at = now()
          where id = ${p.id}`;
    }
  });
}

type Tx = Parameters<typeof lockBooth>[0];

/** Try again in 5 minutes, then in an hour, then leave it to a person. */
async function refundFailed(sql: Tx, id: string) {
  await sql`
    update mooziki_payments set updated_at = now(),
      state = case when refund_tries >= 3 then 'refund_failed' else 'refund_due' end,
      refund_due_at = now() + case when refund_tries = 1 then interval '5 minutes' else interval '1 hour' end
    where id = ${id} and state = 'refunding'`;
}

async function sendRefund(boothId: string): Promise<"sent" | "none" | "busy"> {
  const claimed = await db().begin(async (sql) => {
    await lockBooth(sql, boothId);
    // One claim at a time everywhere, so the count below holds.
    await sql`select pg_advisory_xact_lock(hashtext('mooziki_refunds'))`;
    const [due] = await sql`
      select p.id, p.receipt from mooziki_payments p join mooziki_song_requests r on r.id = p.request_id
      where r.booth_id = ${boothId} and p.state = 'refund_due' and p.refund_due_at <= now()
        and r.status <> 'played'
      order by p.refund_due_at limit 1`;
    if (!due) return "none" as const;
    if (!due.receipt) {
      // Can't be refunded without a receipt, so a person has to.
      await sql`update mooziki_payments set state = 'refund_failed', updated_at = now() where id = ${due.id}`;
      return "sent" as const;
    }
    const [{ recent }] = await sql`
      select count(*)::int as recent from mooziki_payments where refund_sent_at > now() - interval '1 minute'`;
    if (recent >= 25) return "busy" as const;
    await sql`
      update mooziki_payments set state = 'refunding', refund_tries = refund_tries + 1,
        refund_sent_at = now(), updated_at = now() where id = ${due.id}`;
    return { id: due.id as string, receipt: due.receipt as string };
  });
  if (typeof claimed === "string") return claimed;

  const answer = await askRefund(claimed.receipt);
  if (answer === "done")
    await db()`
      update mooziki_payments set state = 'refunded', updated_at = now()
      where id = ${claimed.id} and state = 'refunding'`;
  else if (answer === "failed") await db().begin((sql) => refundFailed(sql, claimed.id));
  else if (answer === "busy" || answer === "setup")
    await db()`
      update mooziki_payments set state = 'refund_due', refund_tries = refund_tries - 1, updated_at = now(),
        refund_due_at = now() + ${answer === "busy" ? "1 minute" : "10 minutes"}::interval
      where id = ${claimed.id} and state = 'refunding'`;
  return "sent";
}
