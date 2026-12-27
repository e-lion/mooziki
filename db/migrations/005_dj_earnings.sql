-- DJ earnings and withdrawals. Run before deploying the version that uses it.

-- The DJ's share, saved with each payment so a later change can't rewrite the past.
alter table public.mooziki_payments add column dj_percent integer not null default 50
  check (dj_percent between 0 and 100);

-- Where the DJ's money goes. The first number saved stays unless the owner changes it.
alter table public.mooziki_booths add column payout_phone text check (payout_phone ~ '^254[17][0-9]{8}$');
grant update (payout_phone) on public.mooziki_booths to mooziki_app;

create table public.mooziki_withdrawals (
  id uuid primary key default gen_random_uuid(),
  -- No cascade, so a booth that has been paid can't be deleted by accident.
  booth_id uuid not null references public.mooziki_booths (id),
  amount integer not null check (amount > 0),
  phone text not null check (phone ~ '^254[17][0-9]{8}$'),
  state text not null default 'requested' check (state in ('requested', 'sent', 'turned_down')),
  -- The M-Pesa code of the money sent. Each code settles one withdrawal.
  receipt text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state = 'sent') = (receipt is not null))
);
create unique index mooziki_withdrawals_one_open on public.mooziki_withdrawals (booth_id) where state = 'requested';
create index mooziki_withdrawals_booth on public.mooziki_withdrawals (booth_id, created_at desc);

alter table public.mooziki_withdrawals enable row level security;
do $$
begin
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on public.mooziki_withdrawals from anon, authenticated;
  end if;
end $$;

grant select, insert, update (state, receipt, phone, updated_at) on public.mooziki_withdrawals to mooziki_app;
create policy "app reads withdrawals" on public.mooziki_withdrawals
  for select to mooziki_app using (true);
create policy "app adds withdrawals" on public.mooziki_withdrawals
  for insert to mooziki_app with check (true);
create policy "app settles withdrawals" on public.mooziki_withdrawals
  for update to mooziki_app using (true) with check (true);
