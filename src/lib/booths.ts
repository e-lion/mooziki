import { createHash, randomBytes, randomInt } from "node:crypto";
import { db } from "./db.ts";
import type { BoothView, GuestRequest, Move, QueueRow, Result, Song } from "./types.ts";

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

export async function addRequest(
  boothId: string,
  guestId: string,
  input: Song,
  fee: number,
): Promise<Result> {
  const song = checkSong(input);
  if (!song) return fail("That song couldn't be requested. Search for it again.");

  const result = await db().begin(async (sql): Promise<Result> => {
    // Locking the booth makes the limits and the pause switch hold under a rush.
    const [booth] = await sql`select is_open from mooziki_booths where id = ${boothId} for update`;
    if (!booth) return fail("This booth no longer exists.");
    if (!booth.is_open) return fail("Requests are paused. Try again in a bit.");

    await sql`
      update mooziki_song_requests set status = 'expired', updated_at = now()
      where booth_id = ${boothId} and status in ('waiting', 'queued')
        and created_at <= now() - interval '12 hours'`;

    const [n] = await sql`
      select count(*)::int as total,
        (count(*) filter (where guest_id = ${guestId}))::int as mine,
        coalesce(bool_or(guest_id = ${guestId} and track_id = ${song.trackId}), false) as already,
        coalesce(bool_or(status = 'queued' and track_id = ${song.trackId}), false) as queued
      from mooziki_song_requests where booth_id = ${boothId} and status in ('waiting', 'queued')`;

    if (n.already) return { ok: true, data: null };
    if (n.mine >= MAX_ACTIVE)
      return fail(`You have ${MAX_ACTIVE} requests in. Wait for one to play, then add another.`);
    if (n.total >= MAX_BOOTH_ACTIVE) return fail("The DJ's list is full. Try again in a bit.");

    await sql`
      insert into mooziki_song_requests (booth_id, guest_id, track_id, title, artist, art_url, fee_amount, status)
      values (${boothId}, ${guestId}, ${song.trackId}, ${song.title}, ${song.artist}, ${song.artUrl},
        ${fee}, ${n.queued ? "queued" : "waiting"})`;
    return { ok: true, data: null };
  });
  return result as Result;
}

export async function guestRequests(boothId: string, guestId: string): Promise<GuestRequest[]> {
  const rows = await db()<GuestRequest[]>`
    select id, track_id::float8 as "trackId", title, artist, art_url as "artUrl", status
    from mooziki_song_requests
    where booth_id = ${boothId} and guest_id = ${guestId} and status <> 'expired'
      and created_at > now() - interval '12 hours'
    order by created_at desc limit 50`;
  return [...rows];
}

export async function boothView(booth: Booth): Promise<BoothView> {
  const rows = await db()<QueueRow[]>`
    select track_id::float8 as "trackId", status, min(title) as title, min(artist) as artist,
      min(art_url) as "artUrl", count(*)::int as people
    from mooziki_song_requests
    where booth_id = ${booth.id} and status <> 'expired' and created_at > now() - interval '12 hours'
    group by track_id, status
    order by case when status in ('waiting', 'queued') then min(created_at) end asc nulls last,
      max(updated_at) desc
    limit 400`;
  return { open: booth.open, rows: [...rows] };
}

export async function moveTrack(
  boothId: string,
  trackId: number,
  from: Move["from"],
  to: "queued" | "played" | "skipped",
): Promise<Result<Move>> {
  if (!["waiting", "queued"].includes(from) || !["queued", "played", "skipped"].includes(to))
    return fail("That request can't be changed.");
  if (!Number.isSafeInteger(trackId)) return fail("That request can't be changed.");
  const ids = await db().begin(async (sql) => {
    // Same lock as addRequest, so a song can't split across two lists.
    await sql`select 1 from mooziki_booths where id = ${boothId} for update`;
    const rows = await sql`
      update mooziki_song_requests set status = ${to}, updated_at = now()
      where booth_id = ${boothId} and track_id = ${trackId} and status = ${from}
        and created_at > now() - interval '12 hours'
      returning id`;
    return rows.map((r) => r.id as string);
  });
  return { ok: true, data: { ids, from } };
}

export async function undoMove(boothId: string, move: Move): Promise<Result> {
  if (!["waiting", "queued"].includes(move?.from) || !Array.isArray(move.ids) || move.ids.length > 400)
    return fail("That can't be undone.");
  try {
    await db()`
      update mooziki_song_requests set status = ${move.from}, updated_at = now()
      where booth_id = ${boothId} and id::text = any(${move.ids.map(String)}) and status <> 'expired'`;
    return { ok: true, data: null };
  } catch (e) {
    // Unique violation: the guest already has a newer active request for it.
    if ((e as { code?: string }).code === "23505")
      return fail("Someone has already asked for that song again.");
    throw e;
  }
}
