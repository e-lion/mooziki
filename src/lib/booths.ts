import { createHash, randomBytes, randomInt } from "node:crypto";
import type { TransactionSql } from "postgres";
import { shortfall, spend } from "./coins.ts";
import { db } from "./db.ts";
import type { BoothView, Earnings, GuestRequest, Move, QueueRow, Result, Song, Withdrawal } from "./types.ts";

export interface Booth {
  id: string;
  code: string;
  djName: string;
  open: boolean;
}

const MAX_ACTIVE = 5;
const MAX_BOOTH_ACTIVE = 300;
// No vowels or look-alikes: codes can't spell words or be misread off a screen.
const CODE_LETTERS = "BCDFGHJKMNPQRSTVWXZ23456789";

const hash = (key: string) => createHash("sha256").update(key).digest("hex");
const fail = (error: string) => ({ ok: false as const, error });

export function cleanCode(input: string) {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

export async function createBooth(name: string): Promise<Result<{ key: string; code: string }>> {
  const djName = String(name).replace(/\s+/g, " ").trim();
  if (!djName) return fail("Enter your DJ name.");
  if ([...djName].length > 40) return fail("Keep your DJ name to 40 characters.");

  const key = randomBytes(24).toString("base64url");
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = Array.from({ length: 5 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
    const made = await db()`
      insert into mooziki_booths (code, key_hash, dj_name) values (${code}, ${hash(key)}, ${djName})
      on conflict (code) do nothing returning id`;
    if (made.length) return { ok: true, data: { key, code } };
  }
  return fail("Couldn't open a booth. Try again.");
}

export async function boothByCode(code: string): Promise<Booth | null> {
  const [booth] = await db()<Booth[]>`
    select id, code, dj_name as "djName", is_open as open from mooziki_booths where code = ${cleanCode(code)}`;
  return booth ?? null;
}

export async function boothByKey(key: string): Promise<Booth | null> {
  if (typeof key !== "string" || !key || key.length > 100) return null;
  const [booth] = await db()<Booth[]>`
    select id, code, dj_name as "djName", is_open as open from mooziki_booths where key_hash = ${hash(key)}`;
  return booth ?? null;
}

export async function setOpen(boothId: string, open: boolean) {
  await db()`update mooziki_booths set is_open = ${open} where id = ${boothId}`;
}

/** The browser sends the song back to us, so check it before a DJ sees it. */
export function checkSong(song: Song): Song | null {
  if (!song || !Number.isSafeInteger(song.trackId) || song.trackId <= 0) return null;
  if (typeof song.title !== "string" || typeof song.artist !== "string") return null;
  const title = song.title.trim().slice(0, 200);
  const artist = song.artist.trim().slice(0, 200);
  if (!title || !artist) return null;
  let artUrl: string | null = null;
  try {
    const url = new URL(song.artUrl ?? "");
    if (url.protocol === "https:" && url.hostname.endsWith(".mzstatic.com")) artUrl = url.href;
  } catch {}
  return { trackId: song.trackId, title, artist, artUrl };
}

/** Everything that changes a request or its payment holds this first. */
export async function lockBooth(sql: TransactionSql, boothId: string) {
  const [booth] = await sql`select is_open from mooziki_booths where id = ${boothId} for update`;
  return booth as { is_open: boolean } | undefined;
}

export async function expireOld(sql: TransactionSql, boothId: string) {
  await sql`
    update mooziki_song_requests set status = 'expired', updated_at = now()
    where booth_id = ${boothId} and status in ('paying', 'waiting', 'queued')
      and created_at <= now() - interval '12 hours'`;
}

/** How a guest means to pay. */
export interface Charge {
  /** What the page said M-Pesa would ask for. Null from pages that don't say. */
  shown: number | null;
  /** For asking M-Pesa, if they're short of coins. Null without a usable number. */
  prompt: Prompt | null;
}
export interface Prompt {
  reference: string;
  phoneHash: string;
  walletHash: string;
  addressHash: string | null;
}

/**
 * Adds a request. With `charge` it spends the guest's coins, or if they're short, waits
 * unseen by the DJ until M-Pesa has brought the `due` ones. Null if they already have it in.
 */
export async function addRequest(
  boothId: string,
  guestId: string,
  input: Song,
  price: number,
  charge?: Charge,
): Promise<Result<{ due: number } | null>> {
  const song = checkSong(input);
  if (!song) return fail("That song couldn't be requested. Search for it again.");

  const result = await db().begin(async (sql): Promise<Result<{ due: number } | null>> => {
    // Locking the booth makes the limits and the pause switch hold under a rush.
    const booth = await lockBooth(sql, boothId);
    if (!booth) return fail("This booth no longer exists.");
    if (!booth.is_open) return fail("Requests are paused. Try again in a bit.");

    await expireOld(sql, boothId);

    const [n] = await sql`
      select count(*)::int as total,
        (count(*) filter (where guest_id = ${guestId}))::int as mine,
        coalesce(bool_or(guest_id = ${guestId} and track_id = ${song.trackId}), false) as already,
        coalesce(bool_or(status = 'queued' and track_id = ${song.trackId}), false) as queued
      from mooziki_song_requests r where booth_id = ${boothId} and (status in ('waiting', 'queued')
        or (status = 'paying' and exists (select from mooziki_payments p
          where p.request_id = r.id and p.state in ('starting', 'pending'))))`;

    if (n.already) return { ok: true, data: null };
    if (n.mine >= MAX_ACTIVE)
      return fail(`You have ${MAX_ACTIVE} requests in. Wait for one to play, then add another.`);
    if (n.total >= MAX_BOOTH_ACTIVE) return fail("The DJ's list is full. Try again in a bit.");

    const due = charge ? await shortfall(sql, guestId, price) : 0;
    if (due && !charge!.prompt) return fail("Enter an M-Pesa number, like 0712 345 678.");
    if (due && charge!.shown !== null && charge!.shown !== due)
      return fail("Your coins have changed since this page loaded. Check the price, then try again.");
    if (due) {
      const refusal = await tooManyPrompts(sql, guestId, charge!.prompt!);
      if (refusal) return fail(refusal);
    }

    // Trying again replaces an unpaid attempt. If its money turns up later, it's kept as coins.
    await sql`
      update mooziki_song_requests set status = 'expired', updated_at = now()
      where booth_id = ${boothId} and guest_id = ${guestId} and track_id = ${song.trackId} and status = 'paying'`;
    const [request] = await sql`
      insert into mooziki_song_requests
        (booth_id, guest_id, track_id, title, artist, art_url, fee_amount, is_test, status)
      values (${boothId}, ${guestId}, ${song.trackId}, ${song.title}, ${song.artist}, ${song.artUrl},
        ${price}, ${!charge}, ${due ? "paying" : n.queued ? "queued" : "waiting"})
      returning id`;
    if (due) await addPayment(sql, boothId, guestId, request.id, due, charge!.prompt!);
    else if (charge && !(await spend(sql, guestId, request.id, price))) throw new Error("Coins vanished while locked");
    return { ok: true, data: { due } };
  });
  return result as Result<{ due: number } | null>;
}

async function addPayment(sql: TransactionSql, boothId: string, guestId: string, requestId: string | null, amount: number, prompt: Prompt) {
  await sql`
    insert into mooziki_payments (request_id, booth_id, guest_id, reference, amount, phone_hash, wallet_hash, address_hash)
    values (${requestId}, ${boothId}, ${guestId}, ${prompt.reference}, ${amount}, ${prompt.phoneHash}, ${prompt.walletHash}, ${prompt.addressHash})`;
}

/** Gets ready to buy coins without a request. */
export async function addPurchase(boothId: string, guestId: string, amount: number, prompt: Prompt): Promise<Result> {
  const result = await db().begin(async (sql): Promise<Result> => {
    if (!(await lockBooth(sql, boothId))) return fail("This booth no longer exists.");
    const refusal = await tooManyPrompts(sql, guestId, prompt);
    if (refusal) return fail(refusal);
    await addPayment(sql, boothId, guestId, null, amount, prompt);
    return { ok: true, data: null };
  });
  return result as Result;
}

/** Stops anyone pestering a phone with prompts, and keeps us under NovaPay's 20 a minute. */
async function tooManyPrompts(sql: TransactionSql, guestId: string, { phoneHash, addressHash }: Prompt) {
  // One at a time across all booths, so these counts hold under a rush.
  await sql`select pg_advisory_xact_lock(hashtext('mooziki_prompts'))`;
  const unpaid = sql`(p.state in ('starting', 'pending', 'failed') and p.failure is distinct from 'not_sent')`;
  const [n] = await sql`
    select (count(*) filter (where p.created_at > now() - interval '1 minute'))::int as minute,
      coalesce(bool_or(p.state in ('starting', 'pending') and p.guest_id = ${guestId}
        and p.created_at > now() - interval '5 minutes'), false) as mine,
      coalesce(bool_or(p.state in ('starting', 'pending') and p.phone_hash = ${phoneHash}
        and p.created_at > now() - interval '5 minutes'), false) as phone,
      (count(*) filter (where p.phone_hash = ${phoneHash} and ${unpaid}))::int as unpaid,
      (count(*) filter (where p.address_hash = ${addressHash} and ${unpaid}
        and p.created_at > now() - interval '1 minute'))::int as "networkMinute",
      (count(*) filter (where p.address_hash = ${addressHash} and ${unpaid}))::int as "networkUnpaid",
      (count(*) filter (where p.address_hash = ${addressHash} and p.receipt is not null))::int as "networkPaid"
    from mooziki_payments p where p.created_at > now() - interval '1 hour'`;
  if (n.mine) return "Finish the payment on your phone first, then try again.";
  if (n.phone) return "That number already has a payment waiting. Finish it first.";
  if (n.unpaid >= 5) return "That number has had too many unpaid prompts. Try again in an hour.";
  // A whole venue can share one network, so each guest there who pays makes room for another.
  if (n.networkUnpaid >= 20 + n.networkPaid)
    return "Too many unpaid prompts from this network. Switch off Wi-Fi and try again.";
  if (n.minute >= 15 || n.networkMinute >= 10) return "Lots of people are paying right now. Try again in a minute.";
  return null;
}

export async function guestRequests(boothId: string, guestId: string): Promise<GuestRequest[]> {
  const rows = await db()<GuestRequest[]>`
    select r.id, track_id::float8 as "trackId", title, artist, art_url as "artUrl", status, r.coins,
      case
        when p.state in ('starting', 'pending') then 'pending'
        when p.state = 'failed' then p.failure
        when r.status = 'expired' and r.coins = 0 and p.state = 'paid' then 'kept'
        when r.status in ('skipped', 'expired') and r.coins > 0 then
          case when exists (select from mooziki_coins c where c.request_id = r.id and c.kind = 'returned')
            then 'returned' else 'returning' end
      end as payment
    from mooziki_song_requests r left join mooziki_payments p on p.request_id = r.id
    where r.booth_id = ${boothId} and r.guest_id = ${guestId} and (
      (status <> 'expired' and r.created_at > now() - interval '12 hours')
      or (status = 'expired' and (r.coins > 0 or p.state = 'paid') and r.updated_at > now() - interval '1 day'))
    order by r.created_at desc limit 50`;
  return [...rows];
}

export async function boothView(booth: Booth): Promise<BoothView> {
  const rows = await db()<QueueRow[]>`
    select track_id::float8 as "trackId", status, min(title) as title, min(artist) as artist,
      min(art_url) as "artUrl", count(*)::int as people
    from mooziki_song_requests
    where booth_id = ${booth.id} and status not in ('expired', 'paying') and created_at > now() - interval '12 hours'
    group by track_id, status
    order by case when status in ('waiting', 'queued') then min(created_at) end asc nulls last,
      max(updated_at) desc
    limit 400`;
  const earned = await boothEarnings(db(), booth.id);
  return { open: booth.open, rows: [...rows], earned };
}

/** The DJ's half of paid songs they played, less what they've withdrawn. */
export async function boothEarnings(sql: ReturnType<typeof db> | TransactionSql, boothId: string): Promise<Earnings> {
  // Whole-shilling totals of everything ever earned, so a leftover half carries over.
  const [sum] = await sql`
    select count(*)::int as requests,
      coalesce(floor(sum(coins * dj_percent) / 100.0), 0)::int as amount,
      coalesce(floor(sum(coins * dj_percent) filter (where updated_at <= now() - interval '1 day') / 100.0), 0)::int as ready,
      (select coalesce(sum(amount), 0) from mooziki_withdrawals
        where booth_id = ${boothId} and state <> 'turned_down')::int as taken,
      (select payout_phone from mooziki_booths where id = ${boothId}) as phone
    from mooziki_song_requests where booth_id = ${boothId} and status = 'played' and coins > 0`;
  const withdrawals = await sql<Withdrawal[]>`
    select id, amount, state, receipt, updated_at as at from mooziki_withdrawals
    where booth_id = ${boothId} order by created_at desc limit 20`;
  return {
    requests: sum.requests,
    amount: sum.amount,
    ready: sum.ready - sum.taken,
    soon: sum.amount - sum.ready,
    phone: sum.phone && showPhone(sum.phone).replace(/ \d{3} /, " ••• "),
    withdrawals: withdrawals.map((w) => ({ ...w, at: new Date(w.at).toISOString() })),
    contact: process.env.SUPPORT_CONTACT || null,
  };
}

/** 254712345678 as people write it: 0712 345 678. */
export const showPhone = (phone: string) => phone.replace(/^254(\d{3})(\d{3})(\d{3})$/, "0$1 $2 $3");

export async function moveTrack(
  boothId: string,
  trackId: number,
  from: Move["from"],
  to: "queued" | "played" | "skipped",
): Promise<Result<Move>> {
  if (!["waiting", "queued"].includes(from) || !["queued", "played", "skipped"].includes(to))
    return fail("That request can't be changed.");
  if (!Number.isSafeInteger(trackId)) return fail("That request can't be changed.");
  // Skipped songs' coins go back a minute later (`returnCoins`), which leaves room to undo.
  const ids = await db().begin(async (sql) => {
    // Same lock as addRequest, so a song can't split across two lists.
    await lockBooth(sql, boothId);
    const rows = await sql`
      update mooziki_song_requests set status = ${to}, updated_at = now()
      where booth_id = ${boothId} and track_id = ${trackId} and status = ${from}
        and created_at > now() - interval '12 hours'
      returning id`;
    const ids = rows.map((r) => r.id as string);
    return ids;
  });
  return { ok: true, data: { ids, from } };
}

export async function undoMove(boothId: string, move: Move): Promise<Result> {
  if (!["waiting", "queued"].includes(move?.from) || !Array.isArray(move.ids) || move.ids.length > 400)
    return fail("That can't be undone.");
  const ids = move.ids.map(String);
  try {
    const result = await db().begin(async (sql): Promise<Result> => {
      await lockBooth(sql, boothId);
      const [gone] = await sql`
        select 1 from mooziki_coins c join mooziki_song_requests r on r.id = c.request_id
        where r.booth_id = ${boothId} and r.id::text = any(${ids}) and c.kind = 'returned' limit 1`;
      if (gone) return fail("Too late to undo: the guest has their coins back.");
      // From here its money can be withdrawn, so it has to stay played. The real time, not
      // now(): this may have waited for a withdrawal to finish.
      const [settled] = await sql`
        select 1 from mooziki_song_requests where booth_id = ${boothId} and id::text = any(${ids})
          and status = 'played' and updated_at <= clock_timestamp() - interval '1 day' limit 1`;
      if (settled) return fail("That song was played over a day ago, so it can't be undone.");
      // Never 'paying': the ids come from the browser, and that would be a free request.
      await sql`
        update mooziki_song_requests set status = ${move.from}, updated_at = now()
        where booth_id = ${boothId} and id::text = any(${ids}) and status not in ('expired', 'paying')`;
      return { ok: true, data: null };
    });
    return result as Result;
  } catch (e) {
    // Unique violation: the guest already has a newer active request for it.
    if ((e as { code?: string }).code === "23505")
      return fail("Someone has already asked for that song again.");
    throw e;
  }
}
