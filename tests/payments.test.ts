import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { addRequest, boothByKey, boothView, createBooth, guestRequests, moveTrack, setOpen, undoMove } from "../src/lib/booths.ts";
import { db } from "../src/lib/db.ts";
import { cleanPhone, payToRequest, settleAll, settleBooth, settleReference, takesPayments } from "../src/lib/payments.ts";
import { fakeNovaPay } from "../scripts/fake-novapay.ts";
import { owner } from "./owner.ts";

let nova: Awaited<ReturnType<typeof fakeNovaPay>>;
const made: string[] = [];
const quiet = console.error;

before(async () => {
  nova = await fakeNovaPay();
  process.env.NOVAPAY_URL = nova.url;
  process.env.NOVAPAY_APP_KEY = "test";
  console.error = () => {};
});
beforeEach(async () => {
  nova.prompt = nova.refund = "ok";
  nova.prompts.length = nova.refunds.length = 0;
  // Other tests' prompts and refunds would count towards the limits per minute.
  await owner`update mooziki_payments set created_at = created_at - interval '2 minutes', refund_sent_at = refund_sent_at - interval '2 minutes'`;
});
after(async () => {
  console.error = quiet;
  const mine = owner`select id from mooziki_song_requests where booth_id = any(${made})`;
  await owner`delete from novapay_mpesa_reversals where receipt_number in (select receipt from mooziki_payments where request_id in (${mine}))`;
  await owner`delete from novapay_mpesa_transactions where account_reference in (select reference from mooziki_payments where request_id in (${mine}))`;
  await owner`delete from mooziki_payments where request_id in (${mine})`;
  await owner`delete from mooziki_booths where id = any(${made})`;
  await Promise.all([nova.stop(), db().end(), owner.end()]);
});

async function booth() {
  const r = await createBooth("DJ Paid");
  assert.ok(r.ok);
  const b = (await boothByKey(r.data.key))!;
  made.push(b.id);
  return { ...b, key: r.data.key };
}
const song = (trackId = 1) => ({ trackId, title: `Song ${trackId}`, artist: "Artist", artUrl: null });
const phone = () => `07${String(randomInt(1e8)).padStart(8, "0")}`;
const view = async (key: string) => boothView((await boothByKey(key))!);
const settle = (id: string) => settleBooth(id, { thorough: true });
const later = (id: string, by: string) => owner`
  update mooziki_payments set created_at = created_at - ${by}::interval, refund_due_at = refund_due_at - ${by}::interval,
    refund_sent_at = refund_sent_at - ${by}::interval
  where request_id in (select id from mooziki_song_requests where booth_id = ${id})`;
const states = async (id: string) =>
  (await owner`select p.state from mooziki_payments p join mooziki_song_requests r on r.id = p.request_id
    where r.booth_id = ${id} order by p.created_at`).map((r) => r.state);

/** A guest who has paid and whose request has reached the DJ. */
async function paidFor(boothId: string, trackId = 1, guest = randomUUID()) {
  const before = nova.prompts.length;
  assert.deepEqual(await payToRequest(boothId, guest, song(trackId), phone(), 99), { ok: true, data: null });
  const { reference } = nova.prompts[before];
  const receipt = (await nova.finish(reference, "COMPLETED"))!;
  await settle(boothId);
  return { guest, reference, receipt };
}

test("phone numbers are read however they're typed", () => {
  for (const ok of ["0712345678", "0712 345 678", "+254 712-345-678", "254712345678", "712345678"])
    assert.equal(cleanPhone(ok), "254712345678");
  assert.equal(cleanPhone("0112345678"), "254112345678");
  for (const bad of ["", null, {}, "071234567", "07123456789", "0212345678", "+255712345678", "07123x5678"])
    assert.equal(cleanPhone(bad), null);
});

test("booths only charge when chosen and every setting is there", () => {
  Object.assign(process.env, { CRON_SECRET: "x", SUPPORT_CONTACT: "x", PAYMENTS_BOOTHS: "abcde, FGHJK" });
  assert.equal(takesPayments("ABCDE"), true);
  assert.equal(takesPayments("ZZZZZ"), false);
  process.env.PAYMENTS_BOOTHS = "all";
  assert.equal(takesPayments("ZZZZZ"), true);
  delete process.env.CRON_SECRET;
  assert.equal(takesPayments("ZZZZZ"), false);
});

test("the DJ sees a request only once it's paid", async () => {
  const b = await booth();
  const guest = randomUUID();
  await payToRequest(b.id, guest, song(), "0712345678", 99);
  assert.deepEqual([nova.prompts[0].phone, nova.prompts[0].amount], ["254712345678", 99]);
  await settle(b.id);
  assert.equal((await view(b.key)).rows.length, 0);
  assert.equal((await guestRequests(b.id, guest))[0].payment, "pending");
  await nova.finish(nova.prompts[0].reference, "COMPLETED");
  await settle(b.id);
  assert.deepEqual((await view(b.key)).rows.map((r) => [r.status, r.people]), [["waiting", 1]]);
  assert.equal((await guestRequests(b.id, guest))[0].payment, null);
  const [saved] = await owner`select phone_hash from mooziki_payments where reference = ${nova.prompts[0].reference}`;
  assert.ok(!saved.phone_hash.includes("712345678"));
});

test("a payment for a song that's already up next joins it there", async () => {
  const b = await booth();
  await paidFor(b.id);
  await moveTrack(b.id, 1, "waiting", "queued");
  await paidFor(b.id);
  assert.deepEqual((await view(b.key)).rows.map((r) => [r.status, r.people]), [["queued", 2]]);
});

test("double taps send one prompt", async () => {
  const b = await booth();
  const [guest, number] = [randomUUID(), phone()];
  const both = await Promise.all([1, 2].map(() => payToRequest(b.id, guest, song(), number, 99)));
  assert.ok(both.every((r) => r.ok));
  assert.equal(nova.prompts.length, 1);
});

test("a forged or repeated message changes nothing", async () => {
  const b = await booth();
  await payToRequest(b.id, randomUUID(), song(), phone(), 99);
  const { reference } = nova.prompts[0];
  await settleReference(reference);
  assert.deepEqual(await states(b.id), ["pending"]);
  await nova.finish(reference, "COMPLETED");
  await Promise.all([1, 2, 3, 4].map(() => settleReference(reference)));
  assert.equal((await view(b.key)).rows[0].people, 1);
  await settleReference("MZNOTHINGXX2");
});

test("a DJ can't undo an unpaid request into the list", async () => {
  const b = await booth();
  const guest = randomUUID();
  await payToRequest(b.id, guest, song(), phone(), 99);
  const [mine] = await guestRequests(b.id, guest);
  await undoMove(b.id, { ids: [mine.id], from: "waiting" });
  await moveTrack(b.id, 1, "waiting", "queued");
  assert.equal((await view(b.key)).rows.length, 0);
});

test("a cancelled payment can be tried again", async () => {
  const b = await booth();
  const [guest, number] = [randomUUID(), phone()];
  await payToRequest(b.id, guest, song(), number, 99);
  await nova.finish(nova.prompts[0].reference, "FAILED");
  await settle(b.id);
  assert.equal((await guestRequests(b.id, guest))[0].payment, "failed");
  assert.ok((await payToRequest(b.id, guest, song(), number, 99)).ok);
  await nova.finish(nova.prompts[1].reference, "COMPLETED");
  await settle(b.id);
  assert.deepEqual((await guestRequests(b.id, guest)).map((r) => r.payment), [null]);
});

test("a lost answer still ends in a paid request", async () => {
  const b = await booth();
  nova.prompt = "lost";
  assert.ok((await payToRequest(b.id, randomUUID(), song(), phone(), 99)).ok);
  assert.deepEqual(await states(b.id), ["starting"]);
  await nova.finish(nova.prompts[0].reference, "COMPLETED");
  await settle(b.id);
  assert.equal((await view(b.key)).rows.length, 1);
});

test("a refused prompt says so and leaves nothing behind", async () => {
  const b = await booth();
  const guest = randomUUID();
  for (const why of ["refused", "busy"] as const) {
    nova.prompt = why;
    assert.equal((await payToRequest(b.id, guest, song(), phone(), 99)).ok, false);
  }
  assert.equal((await guestRequests(b.id, guest)).length, 0);
});

test("money that turns up late reaches the DJ, or goes back if the guest paid again", async () => {
  const b = await booth();
  const [guest, number] = [randomUUID(), phone()];
  await payToRequest(b.id, guest, song(), number, 99);
  await later(b.id, "6 minutes");
  await settle(b.id);
  assert.equal((await guestRequests(b.id, guest))[0].payment, "unconfirmed");

  await payToRequest(b.id, guest, song(), number, 99);
  await nova.finish(nova.prompts[1].reference, "COMPLETED");
  const first = await nova.finish(nova.prompts[0].reference, "COMPLETED");
  await settle(b.id);
  assert.equal((await view(b.key)).rows[0].people, 1);
  assert.deepEqual(nova.refunds, [first]);

  const c = await booth();
  await payToRequest(c.id, guest, song(), phone(), 99);
  await later(c.id, "6 minutes");
  await settle(c.id);
  await setOpen(c.id, false);
  await nova.finish(nova.prompts[2].reference, "COMPLETED");
  await settle(c.id);
  assert.equal((await view(c.key)).rows.length, 1);
});

test("the wrong amount is sent back", async () => {
  const b = await booth();
  await payToRequest(b.id, randomUUID(), song(), phone(), 99);
  const receipt = await nova.finish(nova.prompts[0].reference, "COMPLETED", 1);
  await settle(b.id);
  assert.equal((await view(b.key)).rows.length, 0);
  assert.deepEqual(nova.refunds, [receipt]);
});

test("a skip refunds everyone once, after a minute, and undo stops it", async () => {
  const b = await booth();
  const people = [await paidFor(b.id), await paidFor(b.id)];
  const skip = await moveTrack(b.id, 1, "waiting", "skipped");
  assert.ok(skip.ok);
  await settle(b.id);
  assert.equal(nova.refunds.length, 0);
  assert.ok((await undoMove(b.id, skip.data)).ok);
  await later(b.id, "2 minutes");
  await settle(b.id);
  assert.deepEqual([nova.refunds.length, await states(b.id)], [0, ["paid", "paid"]]);

  const again = await moveTrack(b.id, 1, "waiting", "skipped");
  assert.ok(again.ok);
  await later(b.id, "2 minutes");
  await Promise.all([1, 2, 3, 4].map(() => settle(b.id)));
  assert.deepEqual([...nova.refunds].sort(), people.map((p) => p.receipt).sort());
  assert.deepEqual(await undoMove(b.id, again.data), { ok: false, error: "That song is already being refunded." });
  assert.equal((await guestRequests(b.id, people[0].guest))[0].payment, "refunding");
  for (const p of people) await nova.finishRefund(p.receipt, "REVERSED");
  await settle(b.id);
  assert.equal((await guestRequests(b.id, people[0].guest))[0].payment, "refunded");
});

test("a played song is kept, counted and never refunded", async () => {
  const b = await booth();
  await paidFor(b.id);
  await paidFor(b.id);
  await addRequest(b.id, randomUUID(), song(2), 99);
  await moveTrack(b.id, 1, "waiting", "played");
  await moveTrack(b.id, 2, "waiting", "played");
  await owner`update mooziki_song_requests set created_at = now() - interval '13 hours' where booth_id = ${b.id}`;
  await settle(b.id);
  assert.equal(nova.refunds.length, 0);
  const { requests, amount } = (await view(b.key)).earned;
  assert.deepEqual({ requests, amount }, { requests: 2, amount: 99 });
});

test("songs left for 12 hours are refunded by the regular job", async () => {
  const b = await booth();
  const [one, two] = [await paidFor(b.id, 1), await paidFor(b.id, 2)];
  await moveTrack(b.id, 2, "waiting", "queued");
  await owner`update mooziki_song_requests set created_at = now() - interval '13 hours' where booth_id = ${b.id}`;
  await settleAll(20000);
  assert.deepEqual([...nova.refunds].sort(), [one.receipt, two.receipt].sort());
  assert.equal((await guestRequests(b.id, one.guest))[0].payment, "refunding");
});

test("a failed refund is tried three times, then handed to a person", async () => {
  const b = await booth();
  const { guest, receipt } = await paidFor(b.id);
  await moveTrack(b.id, 1, "waiting", "skipped");
  nova.refund = "failed";
  for (let i = 0; i < 5; i++) {
    await later(b.id, "2 hours");
    await settle(b.id);
  }
  assert.equal(nova.refunds.length, 3);
  const [mine] = await guestRequests(b.id, guest);
  assert.deepEqual([mine.payment, mine.receipt], ["delayed", receipt]);
  await nova.finishRefund(receipt, "REVERSED");
  await settle(b.id);
  assert.deepEqual(await states(b.id), ["refunded"]);
});

test("a refund M-Pesa accepts and then rejects is tried again", async () => {
  const b = await booth();
  const { receipt } = await paidFor(b.id);
  await moveTrack(b.id, 1, "waiting", "skipped");
  await later(b.id, "2 minutes");
  await settle(b.id);
  await nova.finishRefund(receipt, "FAILED");
  await later(b.id, "1 minute");
  await settle(b.id);
  await later(b.id, "10 minutes");
  await settle(b.id);
  assert.equal(nova.refunds.length, 2);
});

test("NovaPay being busy or not set up doesn't use up refund tries", async () => {
  const b = await booth();
  await paidFor(b.id);
  await moveTrack(b.id, 1, "waiting", "skipped");
  for (const why of ["setup", "busy", "setup", "busy"] as const) {
    nova.refund = why;
    await later(b.id, "11 minutes");
    await settle(b.id);
    assert.deepEqual(await states(b.id), ["refund_due"]);
  }
  nova.refund = "lost";
  await later(b.id, "11 minutes");
  await settle(b.id);
  assert.deepEqual(await states(b.id), ["refunding"]);
  await later(b.id, "11 minutes");
  await settle(b.id);
  assert.equal(nova.refunds.length, 1);
});

test("prompts are limited per guest, per number and overall", async () => {
  const b = await booth();
  const [guest, number] = [randomUUID(), phone()];
  assert.ok((await payToRequest(b.id, guest, song(1), number, 99)).ok);
  assert.equal((await payToRequest(b.id, guest, song(2), phone(), 99)).ok, false);
  assert.equal((await payToRequest(b.id, randomUUID(), song(1), number, 99)).ok, false);
  await nova.finish(nova.prompts[0].reference, "FAILED");
  for (let i = 1; i < 5; i++) {
    await settle(b.id);
    assert.ok((await payToRequest(b.id, randomUUID(), song(i), number, 99)).ok);
    await nova.finish(nova.prompts[i].reference, "FAILED");
  }
  await settle(b.id);
  assert.match(((await payToRequest(b.id, randomUUID(), song(9), number, 99)) as { error: string }).error, /an hour/);
  const rush = await Promise.all(Array.from({ length: 14 }, () => payToRequest(b.id, randomUUID(), song(), phone(), 99)));
  assert.equal(rush.filter((r) => r.ok).length, 10);
});

test("one network can't use up everyone's prompts, unless its people really pay", async () => {
  const b = await booth();
  const ask = (address: string) => payToRequest(b.id, randomUUID(), song(), phone(), 99, address);
  const refused = async (address: string) => ((await ask(address)) as { error?: string }).error ?? "";
  // A script with a new number and no cookie each time. IPv6 homes get a whole block of addresses.
  const rush = await Promise.all(Array.from({ length: 14 }, (_, i) => ask(`2001:db8:1:2::${i + 1}`)));
  assert.equal(rush.filter((r) => r.ok).length, 10);
  assert.ok((await ask("2001:db8:1:3::1")).ok);
  assert.ok((await ask("41.90.1.1")).ok);

  await later(b.id, "2 minutes");
  for (let i = 0; i < 10; i++) assert.ok((await ask("2001:db8:1:2::1")).ok);
  await later(b.id, "2 minutes");
  assert.match(await refused("2001:db8:1:2:ffff::9"), /Wi-Fi/);
  await nova.finish(nova.prompts[0].reference, "COMPLETED");
  await settle(b.id);
  assert.ok((await ask("2001:db8:1:2::1")).ok);

  const saved = await owner`select address_hash from mooziki_payments where request_id in
    (select id from mooziki_song_requests where booth_id = ${b.id})`;
  assert.ok(saved.every((r) => /^[0-9a-f]{64}$/.test(r.address_hash)));
});

test("prompts that were never sent don't count against a number", async () => {
  const b = await booth();
  const [guest, number] = [randomUUID(), phone()];
  nova.prompt = "busy";
  for (let i = 0; i < 6; i++) assert.match(((await payToRequest(b.id, guest, song(), number, 99)) as { error: string }).error, /in a minute/);
  nova.prompt = "ok";
  assert.ok((await payToRequest(b.id, guest, song(), number, 99)).ok);
});

test("booths take turns, so a long list of refunds doesn't hold up the others", async () => {
  const [busy, small] = [await booth(), await booth()];
  for (let i = 1; i <= 3; i++) await paidFor(busy.id, i);
  const { receipt } = await paidFor(small.id);
  await owner`update mooziki_song_requests set created_at = now() - interval '13 hours' where booth_id = any(${[busy.id, small.id]})`;
  await settleAll(20000);
  assert.equal(nova.refunds.length, 4);
  assert.ok(nova.refunds.indexOf(receipt) < 2);
});

test("the regular job reports stalled refunds and payments nobody confirmed", async () => {
  const start = await settleAll(20000);
  const b = await booth();
  await paidFor(b.id);
  await moveTrack(b.id, 1, "waiting", "skipped");
  await later(b.id, "2 minutes");
  await settle(b.id);
  await payToRequest(b.id, randomUUID(), song(2), phone(), 99);
  await later(b.id, "6 minutes");
  // M-Pesa accepted the refund, then never said how it went.
  nova.refund = "lost";
  await owner`update mooziki_song_requests set updated_at = now() - interval '3 hours' where booth_id = ${b.id}`;
  const end = await settleAll(20000);
  assert.deepEqual([end.refundsStuck - start.refundsStuck, end.unconfirmed - start.unconfirmed], [1, 1]);
});

test("the app can't see NovaPay's phone numbers or other apps' payments", async () => {
  const columns = await owner`select column_name as name from information_schema.columns where table_schema = 'mooziki'`;
  assert.ok(columns.length && columns.every((c) => !/phone|raw/.test(c.name)));
  await owner`insert into novapay_mpesa_transactions (account_reference, app_id, status) values ('MZOTHERAPP22', 'other', 'COMPLETED')`;
  const seen = await db()`select 1 from mooziki.novapay_payments where reference = 'MZOTHERAPP22'`;
  await owner`delete from novapay_mpesa_transactions where account_reference = 'MZOTHERAPP22'`;
  assert.equal(seen.length, 0);
});
