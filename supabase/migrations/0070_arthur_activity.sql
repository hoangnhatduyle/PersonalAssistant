-- What Arthur has done for the user: approved changes, email checks, reports,
-- calls and uses of the backup voice (src/lib/assistant/activity.ts). One short
-- line each, never what was said. Kept 90 days.
create table public.arthur_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('change', 'email_check', 'briefing', 'weekly_review', 'call', 'voice_fallback')),
  summary text not null check (char_length(summary) between 1 and 300),
  created_at timestamptz not null default now()
);

create index arthur_activity_user_id_created_at_idx on public.arthur_activity (user_id, created_at desc);

alter table public.arthur_activity enable row level security;

create policy arthur_activity_select on public.arthur_activity
  for select using ((select auth.uid()) = user_id);
create policy arthur_activity_insert on public.arthur_activity
  for insert with check ((select auth.uid()) = user_id);

-- A record: the owner reads and appends, nothing more, and the database sets the time.
revoke insert, update, delete on public.arthur_activity from anon, authenticated;
grant insert (user_id, kind, summary) on public.arthur_activity to authenticated;

create function public.delete_expired_arthur_activity()
returns setof public.arthur_activity
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  delete from public.arthur_activity
  where created_at < now() - interval '90 days'
  returning *;
end;
$$;

revoke execute on function public.delete_expired_arthur_activity() from public, anon, authenticated;
grant execute on function public.delete_expired_arthur_activity() to service_role;

select cron.schedule(
  'arthur-activity-retention-sweep',
  '23 4 * * *',
  $cron$select public.delete_expired_arthur_activity();$cron$
);
