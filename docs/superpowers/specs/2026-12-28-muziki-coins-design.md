# Muziki and coins: design

Status: approved in chat, 28 Dec 2026.

## Why
A guest whose song isn't played should be able to ask for another at once, without waiting
for M-Pesa to send money back and then paying again.

## Approaches
1. **Everything is coins (picked).** M-Pesa only ever buys coins, at KSh 1 each, and every
   paid request spends them. One set of money rules.
2. **Coins on the side.** Keep paying per song and add coins as a second way. A smaller
   change, but two sets of rules to keep right.

## Rules
- Every shilling M-Pesa confirms becomes a coin, whatever the amount and however late.
- A request costs its price in coins. If the guest is short, M-Pesa is asked for the
  difference only, and the coins are spent as soon as it's paid.
- Skipped: the coins come back after a minute, so the DJ can undo until then. Not played
  within 12 hours: they come back then.
- Coins can be bought ahead for 3, 5 or 10 songs. They don't expire and can't be turned
  back into money. The page says so before anyone pays. The app sends no M-Pesa refunds.
- Coins belong to the M-Pesa number that paid. A browser can see and spend the coins of
  every number that has paid from it, because the PIN is the proof. After losing the
  browser, the next payment from the same number brings them back.
- The DJ earns half of the coins spent on songs they play, however those were bought.

## How it's kept right
- `mooziki_coins` is a list of every coin bought, spent and returned. A balance is always
  the sum of it, never stored. The database itself allows one purchase per payment, and one
  spend and one return per request and wallet.
- Changes happen under the booth's lock, then the wallets' locks, always in that order.
- A wallet is found by a scramble of the phone number with a salt kept in the database, so
  changing NovaPay's key can't lose anyone's coins.

## The name
Everything people see says Muziki, at muziki.novaworks.pro. Pages at the old address
forward; its `/api/` keeps answering for pages that are still open and for NovaPay. The
database's names and the app id on NovaPay stay `mooziki`: nobody sees them, and changing
them could break live payments.

## Known limits
- If a friend pays from their phone number for a guest, the guest's browser can spend that
  friend's coins too.
- Holding money that can't be cashed out may be regulated in Kenya. The owner is checking.
