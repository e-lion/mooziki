import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { boothByKey, boothView, createBooth, moveTrack, undoMove } from "../src/lib/booths.ts";
import { db } from "../src/lib/db.ts";
import { changeNumber, isOwner, markSent, openWithdrawals, turnDown, withdraw } from "../src/lib/earnings.ts";
import { owner } from "./owner.ts";

const made: string[] = [];
after(async () => {
  const mine = owner`select id from mooziki_song_requests where booth_id = any(${made})`;
  await owner`delete from mooziki_withdrawals where booth_id = any(${made})`;
  await owner`delete from mooziki_payments where request_id in (${mine})`;
  await owner`delete from mooziki_booths where id = any(${made})`;
  await Promise.all([db().end(), owner.end()]);
});

const PHONE = "0712345678";
async function booth() {
  const r = await createBooth("DJ Earner");
  assert.ok(r.ok);
  const b = (await boothByKey(r.data.key))!;
  made.push(b.id);
  const earned = async () => (await boothView((await boothByKey(r.data.key))!)).earned;
  return { id: b.id, earned };
}
/** Paid songs whose request last changed `hours` ago. */
async function songs(boothId: string, n: number, { hours = 25, status = "played", state = "paid" } = {}) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const [r] = await owner`
      insert into mooziki_song_requests (booth_id, guest_id, track_id, title, artist, fee_amount, is_test, status, updated_at)
      values (${boothId}, ${randomUUID()}, 1, 'Song', 'Artist', 99, false, ${status}, now() - ${`${hours} hours`}::interval)
      returning id`;
    await owner`
      insert into mooziki_payments (request_id, reference, amount, phone_hash, state)
      values (${r.id}, ${randomUUID().slice(-12)}, 99, 'x', ${state})`;
    ids.push(r.id);
  }
  return ids;
}
const open = async (boothId: string) => {
  const [w] = await owner`select id from mooziki_withdrawals where booth_id = ${boothId} and state = 'requested'`;
  return w?.id as string;
};
const code = () => randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();

test("a DJ earns half of paid songs they played, and nothing else", async () => {
  const b = await booth();
  await songs(b.id, 3);
  await songs(b.id, 1, { status: "skipped", state: "refunded" });
  await songs(b.id, 1, { status: "waiting" });
  await songs(b.id, 1, { status: "expired", state: "refund_due" });
  const e = await b.earned();
  assert.deepEqual([e.requests, e.amount, e.ready, e.soon], [3, 148, 148, 0]);
});

test("money is ready a day after the song is played", async () => {
  const b = await booth();
  await songs(b.id, 2);
  await songs(b.id, 1, { hours: 23 });
  const e = await b.earned();
  assert.deepEqual([e.ready, e.soon], [99, 49]);
});

test("the leftover half shilling carries over", async () => {
  const b = await booth();
  await songs(b.id, 3);
  assert.deepEqual(await withdraw(b.id, PHONE), { ok: true, data: 148 });
  await markSent(await open(b.id), code());
  await songs(b.id, 3);
  assert.equal((await b.earned()).ready, 149);
});

test("a withdrawal needs KSh 100 and a real number", async () => {
  const b = await booth();
  await songs(b.id, 2);
  assert.equal((await withdraw(b.id, PHONE)).ok, false);
  await songs(b.id, 1);
  for (const bad of ["", null, "12345"]) assert.equal((await withdraw(b.id, bad)).ok, false);
  assert.equal((await b.earned()).phone, null);
  assert.equal((await withdraw(b.id, PHONE)).ok, true);
});

test("tapping withdraw many times asks for the money once", async () => {
  const b = await booth();
  await songs(b.id, 4);
  const all = await Promise.all(Array.from({ length: 5 }, () => withdraw(b.id, PHONE)));
  assert.equal(all.filter((r) => r.ok).length, 1);
  const e = await b.earned();
  assert.deepEqual([e.ready, e.withdrawals.map((w) => [w.amount, w.state])], [0, [[198, "requested"]]]);
});

test("the first number stays, and the DJ's page never gets all of it", async () => {
  const b = await booth();
  await songs(b.id, 3);
  await withdraw(b.id, PHONE);
  await markSent(await open(b.id), code());
  await songs(b.id, 3);
  assert.equal((await withdraw(b.id, "0799999999")).ok, false);
  const e = await b.earned();
  assert.equal(e.phone, "0712 ••• 678");
  assert.ok(!JSON.stringify(e).includes("345"));
  assert.equal((await withdraw(b.id, null)).ok, true);
  const [w] = await owner`select phone from mooziki_withdrawals where booth_id = ${b.id} and state = 'requested'`;
  assert.equal(w.phone, "254712345678");
});

test("turning a withdrawal down gives the money back", async () => {
  const b = await booth();
  await songs(b.id, 3);
  await withdraw(b.id, PHONE);
  const id = await open(b.id);
  assert.equal((await turnDown(id)).ok, true);
  assert.equal((await b.earned()).ready, 148);
  assert.equal((await markSent(id, code())).ok, false);
  assert.equal((await withdraw(b.id, null)).ok, true);
});

test("a withdrawal is marked sent once, with a code used once", async () => {
  const [a, b] = [await booth(), await booth()];
  for (const x of [a, b]) {
    await songs(x.id, 3);
    await withdraw(x.id, PHONE);
  }
  const [first, second, receipt] = [await open(a.id), await open(b.id), code()];
  for (const bad of ["", "abc", "HAS SPACE", null]) assert.equal((await markSent(first, bad)).ok, false);
  assert.equal((await markSent(first, ` ${receipt.toLowerCase()} `)).ok, true);
  assert.equal((await markSent(first, code())).ok, false);
  assert.equal((await turnDown(first)).ok, false);
  assert.equal((await markSent(second, receipt)).ok, false);
  assert.equal((await markSent("not-an-id", code())).ok, false);
  const [w] = (await a.earned()).withdrawals;
  assert.deepEqual([w.state, w.receipt], ["sent", receipt]);
  assert.equal((await a.earned()).ready, 0);
});

test("the owner sees the full number and can change it", async () => {
  const b = await booth();
  await songs(b.id, 3);
  await withdraw(b.id, PHONE);
  const id = await open(b.id);
  const mine = async () => (await openWithdrawals()).find((w) => w.id === id)!;
  assert.deepEqual([(await mine()).phone, (await mine()).amount, (await mine()).songs], ["0712 345 678", 148, 3]);
  assert.equal((await changeNumber(id, "nope")).ok, false);
  assert.equal((await changeNumber(id, "0110000111")).ok, true);
  assert.equal((await mine()).phone, "0110 000 111");
  assert.equal((await b.earned()).phone, "0110 ••• 111");
});

test("a song can be undone until its money is ready", async () => {
  const b = await booth();
  const [recent] = await songs(b.id, 1, { hours: 1 });
  const [old] = await songs(b.id, 1);
  assert.equal((await undoMove(b.id, { ids: [recent], from: "queued" })).ok, true);
  assert.equal((await undoMove(b.id, { ids: [old], from: "queued" })).ok, false);
  assert.equal((await b.earned()).requests, 1);
});

test("one booth can't see or take another's money", async () => {
  const [a, b] = [await booth(), await booth()];
  await songs(a.id, 4);
  assert.equal((await b.earned()).ready, 0);
  assert.equal((await withdraw(b.id, PHONE)).ok, false);
});

test("marking songs played through the app is what earns", async () => {
  const b = await booth();
  await songs(b.id, 1, { status: "waiting", hours: 0 });
  await moveTrack(b.id, 1, "waiting", "played");
  const e = await b.earned();
  assert.deepEqual([e.ready, e.soon], [0, 49]);
});

test("only the owner's key opens payouts", () => {
  delete process.env.PAYOUTS_KEY_HASH;
  assert.equal(isOwner(""), false);
  assert.equal(isOwner("secret"), false);
  process.env.PAYOUTS_KEY_HASH = createHash("sha256").update("secret").digest("hex");
  assert.equal(isOwner("secret"), true);
  for (const bad of ["", "Secret", process.env.PAYOUTS_KEY_HASH, null, ["secret"]]) assert.equal(isOwner(bad), false);
});
