-- Coins. Run before deploying the version that uses it, then run 007 right after deploying.
-- The version before this one keeps working with it.

-- Scrambles phone numbers for wallets. Never change it: coins couldn't be matched to numbers.
create table public.mooziki_salt (
  only_row boolean primary key default true check (only_row),
  salt text not null default encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'utf8')), 'hex')
);
insert into public.mooziki_salt default values;

-- One per M-Pesa number that has paid.
create table public.mooziki_wallets (
  id uuid primary key default gen_random_uuid(),
  phone_hash text not null unique,
  created_at timestamptz not null default now()
);
-- Browsers that number has paid from. They can see and spend its coins.
create table public.mooziki_wallet_guests (
  guest_id uuid not null,
  wallet_id uuid not null references public.mooziki_wallets (id),
  created_at timestamptz not null default now(),
  primary key (guest_id, wallet_id)
);

-- Coins a request took. The DJ earns their share of these once it's played.
alter table public.mooziki_song_requests
  add column coins integer not null default 0 check (coins >= 0),
  add column dj_percent integer not null default 50 check (dj_percent between 0 and 100);
grant update (coins) on public.mooziki_song_requests to mooziki_app;

-- A payment can now buy coins without a request, so it needs its own booth and guest.
alter table public.mooziki_payments
  alter column request_id drop not null,
  add column booth_id uuid references public.mooziki_booths (id),
  add column guest_id uuid,
  add column wallet_hash text;
create index mooziki_payments_booth on public.mooziki_payments (booth_id, created_at desc);
create index mooziki_payments_guest on public.mooziki_payments (guest_id, created_at desc);

-- Every coin bought, spent and returned. A balance is always the sum. Rows are never changed.
create table public.mooziki_coins (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.mooziki_wallets (id),
  kind text not null check (kind in ('bought', 'spent', 'returned')),
  amount integer not null check (case when kind = 'spent' then amount < 0 else amount > 0 end),
  payment_id uuid unique references public.mooziki_payments (id),
  request_id uuid references public.mooziki_song_requests (id),
  created_at timestamptz not null default now(),
  check ((kind = 'bought') = (payment_id is not null)),
  check ((kind = 'bought') = (request_id is null)),
  -- A request takes coins from a wallet once, and gives them back once.
  unique (request_id, wallet_id, kind)
);
create index mooziki_coins_wallet on public.mooziki_coins (wallet_id);

alter table public.mooziki_salt enable row level security;
alter table public.mooziki_wallets enable row level security;
alter table public.mooziki_wallet_guests enable row level security;
alter table public.mooziki_coins enable row level security;
do $$
begin
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on public.mooziki_salt, public.mooziki_wallets, public.mooziki_wallet_guests, public.mooziki_coins
      from anon, authenticated;
  end if;
end $$;

grant select on public.mooziki_salt to mooziki_app;
grant select, insert on public.mooziki_wallets, public.mooziki_wallet_guests, public.mooziki_coins to mooziki_app;
create policy "app reads salt" on public.mooziki_salt for select to mooziki_app using (true);
create policy "app reads wallets" on public.mooziki_wallets for select to mooziki_app using (true);
create policy "app adds wallets" on public.mooziki_wallets for insert to mooziki_app with check (true);
create policy "app reads wallet guests" on public.mooziki_wallet_guests for select to mooziki_app using (true);
create policy "app adds wallet guests" on public.mooziki_wallet_guests for insert to mooziki_app with check (true);
create policy "app reads coins" on public.mooziki_coins for select to mooziki_app using (true);
create policy "app adds coins" on public.mooziki_coins for insert to mooziki_app with check (true);
