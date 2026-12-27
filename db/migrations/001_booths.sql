-- Booths are opened with a private key; only its hash is stored.
create table public.mooziki_booths (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  key_hash text not null unique,
  dj_name text not null check (char_length(dj_name) between 1 and 40),
  is_open boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.mooziki_song_requests (
  id uuid primary key default gen_random_uuid(),
  booth_id uuid not null references public.mooziki_booths (id) on delete cascade,
  guest_id uuid not null,
  track_id bigint not null,
  title text not null,
  artist text not null,
  art_url text,
  fee_amount integer not null check (fee_amount >= 0),
  -- Every request is a test until real payments exist.
  is_test boolean not null default true,
  status text not null default 'waiting'
    check (status in ('waiting', 'queued', 'played', 'skipped', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One active request per guest per song, which also makes double taps harmless.
create unique index mooziki_song_requests_one_active
  on public.mooziki_song_requests (booth_id, guest_id, track_id)
  where status in ('waiting', 'queued');

create index mooziki_song_requests_booth_recent
  on public.mooziki_song_requests (booth_id, created_at desc);

-- Only the server's own connection may touch these. On Supabase, RLS with no
-- policies keeps the public API out, and so does removing its default grants.
alter table public.mooziki_booths enable row level security;
alter table public.mooziki_song_requests enable row level security;

do $$
begin
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on public.mooziki_booths, public.mooziki_song_requests from anon, authenticated;
  end if;
end $$;
