import "server-only";
import { createHash } from "node:crypto";
import { boothEarnings, lockBooth, showPhone } from "./booths.ts";
import { db } from "./db.ts";
import { cleanPhone } from "./payments.ts";
import { MIN_WITHDRAWAL } from "./types.ts";
import type { OpenWithdrawal, Result } from "./types.ts";

/**
 * Paying DJs. NovaPay can't send money to them, so the DJ asks here and the owner sends it
 * by hand. What's ready is worked out from the songs each time (`boothEarnings`), never stored.
 */

const fail = (error: string) => ({ ok: false as const, error });
const gone = fail("That withdrawal is already settled. Reload the page.");

/** Asks for everything that's ready. Gives back how much that was. */
export async function withdraw(boothId: string, phoneInput: unknown): Promise<Result<number>> {
  const typed = cleanPhone(phoneInput);
  const result = await db().begin(async (sql): Promise<Result<number>> => {
    // Two taps at once would otherwise both see the same money.
    await lockBooth(sql, boothId);
    const [booth] = await sql`select payout_phone from mooziki_booths where id = ${boothId}`;
    if (!booth) return fail("This booth no longer exists.");
    const phone: string | null = booth.payout_phone ?? typed;
    if (!phone) return fail("Enter an M-Pesa number, like 0712 345 678.");
    if (typed && typed !== phone) return fail("This booth already has a number saved. Reload the page to see it.");

    const { ready, withdrawals } = await boothEarnings(sql, boothId);
    if (withdrawals.some((w) => w.state === "requested")) return fail("Your last withdrawal hasn't been sent yet. You can ask again after that.");
    if (ready < MIN_WITHDRAWAL) return fail(`You can withdraw once KSh ${MIN_WITHDRAWAL} is ready.`);

    if (!booth.payout_phone) await sql`update mooziki_booths set payout_phone = ${phone} where id = ${boothId}`;
    await sql`insert into mooziki_withdrawals (booth_id, amount, phone) values (${boothId}, ${ready}, ${phone})`;
    return { ok: true, data: ready };
  });
  return result as Result<number>;
}

/** The owner's key is in the page's address. Without its hash in the settings, nobody is the owner. */
export function isOwner(key: unknown) {
  const hash = process.env.PAYOUTS_KEY_HASH;
  return Boolean(hash) && typeof key === "string" && createHash("sha256").update(key).digest("hex") === hash;
}

/** Oldest first. */
export async function openWithdrawals(): Promise<OpenWithdrawal[]> {
  const rows = await db()<OpenWithdrawal[]>`
    select w.id, b.dj_name as "djName", b.code, w.amount, w.phone, w.created_at as at,
      (select count(*) from mooziki_payments p join mooziki_song_requests r on r.id = p.request_id
        where r.booth_id = b.id and r.status = 'played' and p.state = 'paid')::int as songs,
      (select coalesce(sum(amount), 0) from mooziki_withdrawals s
        where s.booth_id = b.id and s.state = 'sent')::int as "sentBefore"
    from mooziki_withdrawals w join mooziki_booths b on b.id = w.booth_id
    where w.state = 'requested' order by w.created_at`;
  return rows.map((r) => ({ ...r, phone: showPhone(r.phone), at: new Date(r.at).toISOString() }));
}

export interface SentWithdrawal {
  id: string;
  djName: string;
  amount: number;
  receipt: string;
  at: string;
}

export async function sentWithdrawals(): Promise<SentWithdrawal[]> {
  const rows = await db()<SentWithdrawal[]>`
    select w.id, b.dj_name as "djName", w.amount, w.receipt, w.updated_at as at
    from mooziki_withdrawals w join mooziki_booths b on b.id = w.booth_id
    where w.state = 'sent' order by w.updated_at desc limit 30`;
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
}

export async function markSent(id: string, receiptInput: unknown): Promise<Result> {
  const receipt = String(receiptInput ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{8,12}$/.test(receipt)) return fail("Enter the M-Pesa code from the message, like ULSP17OL1Z.");
  try {
    const done = await db()`
      update mooziki_withdrawals set state = 'sent', receipt = ${receipt}, updated_at = now()
      where id::text = ${String(id)} and state = 'requested' returning 1`;
    return done.length ? { ok: true, data: null } : gone;
  } catch (e) {
    // 23505: the code is already on another withdrawal.
    if ((e as { code?: string }).code === "23505") return fail("That M-Pesa code is already used for another withdrawal.");
    throw e;
  }
}

/** The money goes back to what the DJ can withdraw. */
export async function turnDown(id: string): Promise<Result> {
  const done = await db()`
    update mooziki_withdrawals set state = 'turned_down', updated_at = now()
    where id::text = ${String(id)} and state = 'requested' returning 1`;
  return done.length ? { ok: true, data: null } : gone;
}

/** For this withdrawal and every later one. */
export async function changeNumber(id: string, phoneInput: unknown): Promise<Result> {
  const phone = cleanPhone(phoneInput);
  if (!phone) return fail("Enter an M-Pesa number, like 0712 345 678.");
  const done = await db().begin(async (sql) => {
    const [w] = await sql`
      update mooziki_withdrawals set phone = ${phone}
      where id::text = ${String(id)} and state = 'requested' returning booth_id`;
    if (w) await sql`update mooziki_booths set payout_phone = ${phone} where id = ${w.booth_id}`;
    return Boolean(w);
  });
  return done ? { ok: true, data: null } : gone;
}
