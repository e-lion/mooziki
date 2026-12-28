# Muziki

Guests scan a DJ's code and request songs. The DJ runs the queue from a private
link. Nobody signs in.

## Run it

```bash
npm install
docker compose up -d        # local Postgres, tables included
cp .env.example .env.local
npm run dev
```

To try it on a real phone, open the app on your computer through its network
address (shown by `npm run dev`), so the QR code points somewhere the phone can reach.

`npm test` checks the booth and payment rules against the database in `.env.local`.
Tests delete what they make, use a pretend NovaPay, and never touch a phone.

To click through payments, use the settings at the end of `.env.example`. With the
pretend NovaPay, numbers ending in 1 cancel, 2 never answer, 3 are refused, and the
rest pay.

## Go live

The tables are already in the shared Novaworks Supabase project, as
`mooziki_booths`, `mooziki_song_requests`, `mooziki_payments`, `mooziki_coins` and others starting the same way. The app has
its own login there, `mooziki_app`, which can only use Muziki's tables. What's left:

1. Run `npm run db:password` in your own terminal and follow its two steps. It
   sets the login's password and gives you `DATABASE_URL` for Vercel.
2. Deploy.

Don't use the main `postgres` login: it can read every other app's data.

For a different database, run the files in `db/migrations/` on it once, in order.
Then change the project name in the address that `npm run db:password` prints.

## Payments

Requests cost coins, and guests buy coins through [NovaPay](https://pay.novaworks.pro) at
KSh 1 each. Skipped songs give their coins back after a minute, and songs nobody played
after 12 hours. The app sends no M-Pesa refunds. Payments are off until everything here is
done, and requests are free until then.

1. Run `db/migrations/003_payments.sql` and `004_payment_limits.sql` on the database
   **before** deploying this version.
2. Run `npm run payments:setup` in your own terminal. It makes the keys, adds Muziki to
   NovaPay's server and saves the first four settings below in Vercel. Nothing secret is shown.
3. Run `006_coins.sql` on the database, deploy again, then run `007_coins_catch_up.sql`
   straight after. It turns payments made before coins into coins, and is safe to repeat.

| Setting | What it is |
| --- | --- |
| `NOVAPAY_APP_KEY` | Muziki's key on NovaPay. Its app id there must be exactly `mooziki` |
| `CRON_SECRET` | A long random string. Protects the regular job |
| `SUPPORT_CONTACT` | Phone or email shown to guests whose payment gets stuck |
| `PAYMENTS_BOOTHS` | Booth codes that charge, like `ABCDE,FGHJK`, or `all` |
| `NEXT_PUBLIC_BASE_FEE` | The price in KSh. 99 if missing |

To stop charging, clear `PAYMENTS_BOOTHS` and redeploy. Keep the key and secret, or coins
stop coming back too. A regular job runs every 15 minutes and logs an error if anything needs a look.

Payments that need a person:

```sql
select reference, amount, created_at from mooziki_payments
where failure = 'unconfirmed' and created_at > now() - interval '7 days' order by created_at desc;
```

Look for the reference on the M-Pesa statement: the guest may have paid.

All the coins guests are holding, which is money you owe them songs for:

```sql
select sum(amount) from mooziki_coins;
```

## The old name

The app was called Mooziki. Its database names, its NovaPay app id and this folder still are:
nobody sees them, and changing them could break live payments. `next.config.ts` forwards the
old address, so keep `mooziki.novaworks.pro` pointed at the same project.

## Paying DJs

DJs get half of each paid song they play, ready to withdraw a day later. They ask from
Earnings on their booth page. NovaPay can't send money to them, so a person does:

1. Run `db/migrations/005_dj_earnings.sql` on the database **before** deploying this version.
2. Run `npm run payouts:link` in your own terminal, then deploy. It shows your private
   payouts link once. Anyone with the link can see DJs' numbers, so keep it to yourself.
   Running it again makes a new link and ends the old one.
3. Open the link to see who's waiting. Send the M-Pesa, then enter its code to mark it sent.

Nothing tells you when a DJ asks, so check the page regularly.

## How it fits together

| Address | Who | What |
| --- | --- | --- |
| `/` | Guests | Join a booth by code |
| `/dj` | DJs | Open a booth |
| `/r/CODE` | Guests | Search, request, follow status |
| `/booth/KEY` | The DJ | Queue, QR code, pause, earnings. The key is the only access control |
| `/payouts/KEY` | The owner | DJs' withdrawals. Same idea, one key |

`src/lib/payments.ts`, `src/lib/coins.ts` and `src/lib/earnings.ts` hold the money rules. The designs are in `docs/superpowers/specs/`.
