import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { addRequest, boothByKey, boothView, createBooth, guestRequests, moveTrack, setOpen, undoMove } from "../src/lib/booths.ts";
import { db } from "../src/lib/db.ts";
import { balance } from "../src/lib/coins.ts";
import { buyCoins, cleanPhone, payToRequest, settleAll, settleBooth, settleReference, takesPayments } from "../src/lib/payments.ts";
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
  nova.prompt = "ok";
  nova.prompts.length = 0;
  // Other tests' prompts would count towards the limits per minute.
  await owner`update mooziki_payments set created_at = created_at - interval '2 minutes'`;
});
after(async () => {
  console.error = quiet;
  const wallets = (await owner`select distinct wallet_hash from mooziki_payments where booth_id = any(${made})`).map((r) => r.wallet_hash);
  const mine = owner`select id from mooziki_wallets where phone_hash = any(${wallets})`;
  await owner`delete from mooziki_coins where wallet_id in (${mine})`;
  await owner`delete from mooziki_wallet_guests where wallet_id in (${mine})`;
  await owner`delete from mooziki_wallets where phone_hash = any(${wallets})`;
  await owner`delete from novapay_mpesa_transactions where account_reference in (select reference from mooziki_payments where booth_id = any(${made}))`;
  await owner`delete from mooziki_payments where booth_id = any(${made})`;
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
const later = async (id: string, by: string) => {
  await owner`update mooziki_payments set created_at = created_at - ${by}::interval where booth_id = ${id}`;
  await owner`update mooziki_song_requests set updated_at = updated_at - ${by}::interval where booth_id = ${id}`;
};
const states = async (id: string) =>
  (await owner`select state from mooziki_payments where booth_id = ${id} order by created_at`).map((r) => r.state);
const coins = (guest: string) => balance(db(), guest);

/** A guest who has paid and whose request has reached the DJ. */
async function paidFor(boothId: string, trackId = 1, guest = randomUUID(), number = phone()) {
  const before = nova.prompts.length;
  assert.deepEqual(await payToRequest(boothId, guest, song(trackId), number, 99), { ok: true, data: null });
  const { reference } = nova.prompts[before];
  const receipt = (await nova.finish(reference, "COMPLETED"))!;
  await settle(boothId);
  return { guest, reference, receipt, number };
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

/** A guest with this many coins and nothing requested. */
async function withCoins(boothId: string, amount = 297, guest = randomUUID(), number = phone()) {
  const before = nova.prompts.length;
  assert.ok((await buyCoins(boothId, guest, 297, number, 99)).ok);
  await nova.finish(nova.prompts[before].reference, "COMPLETED", amount);
  await settle(boothId);
  return { guest, number };
}

test("money that turns up late sends the song, or is kept as coins if the guest paid again", async () => {
  const b = await booth();
  const [guest, number] = [randomUUID(), phone()];
  await payToRequest(b.id, guest, song(), number, 99);
  await later(b.id, "6 minutes");
  await settle(b.id);
  assert.equal((await guestRequests(b.id, guest))[0].payment, "unconfirmed");

  await payToRequest(b.id, guest, song(), number, 99);
  await nova.finish(nova.prompts[1].reference, "COMPLETED");
  await nova.finish(nova.prompts[0].reference, "COMPLETED");
  await settle(b.id);
  assert.equal((await view(b.key)).rows[0].people, 1);
  assert.equal(await coins(guest), 99);
  assert.deepEqual((await guestRequests(b.id, guest)).map((r) => r.payment).sort(), ["kept", null].sort());

  const c = await booth();
  await payToRequest(c.id, randomUUID(), song(), phone(), 99);
  await later(c.id, "6 minutes");
  await settle(c.id);
  await setOpen(c.id, false);
  await nova.finish(nova.prompts[2].reference, "COMPLETED");
  await settle(c.id);
  assert.equal((await view(c.key)).rows.length, 1);
});

test("a wrong amount becomes coins: too little doesn't send the song, too much leaves change", async () => {
  const b = await booth();
  const [short, over] = [randomUUID(), randomUUID()];
  await payToRequest(b.id, short, song(1), phone(), 99);
  await payToRequest(b.id, over, song(2), phone(), 99);
  await nova.finish(nova.prompts[0].reference, "COMPLETED", 60);
  await nova.finish(nova.prompts[1].reference, "COMPLETED", 150);
  await settle(b.id);
  assert.deepEqual((await view(b.key)).rows.map((r) => r.trackId), [2]);
  assert.deepEqual([await coins(short), await coins(over)], [60, 51]);
  assert.equal((await guestRequests(b.id, short))[0].payment, "kept");
});

test("a skip gives everyone their coins once, after a minute, and undo stops it", async () => {
  const b = await booth();
  const people = [await paidFor(b.id), await paidFor(b.id)];
  const skip = await moveTrack(b.id, 1, "waiting", "skipped");
  assert.ok(skip.ok);
  await settle(b.id);
  assert.equal(await coins(people[0].guest), 0);
  assert.equal((await guestRequests(b.id, people[0].guest))[0].payment, "returning");
  assert.ok((await undoMove(b.id, skip.data)).ok);
  await later(b.id, "2 minutes");
  await settle(b.id);
  assert.equal(await coins(people[0].guest), 0);

  const again = await moveTrack(b.id, 1, "waiting", "skipped");
  assert.ok(again.ok);
  await later(b.id, "2 minutes");
  await Promise.all([1, 2, 3, 4].map(() => settle(b.id)));
  for (const p of people) assert.equal(await coins(p.guest), 99);
  assert.deepEqual(await undoMove(b.id, again.data), { ok: false, error: "Too late to undo: the guest has their coins back." });
  assert.equal((await guestRequests(b.id, people[0].guest))[0].payment, "returned");
  assert.equal((await view(b.key)).earned.requests, 0);
});

test("coins send the next song at once, with no number and no prompt", async () => {
  const b = await booth();
  const { guest } = await withCoins(b.id);
  const prompts = nova.prompts.length;
  assert.ok((await payToRequest(b.id, guest, song(1), null, 99, null, 0)).ok);
  assert.ok((await payToRequest(b.id, guest, song(2), null, 99)).ok);
  assert.equal(nova.prompts.length, prompts);
  assert.equal((await view(b.key)).rows.length, 2);
  assert.equal(await coins(guest), 99);
  await moveTrack(b.id, 1, "waiting", "played");
  const { requests, amount } = (await view(b.key)).earned;
  assert.deepEqual([requests, amount], [1, 49]);
});

test("M-Pesa is asked only for what's missing, and never for more than the page showed", async () => {
  const b = await booth();
  const { guest, number } = await withCoins(b.id, 60);
  assert.match(((await payToRequest(b.id, guest, song(), null, 99)) as { error: string }).error, /M-Pesa number/);
  assert.match(((await payToRequest(b.id, guest, song(), number, 99, null, 0)) as { error: string }).error, /coins have changed/);
  assert.ok((await payToRequest(b.id, guest, song(), number, 99, null, 39)).ok);
  assert.equal(nova.prompts.at(-1)!.amount, 39);
  await nova.finish(nova.prompts.at(-1)!.reference, "COMPLETED");
  await settle(b.id);
  assert.equal((await view(b.key)).rows.length, 1);
  assert.equal(await coins(guest), 0);
});

test("the same coins can't be spent twice, even at two booths at once", async () => {
  const [a, b] = [await booth(), await booth()];
  const { guest, number } = await withCoins(a.id, 99);
  // The same number on a second phone shares the wallet.
  const other = randomUUID();
  await owner`insert into mooziki_wallet_guests select ${other}, wallet_id from mooziki_wallet_guests where guest_id = ${guest}`;
  const tries = await Promise.all(
    [a, b].flatMap((x) => [guest, other].flatMap((g) => [1, 2].map((n) => payToRequest(x.id, g, song(n), null, 99)))),
  );
  assert.equal(tries.filter((r) => r.ok).length, 1);
  assert.equal(await coins(guest), 0);
  assert.ok(number);
});

test("coins spent while a payment was waiting leave its money in the wallet", async () => {
  const b = await booth();
  const { guest, number } = await withCoins(b.id, 60);
  assert.ok((await payToRequest(b.id, guest, song(), number, 99, null, 39)).ok);
  const [wallet] = await owner`select wallet_id as id from mooziki_wallet_guests where guest_id = ${guest}`;
  const [r] = await owner`
    insert into mooziki_song_requests (booth_id, guest_id, track_id, title, artist, fee_amount, is_test, status, coins)
    values (${b.id}, ${randomUUID()}, 9, 'Other', 'Artist', 60, false, 'played', 60) returning id`;
  await owner`insert into mooziki_coins (wallet_id, kind, amount, request_id) values (${wallet.id}, 'spent', -60, ${r.id})`;
  await nova.finish(nova.prompts.at(-1)!.reference, "COMPLETED");
  await settle(b.id);
  assert.equal(await coins(guest), 39);
  assert.equal((await guestRequests(b.id, guest))[0].payment, "kept");
});

test("a new phone gets the coins by paying from the same number, not by typing it", async () => {
  const b = await booth();
  const { number } = await withCoins(b.id);
  const fresh = randomUUID();
  assert.ok((await payToRequest(b.id, fresh, song(), number, 99)).ok);
  assert.equal(await coins(fresh), 0);
  await nova.finish(nova.prompts.at(-1)!.reference, "FAILED");
  await settle(b.id);
  assert.equal(await coins(fresh), 0);
  assert.ok((await payToRequest(b.id, fresh, song(), number, 99)).ok);
  await nova.finish(nova.prompts.at(-1)!.reference, "COMPLETED");
  await settle(b.id);
  assert.equal(await coins(fresh), 297);
});

test("a request can take coins from two numbers, and gives each its own back", async () => {
  const b = await booth();
  const { guest } = await withCoins(b.id, 60);
  await withCoins(b.id, 50, guest);
  assert.ok((await payToRequest(b.id, guest, song(), null, 99, null, 0)).ok);
  assert.equal(await coins(guest), 11);
  await moveTrack(b.id, 1, "waiting", "skipped");
  await later(b.id, "2 minutes");
  await settle(b.id);
  const each = await owner`select sum(c.amount)::int as n from mooziki_coins c join mooziki_wallet_guests g using (wallet_id)
    where g.guest_id = ${guest} group by wallet_id order by 1`;
  assert.deepEqual(each.map((r) => r.n), [50, 60]);
});

test("coins are sold only in the sizes shown, and count once", async () => {
  const b = await booth();
  const guest = randomUUID();
  for (const bad of [0, 1, -297, 298, NaN, "297" as unknown as number])
    assert.equal((await buyCoins(b.id, guest, bad, phone(), 99)).ok, false);
  assert.equal((await buyCoins(b.id, guest, 495, "nope", 99)).ok, false);
  assert.equal(nova.prompts.length, 0);
  assert.ok((await buyCoins(b.id, guest, 495, phone(), 99)).ok);
  assert.equal(await coins(guest), 0);
  await nova.finish(nova.prompts[0].reference, "COMPLETED");
  await Promise.all([1, 2, 3, 4].map(() => settle(b.id)));
  assert.equal(await coins(guest), 495);
});

test("changing NovaPay's key loses nobody's coins", async () => {
  const b = await booth();
  const { number } = await withCoins(b.id);
  process.env.NOVAPAY_APP_KEY = "another";
  const { guest } = await paidFor(b.id, 1, randomUUID(), number);
  process.env.NOVAPAY_APP_KEY = "test";
  assert.equal(await coins(guest), 297);
});

test("a played song is kept, counted and never given back", async () => {
  const b = await booth();
  const { guest } = await paidFor(b.id);
  await paidFor(b.id);
  await addRequest(b.id, randomUUID(), song(2), 99);
  await moveTrack(b.id, 1, "waiting", "played");
  await moveTrack(b.id, 2, "waiting", "played");
  await owner`update mooziki_song_requests set created_at = now() - interval '13 hours' where booth_id = ${b.id}`;
  await settle(b.id);
  assert.equal(await coins(guest), 0);
  const { requests, amount } = (await view(b.key)).earned;
  assert.deepEqual({ requests, amount }, { requests: 2, amount: 99 });
});

test("the regular job gives back the coins of songs left for 12 hours", async () => {
  const b = await booth();
  const [one, two] = [await paidFor(b.id, 1), await paidFor(b.id, 2)];
  await moveTrack(b.id, 2, "waiting", "queued");
  await owner`update mooziki_song_requests set created_at = now() - interval '13 hours' where booth_id = ${b.id}`;
  await settleAll(20000);
  await settleAll(20000);
  assert.deepEqual([await coins(one.guest), await coins(two.guest)], [99, 99]);
  assert.equal((await guestRequests(b.id, one.guest))[0].payment, "returned");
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

test("the regular job reports payments nobody confirmed", async () => {
  const start = await settleAll(20000);
  const b = await booth();
  await payToRequest(b.id, randomUUID(), song(2), phone(), 99);
  await later(b.id, "6 minutes");
  const end = await settleAll(20000);
  assert.equal(end.unconfirmed - start.unconfirmed, 1);
});

test("the catch-up turns payments from before coins into coins, once", async () => {
  const b = await booth();
  const at = async (status: string, trackId: number) => {
    const [guest, reference] = [randomUUID(), `MZOLD${String(randomInt(1e7)).padStart(7, "0")}`];
    const [r] = await owner`
      insert into mooziki_song_requests (booth_id, guest_id, track_id, title, artist, fee_amount, is_test, status)
      values (${b.id}, ${guest}, ${trackId}, 'Old', 'Artist', 99, false, ${status}) returning id`;
    await owner`insert into mooziki_payments (request_id, reference, amount, phone_hash, state)
      values (${r.id}, ${reference}, 99, 'x', ${status === "skipped" ? "refund_due" : "paid"})`;
    await owner`insert into novapay_mpesa_transactions (account_reference, app_id, status, amount, phone_number)
      values (${reference}, 'mooziki', 'COMPLETED', 99, ${"254" + phone().slice(1)})`;
    return guest;
  };
  const [played, waiting, skipped] = [await at("played", 1), await at("waiting", 2), await at("skipped", 3)];
  const file = await readFile(new URL("../db/migrations/007_coins_catch_up.sql", import.meta.url), "utf8");
  const one = await owner.reserve();
  await one.unsafe(file);
  await one.unsafe(file);
  one.release();
  assert.deepEqual([await coins(played), await coins(waiting), await coins(skipped)], [0, 0, 99]);
  assert.equal((await view(b.key)).earned.amount, 49);
  await moveTrack(b.id, 2, "waiting", "skipped");
  await later(b.id, "2 minutes");
  await settle(b.id);
  assert.equal(await coins(waiting), 99);
});

test("the app can't see NovaPay's phone numbers or other apps' payments", async () => {
  const columns = await owner`select column_name as name from information_schema.columns where table_schema = 'mooziki'`;
  assert.ok(columns.length && columns.every((c) => !/phone|raw/.test(c.name)));
  await owner`insert into novapay_mpesa_transactions (account_reference, app_id, status) values ('MZOTHERAPP22', 'other', 'COMPLETED')`;
  const seen = await db()`select 1 from mooziki.novapay_payments where reference = 'MZOTHERAPP22'`;
  await owner`delete from novapay_mpesa_transactions where account_reference = 'MZOTHERAPP22'`;
  assert.equal(seen.length, 0);
});
