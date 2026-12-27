# DJ earnings and withdrawals: design

Status: approved in chat, 28 Dec 2026.

## Why
DJs should see what they've earned and get it out. Guests' money lands in Mooziki's
M-Pesa account, and NovaPay can't send money to a DJ yet.

## Approaches
1. **A person sends each withdrawal (picked).** The DJ asks, the owner sends the M-Pesa
   and marks it sent. Works now, and automatic sending can replace that step later.
2. **Automatic only.** Nobody could withdraw until Safaricom allows payouts.
3. **Earnings only.** Leaves withdrawing for later.

## Rules
- The DJ gets half of each paid song marked played. The share is saved with the payment,
  so changing it later can't change the past. Totals round down to a whole shilling, and
  the leftover half carries over.
- Skipped, expired and refunded songs earn nothing.
- A song's money is ready 24 hours after it's marked played. From then on the song can't
  be undone, so money that's ready never disappears.
- A withdrawal takes everything that's ready, at least KSh 100, one at a time.
- M-Pesa's charges come out of Mooziki's half.
- The first number saved for a booth stays. Only the owner can change it, because anyone
  with the DJ's link can open the page. The page only ever shows part of the number.
- Turning a withdrawal down puts the money back in the DJ's earnings.
- Marking one sent needs its M-Pesa code, and a code works once.

## What people see
**DJ:** an Earnings button, without the amount, because crowds can see the screen. It opens
a sheet: what's ready, what's coming, the number, Withdraw, and past withdrawals.

**Owner:** `/payouts/KEY`, a private link like a booth's. Each withdrawal shows who, how much
and the full number, with Mark sent, Change number and Turn down. Only a hash of the key is
stored, in `PAYOUTS_KEY_HASH`. Without it the page doesn't exist.

## Left out
Automatic sending, and telling the owner when someone asks: they have to look at the page.
