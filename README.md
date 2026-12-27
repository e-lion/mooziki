# Mooziki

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
`mooziki_booths`, `mooziki_song_requests` and `mooziki_payments`. The app has
its own login there, `mooziki_app`, which can only use Mooziki's tables. What's left:

1. Run `npm run db:password` in your own terminal and follow its two steps. It
   sets the login's password and gives you `DATABASE_URL` for Vercel.
2. Deploy.

Don't use the main `postgres` login: it can read every other app's data.

For a different database, run the files in `db/migrations/` on it once, in order.
Then change the project name in the address that `npm run db:password` prints.

## Payments

Guests pay through [NovaPay](https://pay.novaworks.pro). Skipped songs are refunded after
a minute, and songs nobody played after 12 hours. Payments are off until everything here
is done, and requests are free until then.

1. Run `db/migrations/003_payments.sql` and `004_payment_limits.sql` on the database
   **before** deploying this version.
2. Run `npm run payments:setup` in your own terminal. It makes the keys, adds Mooziki to
   NovaPay's server and saves the first four settings below in Vercel. Nothing secret is shown.
3. Deploy again.

| Setting | What it is |
| --- | --- |
| `NOVAPAY_APP_KEY` | Mooziki's key on NovaPay. Its app id there must be exactly `mooziki` |
| `CRON_SECRET` | A long random string. Protects the regular refund job |
| `SUPPORT_CONTACT` | Phone or email shown to guests whose payment or refund gets stuck |
| `PAYMENTS_BOOTHS` | Booth codes that charge, like `ABCDE,FGHJK`, or `all` |
| `NEXT_PUBLIC_BASE_FEE` | The price in KSh. 99 if missing |

To stop charging, clear `PAYMENTS_BOOTHS` and redeploy. Keep the key and secret, or refunds
stop too. A regular job runs every 15 minutes and logs an error if anything needs a look.

Payments that need a person:

```sql
select p.receipt, p.reference, p.amount, p.state, p.failure, p.refund_tries, p.created_at
from mooziki_payments p join mooziki_song_requests r on r.id = p.request_id
where p.state = 'refund_failed' or p.failure = 'unconfirmed'
  or (p.state in ('refund_due', 'refunding') and r.updated_at < now() - interval '2 hours')
order by p.created_at desc;
```

For `unconfirmed`, look for the reference on the M-Pesa statement: the guest may have paid.

## How it fits together

| Address | Who | What |
| --- | --- | --- |
| `/` | Everyone | Join a booth by code, or open one |
| `/r/CODE` | Guests | Search, request, follow status |
| `/booth/KEY` | The DJ | Queue, QR code, pause. The key is the only access control |

`src/lib/payments.ts` holds the money rules. The designs are in `docs/superpowers/specs/`.
