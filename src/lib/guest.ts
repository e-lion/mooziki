import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { type Booth, guestRequests } from "./booths";
import { balance } from "./coins";
import { db } from "./db";
import { packs, takesPayments } from "./payments";
import type { GuestView } from "./types";

export const GUEST_COOKIE = "muziki_guest";

/** The random id this phone was given with its first request, if any. */
export async function guestId() {
  const value = (await cookies()).get(GUEST_COOKIE)?.value;
  return value && /^[0-9a-f-]{36}$/.test(value) ? value : null;
}

/** The same id, made now if there isn't one. Renewed each time, because it's what holds their coins. */
export async function ensureGuest() {
  const guest = (await guestId()) ?? randomUUID();
  (await cookies()).set(GUEST_COOKIE, guest, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    // The longest browsers allow.
    maxAge: 60 * 60 * 24 * 400,
    path: "/",
  });
  return guest;
}

async function latestPurchase(guest: string): Promise<GuestView["buying"]> {
  const [row] = await db()`
    select amount as coins, case when state in ('starting', 'pending') then 'pending' when state = 'failed' then failure else 'done' end as state
    from mooziki_payments where guest_id = ${guest} and request_id is null and failure is distinct from 'not_sent'
      and created_at > now() - interval '15 minutes' order by created_at desc limit 1`;
  return row ? { coins: row.coins, state: row.state } : null;
}

export function requestFee() {
  const fee = Number.parseInt(process.env.NEXT_PUBLIC_BASE_FEE ?? "", 10);
  return Number.isFinite(fee) && fee >= 0 ? fee : 99;
}

export async function guestView(booth: Booth): Promise<GuestView> {
  const guest = await guestId();
  const paid = takesPayments(booth.code);
  const price = paid ? requestFee() : 0;
  const [requests, coins, buying] = guest
    ? await Promise.all([guestRequests(booth.id, guest), balance(db(), guest), latestPurchase(guest)])
    : [[], 0, null];
  return {
    open: booth.open,
    price,
    coins,
    packs: price ? packs(price) : [],
    buying,
    contact: process.env.SUPPORT_CONTACT || null,
    requests,
  };
}
