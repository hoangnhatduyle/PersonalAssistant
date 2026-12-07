-- Arthur's calls: the user's choices, and one row for each time he rang them
-- (src/lib/arthur-calls). The row is also the claim that stops a second ring.

-- NULL means never chosen: no calls. Existing row-level security covers it.
alter table public.user_preferences add column arthur_calls jsonb
  constraint user_preferences_arthur_calls_is_object check (arthur_calls is null or jsonb_typeof(arthur_calls) = 'object');

create table public.arthur_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- The user's own calendar day, which the daily limit is counted in.
  local_day date not null,
  -- At most two calls a day, whatever runs at the same time. The second is for urgent reasons only.
  slot smallint not null check (slot in (1, 2)),
  kind text not null check (kind in ('interview', 'final_warning', 'urgent_task', 'no_study', 'high_task', 'clash', 'follow_up')),
  item_key text not null check (char_length(item_key) between 1 and 300),
  urgent boolean not null,
  reason text not null check (char_length(reason) between 1 and 200),
  opening_line text not null check (char_length(opening_line) between 1 and 400),
  status text not null default 'ringing' check (status in ('ringing', 'answered', 'declined', 'missed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint arthur_calls_second_is_urgent check (slot = 1 or urgent),
  constraint arthur_calls_one_per_slot unique (user_id, local_day, slot),
  constraint arthur_calls_one_per_item_a_day unique (user_id, local_day, item_key)
);

create index arthur_calls_user_item_idx on public.arthur_calls (user_id, item_key);

alter table public.arthur_calls enable row level security;

create policy arthur_calls_select on public.arthur_calls
  for select using ((select auth.uid()) = user_id);

-- Only the server writes: a caller must not be able to invent what Arthur will say.
revoke insert, update, delete on public.arthur_calls from anon, authenticated;

create trigger trg_arthur_calls_set_updated_at
before update on public.arthur_calls
for each row execute function public.set_updated_at();

create function public.delete_expired_arthur_calls()
returns setof public.arthur_calls
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  delete from public.arthur_calls
  where created_at < now() - interval '90 days'
  returning *;
end;
$$;

revoke execute on function public.delete_expired_arthur_calls() from public, anon, authenticated;
grant execute on function public.delete_expired_arthur_calls() to service_role;

select cron.schedule(
  'arthur-calls-retention-sweep',
  '37 4 * * *',
  $cron$select public.delete_expired_arthur_calls();$cron$
);
