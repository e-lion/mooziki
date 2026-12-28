import "server-only";
import type { TransactionSql } from "postgres";
import type { db } from "./db.ts";

/**
 * Coins, at KSh 1 each. `mooziki_coins` lists every one bought, spent and returned, and a
 * balance is always its sum. A guest's browser can use the wallet of every number that has
 * paid from it. Take the booth's lock before a wallet's, never the other way round.
 */

export async function balance(sql: ReturnType<typeof db> | TransactionSql, guestId: string) {
  const [{ coins }] = await sql`
    select coalesce(sum(c.amount), 0)::int as coins
    from mooziki_wallet_guests g join mooziki_coins c on c.wallet_id = g.wallet_id where g.guest_id = ${guestId}`;
  return coins as number;
}

/** Nobody else can spend these coins until this transaction ends. */
async function lockWallets(sql: TransactionSql, guestId: string) {
  // Always in the same order, so two spenders can't wait for each other.
  const wallets = await sql`select wallet_id as id from mooziki_wallet_guests where guest_id = ${guestId} order by wallet_id`;
  for (const w of wallets) await sql`select pg_advisory_xact_lock(hashtextextended(${`wallet ${w.id}`}, 0))`;
  return wallets.map((w) => w.id as string);
}

/** What's missing for `price`. Zero means `spend` will work in this same transaction. */
export async function shortfall(sql: TransactionSql, guestId: string, price: number) {
  await lockWallets(sql, guestId);
  return Math.max(0, price - (await balance(sql, guestId)));
}

/** Pays for a request, from more than one wallet if it has to. False if there aren't enough coins. */
export async function spend(sql: TransactionSql, guestId: string, requestId: string, price: number) {
  const ids = await lockWallets(sql, guestId);
  const wallets = await sql`
    select wallet_id as id, sum(amount)::int as coins from mooziki_coins
    where wallet_id = any(${ids}::uuid[]) group by 1 having sum(amount) > 0 order by 2 desc, 1`;
  if (wallets.reduce((sum, w) => sum + w.coins, 0) < price) return false;
  let left = price;
  for (const w of wallets) {
    const take = Math.min(left, w.coins);
    if (!take) break;
    await sql`insert into mooziki_coins (wallet_id, kind, amount, request_id) values (${w.id}, 'spent', ${-take}, ${requestId})`;
    left -= take;
  }
  await sql`update mooziki_song_requests set coins = ${price} where id = ${requestId}`;
  return true;
}

/** Turns a confirmed payment into coins, once, and lets the browser that asked use them. */
export async function credit(
  sql: TransactionSql,
  payment: { id: string; guestId: string; walletHash: string; amount: number },
) {
  await sql`insert into mooziki_wallets (phone_hash) values (${payment.walletHash}) on conflict do nothing`;
  const [wallet] = await sql`select id from mooziki_wallets where phone_hash = ${payment.walletHash}`;
  await sql`
    insert into mooziki_wallet_guests (guest_id, wallet_id) values (${payment.guestId}, ${wallet.id}) on conflict do nothing`;
  await sql`
    insert into mooziki_coins (wallet_id, kind, amount, payment_id)
    values (${wallet.id}, 'bought', ${payment.amount}, ${payment.id}) on conflict (payment_id) do nothing`;
}

/** Gives back the coins of songs skipped over a minute ago, or never played. Needs the booth's lock. */
export async function returnCoins(sql: TransactionSql, boothId: string) {
  await sql`
    insert into mooziki_coins (wallet_id, kind, amount, request_id)
    select c.wallet_id, 'returned', -c.amount, r.id
    from mooziki_song_requests r join mooziki_coins c on c.request_id = r.id and c.kind = 'spent'
    where r.booth_id = ${boothId} and r.coins > 0
      and (r.status = 'expired' or (r.status = 'skipped' and r.updated_at <= clock_timestamp() - interval '1 minute'))
    on conflict (request_id, wallet_id, kind) do nothing`;
}
