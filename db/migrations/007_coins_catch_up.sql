-- Turns payments made before coins into coins. Run right after deploying the coins version.
-- Safe to run again. Songs already refunded on M-Pesa, or being refunded, are left alone.
begin;

update public.mooziki_payments p set booth_id = r.booth_id, guest_id = r.guest_id,
  wallet_hash = encode(sha256(convert_to(s.salt || n.phone_number, 'utf8')), 'hex')
from public.mooziki_song_requests r, public.novapay_mpesa_transactions n, public.mooziki_salt s
where r.id = p.request_id and n.account_reference = p.reference and n.app_id = 'mooziki' and p.wallet_hash is null;

create temp table old on commit drop as
  select p.id, p.wallet_hash, p.guest_id, p.request_id, floor(n.amount)::int as amount, r.status
  from public.mooziki_payments p
  join public.mooziki_song_requests r on r.id = p.request_id
  join public.novapay_mpesa_transactions n on n.account_reference = p.reference and n.app_id = 'mooziki'
  where p.state in ('paid', 'refund_due', 'refund_failed') and n.status = 'COMPLETED' and p.wallet_hash is not null
    and not exists (select from public.mooziki_coins c where c.payment_id = p.id);

insert into public.mooziki_wallets (phone_hash) select distinct wallet_hash from old on conflict do nothing;
insert into public.mooziki_wallet_guests (guest_id, wallet_id)
  select distinct o.guest_id, w.id from old o join public.mooziki_wallets w on w.phone_hash = o.wallet_hash on conflict do nothing;
insert into public.mooziki_coins (wallet_id, kind, amount, payment_id)
  select w.id, 'bought', o.amount, o.id from old o join public.mooziki_wallets w on w.phone_hash = o.wallet_hash;
-- Skipped and unplayed songs simply leave their coins in the wallet.
insert into public.mooziki_coins (wallet_id, kind, amount, request_id)
  select w.id, 'spent', -o.amount, o.request_id from old o join public.mooziki_wallets w on w.phone_hash = o.wallet_hash
  where o.status in ('waiting', 'queued', 'played');
update public.mooziki_song_requests r set coins = o.amount from old o
  where r.id = o.request_id and o.status in ('waiting', 'queued', 'played');
update public.mooziki_payments p set state = 'paid', refund_due_at = null from old o
  where p.id = o.id and p.state <> 'paid';

commit;
