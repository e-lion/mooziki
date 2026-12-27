-- LOCAL ONLY. Stands in for NovaPay's tables, which already exist in the live database.
-- scripts/fake-novapay.ts writes to them. Never run this against the live database.
create table public.novapay_mpesa_transactions (
  id uuid primary key default gen_random_uuid(),
  checkout_request_id text,
  receipt_number text,
  amount numeric,
  phone_number text,
  status text,
  account_reference text,
  app_id text,
  client_callback_url text,
  created_at timestamptz default now()
);
create table public.novapay_mpesa_reversals (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  app_id text not null,
  amount numeric not null,
  status text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
