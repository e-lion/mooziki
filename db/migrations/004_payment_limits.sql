-- Tighter limits on M-Pesa prompts. Run before deploying the version that uses it.

-- Which network a prompt was asked for from, scrambled. Only used to limit prompts.
alter table public.mooziki_payments add column address_hash text;

-- not_sent: NovaPay turned it away, so no phone ever rang.
alter table public.mooziki_payments drop constraint mooziki_payments_failure_check;
alter table public.mooziki_payments add constraint mooziki_payments_failure_check
  check (failure in ('failed', 'unconfirmed', 'not_sent'));
