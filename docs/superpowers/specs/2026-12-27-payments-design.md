# M-Pesa payments: design

Status: approved in chat, 27 Dec 2026.

## Why
Requests should earn money without guests losing it on songs that never play.

## Approaches
1. **Pay to request (picked).** Guests pay when they send a song. Skipped and unplayed
   songs are refunded. The DJ only sees serious requests; refunds must be reliable.
2. **Pay when accepted.** Few refunds, but the prompt can arrive when the guest is
   dancing, and the DJ waits on unpaid songs.
3. **Pay, no refunds.** Simplest, and unfair on skipped songs.

## What people see
**Guest**
1. Picks a song. The sheet shows the price, asks for an M-Pesa number and says:
   "If the DJ doesn't play it, you get your money back." The phone remembers the number.
2. Taps "Pay KSh 99". The request shows "Enter your PIN on your phone".
3. Paid: "Sent to the DJ", then as now. Cancelled or timed out: "Not paid", with a
   button to try again.
4. Skipped or unplayed: "Refund on its way", then "Refunded". If it fails three times:
   "Refund delayed", with the M-Pesa receipt and a NovaWorks contact (owner to supply).

**DJ**
- Sees a request only once it's paid. Merged songs still show how many people asked.
- Sees "Played: 12 songs, KSh 1,188" for the booth. It's a record, not a balance.

## Rules
- One price for every booth, KSh 99, set on the server. The browser
  sends the price it showed, only so a page with an old price is told to reload.
- Mark played keeps the money. It's the only thing that does.
- Skip refunds everyone who paid for that song, in full, after 60 seconds. Undo cancels
  the refund until then. After that, undo says the song is already being refunded.
- A paid song still waiting or queued 12 hours after it was sent is refunded.
- If a payment lands after the booth was paused, the DJ still gets the request. If it
  lands after the 12 hours, it's refunded.
- Prompts: one at a time per guest and per phone number, and at most five unpaid prompts
  an hour per number, so nobody can pester a stranger's phone. Requests that are waiting
  for a PIN count towards the five a guest can have.
- Mooziki sends at most 15 prompts a minute, under NovaPay's limit of 20. Past that,
  guests see "Lots of people are paying right now. Try again in a minute."

## How it works
- `mooziki_payments`: one row per attempt, each with a request of its own, with the amount, a
  12-character reference, NovaPay's checkout id, the receipt, the state and when a refund
  is due. The phone number is kept only as a keyed hash, for the limits above. NovaPay
  already holds the number itself.
- States: `starting`, `pending`, `paid`, `failed`, `refund_due`, `refunding`, `refunded`,
  `refund_failed`. Requests gain one status, `paying`, which the DJ never sees.
- The row is saved before NovaPay is called. If the answer is lost, the reference finds
  the payment later, so a guest is never charged for something Mooziki forgot.
- **NovaPay's record is the truth.** Two read-only views show Mooziki its own payments and
  refunds, without phone numbers. NovaPay's webhook only says "look now". A forged one
  changes nothing.
- One function, `settle`, reads those views and moves rows forward. The webhook, the
  guest's page and the DJ's page all trigger it, and a daily job catches the rest. It is
  safe to run twice or at the same time.
- Refunds go through NovaPay's `/reversal`, which allows one per receipt and takes the
  amount from its own record. A failed refund is tried three times: at once,
  after 5 minutes, then after an hour. NovaPay being busy or not set up doesn't count.
- A refund with no page open waits for the daily job, around 17:00 in Nairobi. By then
  everything sent before 05:00 has passed its 12 hours, so a night's refunds go out the
  next day.

## Safety switches
- Unless the NovaPay key, the daily job's secret and a support contact are all set, Mooziki works as it does today: free, marked as a test.
- `PAYMENTS_BOOTHS` names the booth codes that charge, or `all`. The first real payment
  runs in one booth while every other booth stays free.
- The key lives only on the server. Tests use a fake NovaPay and never touch a phone.

## Not in this change
- Paying DJs, or deciding their share. NovaPay can't send money out except as refunds.
- Different prices per DJ, tips, or paying to jump the queue.
- An admin screen. Refunds that fail three times are found with a query in the README.

## Known limits
- A DJ could mark a song played without playing it. The guest's receipt is the evidence.
- If NovaPay can't save its own record of a prompt, Mooziki can't see that payment. The
  M-Pesa statement would show it, with Mooziki's reference.

## Steps
1. `db/migrations/003_payments.sql`: table, views, and the app login's access to them.
2. Payment rules and NovaPay client, with tests against a fake NovaPay.
3. Webhook, daily job, guest and DJ screens.
4. Full run in a browser with the fake. Pull request.
5. Owner: add Mooziki's key and refund permission to NovaPay, and the settings to Vercel,
   including the support contact.
6. With the owner's go-ahead: one real KSh 99 payment and refund in one booth, then `all`.

## Must hold (tested)
- The DJ never sees an unpaid request, and a paid one always reaches the DJ or is refunded.
- No payment is refunded twice, and a played song is never refunded.
- Double taps, repeated webhooks and forged webhooks charge, add and refund nothing extra.
- A lost answer, a missed webhook and a late payment all end up settled.
- The app login can't read other apps' payments or anyone's phone number.
