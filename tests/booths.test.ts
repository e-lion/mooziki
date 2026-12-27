import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import {
  addRequest, boothByCode, boothByKey, boothView, checkSong, createBooth,
  guestRequests, moveTrack, setOpen, undoMove,
} from "../src/lib/booths.ts";
import { db } from "../src/lib/db.ts";
import { owner } from "./owner.ts";

const made: string[] = [];
after(async () => {
  if (made.length) await owner`delete from mooziki_booths where id = any(${made})`;
  await db().end();
  await owner.end();
});

async function booth(name = "DJ Test") {
  const r = await createBooth(name);
  assert.ok(r.ok);
  const b = await boothByKey(r.data.key);
  assert.ok(b);
  made.push(b.id);
  return { ...b, key: r.data.key };
}
const song = (trackId = 1) => ({
  trackId, title: `Song ${trackId}`, artist: "Artist", artUrl: "https://is1-ssl.mzstatic.com/a.jpg",
});
const view = async (key: string) => (await boothView((await boothByKey(key))!)).rows;

test("a booth opens by key or code, never by a wrong key", async () => {
  const b = await booth("  DJ   Kama ");
  assert.equal(b.djName, "DJ Kama");
  assert.equal((await boothByCode(b.code.toLowerCase()))?.id, b.id);
  assert.equal(await boothByKey(b.code), null);
  assert.equal(await boothByKey(""), null);
  const [row] = await db()`select key_hash from mooziki_booths where id = ${b.id}`;
  assert.notEqual(row.key_hash, b.key);
});

test("names must be 1 to 40 characters", async () => {
  assert.equal((await createBooth("   ")).ok, false);
  assert.equal((await createBooth("x".repeat(41))).ok, false);
});

test("repeat requests merge, and a queued song takes new guests with it", async () => {
  const b = await booth();
  const [a, c, d] = [randomUUID(), randomUUID(), randomUUID()];
  await addRequest(b.id, a, song(), 99);
  await addRequest(b.id, c, song(), 99);
  let rows = await view(b.key);
  assert.deepEqual(rows.map((r) => [r.status, r.people]), [["waiting", 2]]);
  await moveTrack(b.id, 1, "waiting", "queued");
  await addRequest(b.id, d, song(), 99);
  rows = await view(b.key);
  assert.deepEqual(rows.map((r) => [r.status, r.people]), [["queued", 3]]);
});

test("double taps add one request, and guests are capped at five", async () => {
  const b = await booth();
  const g = randomUUID();
  const both = await Promise.all([addRequest(b.id, g, song(), 99), addRequest(b.id, g, song(), 99)]);
  assert.ok(both.every((r) => r.ok));
  assert.equal((await guestRequests(b.id, g)).length, 1);
  const rush = await Promise.all([2, 3, 4, 5, 6, 7].map((n) => addRequest(b.id, g, song(n), 99)));
  assert.equal(rush.filter((r) => r.ok).length, 4);
});

test("guests and booths can't see or change each other's requests", async () => {
  const [b1, b2] = [await booth(), await booth()];
  const g = randomUUID();
  await addRequest(b1.id, g, song(), 99);
  assert.equal((await guestRequests(b1.id, randomUUID())).length, 0);
  assert.equal((await view(b2.key)).length, 0);
  const other = await moveTrack(b2.id, 1, "waiting", "skipped");
  assert.ok(other.ok && other.data.ids.length === 0);
  const [mine] = await guestRequests(b1.id, g);
  await undoMove(b2.id, { ids: [mine.id], from: "queued" });
  assert.equal((await guestRequests(b1.id, g))[0].status, "waiting");
});

test("a paused booth refuses requests", async () => {
  const b = await booth();
  await setOpen(b.id, false);
  assert.equal((await addRequest(b.id, randomUUID(), song(), 99)).ok, false);
});

test("undo restores a song, unless it was asked for again", async () => {
  const b = await booth();
  const g = randomUUID();
  await addRequest(b.id, g, song(), 99);
  const skip = await moveTrack(b.id, 1, "waiting", "skipped");
  assert.ok(skip.ok);
  assert.ok((await undoMove(b.id, skip.data)).ok);
  assert.equal((await view(b.key))[0].status, "waiting");
  const again = await moveTrack(b.id, 1, "waiting", "skipped");
  assert.ok(again.ok);
  await addRequest(b.id, g, song(), 99);
  assert.equal((await undoMove(b.id, again.data)).ok, false);
});

test("requests older than 12 hours disappear and can be asked for again", async () => {
  const b = await booth();
  const g = randomUUID();
  await addRequest(b.id, g, song(), 99);
  await owner`update mooziki_song_requests set created_at = now() - interval '13 hours' where booth_id = ${b.id}`;
  assert.equal((await view(b.key)).length, 0);
  assert.ok((await addRequest(b.id, g, song(), 99)).ok);
  assert.equal((await view(b.key))[0].people, 1);
});

test("song details from the browser are checked", () => {
  assert.equal(checkSong({ ...song(), title: " " }), null);
  assert.equal(checkSong({ ...song(), trackId: 1.5 }), null);
  assert.equal(checkSong({ ...song(), artUrl: "https://evil.example/x.jpg" })?.artUrl, null);
  assert.equal(checkSong({ ...song(), artUrl: "https://mzstatic.com.evil.example/x" })?.artUrl, null);
});
