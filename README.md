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

`npm test` checks the booth rules against the database in `.env.local`. Tests
delete the booths they make.

## Go live

The tables are already in the shared Novaworks Supabase project, as
`mooziki_booths` and `mooziki_song_requests`. The app has
its own login there, `mooziki_app`, which can only use those two tables. What's left:

1. Run `npm run db:password` in your own terminal and follow its two steps. It
   sets the login's password and gives you `DATABASE_URL` for Vercel.
2. Deploy.

Don't use the main `postgres` login: it can read every other app's data.

For a different database, run the files in `db/migrations/` on it once, in order.
Then change the project name in the address that `npm run db:password` prints.

## How it fits together

| Address | Who | What |
| --- | --- | --- |
| `/` | Everyone | Join a booth by code, or open one |
| `/r/CODE` | Guests | Search, request, follow status |
| `/booth/KEY` | The DJ | Queue, QR code, pause. The key is the only access control |

Requests are marked as tests and nothing is charged. The design is in
`docs/superpowers/specs/`.
