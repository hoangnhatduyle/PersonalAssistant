-- The daily limit now counts answered calls only, so a missed or declined call
-- must give its slot back. What still must not happen is two calls ringing at
-- once, which is what stops two scheduled runs placing the same call twice.
update public.arthur_calls set status = 'missed' where status = 'ringing' and created_at < now() - interval '2 minutes';

alter table public.arthur_calls drop constraint arthur_calls_one_per_slot;

create unique index arthur_calls_one_ringing on public.arthur_calls (user_id) where status = 'ringing';
