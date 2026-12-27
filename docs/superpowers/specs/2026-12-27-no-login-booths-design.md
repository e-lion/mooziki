# No-login booths: design and plan

Approved in chat, 27 Dec 2026.

## Why
A guest in a loud, dark room should go from QR code to sent request in seconds.
A DJ should have a working booth before their first track ends. Accounts get in
the way of both.

## Approaches considered
1. **Private link (picked).** A booth is opened by an unguessable link. Fastest
   start. Anyone holding the link controls the booth, and a lost link is lost.
2. **Google sign-in for DJs.** Recoverable, but adds a step before the first gig.
3. **Accounts for everyone (what existed).** Slowest for guests, no benefit yet.

## What it does
- **Guest** (`/r/CODE`): scan, search, tap a song, confirm. Status updates live.
  A cookie remembers which requests are theirs. Five active requests per booth.
- **DJ** (`/booth/KEY`): enter a name, get a booth with QR code, short code and
  private link. Repeat requests for a song merge into one row with a count. Add
  to queue, skip, mark played, undo, pause requests. Screen stays awake.
- **Home** (`/`): join a booth or start one. Invented DJ numbers removed.
- Requests go stale after 12 hours, so next week's gig starts clean.

## Not in this change
Real M-Pesa payment, refunds, DJ cash-out. The fee is shown as a test and never
adds up to a balance. The live tables sit in the shared Novaworks database, named
`mooziki_*` like the other apps there (owner's choice).

## Builder's calls
- Plain Postgres through `DATABASE_URL`, used only by the server. Supabase, Neon
  or any other host works. Sign-in and the Supabase client are removed.
- Only a hash of the private key is stored. The key is sent in a header when
  polling, and booth pages send no referrer and are not indexed.
- Live updates poll every 4 seconds while the page is visible.
- Look: plum ground, marigold action, coral and turquoise livery stripes. Bungee
  for names and headings, Atkinson Hyperlegible Next for everything else.

## Plan
1. `db/migrations/001_booths.sql`, `src/lib/{db,booths}.ts`; tests in `tests/`.
2. `src/app/actions.ts`, `/api/search`, `/api/guest/[code]`, `/api/booth`.
3. Guest screens. 4. Booth screens. 5. Home page; remove login, profiles, proxy.
6. Drive both flows in a browser at phone and desktop sizes.

## Must hold (tested)
- A guest only sees their own requests; a DJ only sees their own booth.
- A second guest asking for a queued song joins the queue, not the waiting list.
- The same guest can't stack one song twice; a double tap is harmless.
- A paused booth refuses requests; a wrong key opens nothing.
- Undo restores a skipped or played song. Stale requests disappear.
