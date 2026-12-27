-- M-Pesa payments through NovaPay. Needs NovaPay's two tables in the same database
-- (locally, db/local-novapay.sql stands in for them).

-- 'paying': sent by the guest, not paid for yet. The DJ never sees these.
alter table public.mooziki_song_requests drop constraint mooziki_song_requests_status_check;
alter table public.mooziki_song_requests add constraint mooziki_song_requests_status_check
  check (status in ('paying', 'waiting', 'queued', 'played', 'skipped', 'expired'));

drop index public.mooziki_song_requests_one_active;
create unique index mooziki_song_requests_one_active
  on public.mooziki_song_requests (booth_id, guest_id, track_id)
  where status in ('paying', 'waiting', 'queued');

create table public.mooziki_payments (
  id uuid primary key default gen_random_uuid(),
  -- One attempt per request: trying again makes a new request. No cascade, so a booth
  -- with payments can't be deleted by accident.
  request_id uuid not null unique references public.mooziki_song_requests (id),
  -- Sent to M-Pesa as the account number, and how NovaPay's record is found again.
  reference text not null unique check (char_length(reference) = 12),
  amount integer not null check (amount > 0),
  -- Only used to limit prompts. The number itself is never stored here.
  phone_hash text not null,
  state text not null default 'starting' check (state in
    ('starting', 'pending', 'paid', 'failed', 'refund_due', 'refunding', 'refunded', 'refund_failed')),
  -- failed: M-Pesa said no. unconfirmed: nobody told us either way.
  failure text check (failure in ('failed', 'unconfirmed')),
  checkout_id text,
  receipt text,
  refund_due_at timestamptz,
  refund_sent_at timestamptz,
  refund_tries integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index mooziki_payments_created on public.mooziki_payments (created_at desc);
create index mooziki_payments_phone on public.mooziki_payments (phone_hash, created_at desc);

alter table public.mooziki_payments enable row level security;
do $$
begin
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on public.mooziki_payments from anon, authenticated;
  end if;
end $$;

grant select, insert,
  update (state, failure, checkout_id, receipt, refund_due_at, refund_sent_at, refund_tries, updated_at)
  on public.mooziki_payments to mooziki_app;
create policy "app reads payments" on public.mooziki_payments
  for select to mooziki_app using (true);
create policy "app adds payments" on public.mooziki_payments
  for insert to mooziki_app with check (true);
create policy "app settles payments" on public.mooziki_payments
  for update to mooziki_app using (true) with check (true);

-- What NovaPay recorded for Mooziki: no other app's rows, no phone numbers. In a schema
-- of its own, which Supabase's public API doesn't serve.
create schema mooziki;
revoke all on schema mooziki from public;

create view mooziki.novapay_payments with (security_barrier = true) as
  select account_reference as reference, status, receipt_number as receipt, amount
  from public.novapay_mpesa_transactions where app_id = 'mooziki';
create view mooziki.novapay_refunds with (security_barrier = true) as
  select receipt_number as receipt, status
  from public.novapay_mpesa_reversals where app_id = 'mooziki';

grant usage on schema mooziki to mooziki_app;
grant select on mooziki.novapay_payments, mooziki.novapay_refunds to mooziki_app;
