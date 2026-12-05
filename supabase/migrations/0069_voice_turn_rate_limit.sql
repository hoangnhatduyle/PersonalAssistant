-- A per-call counter for POST /api/voice (push-to-talk and typed turns), each of
-- which can cost a transcription and several model calls. Same shape as
-- 0011_voice_speak_rate_limit.sql: the limiter writes its own rows.
create table public.voice_turn_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index voice_turn_requests_user_id_created_at_idx
  on public.voice_turn_requests (user_id, created_at);

alter table public.voice_turn_requests enable row level security;

create policy voice_turn_requests_select on public.voice_turn_requests
  for select using (auth.uid() = user_id);
create policy voice_turn_requests_insert on public.voice_turn_requests
  for insert with check (auth.uid() = user_id);
revoke update, delete on public.voice_turn_requests from anon, authenticated;
-- created_at is set by the database, so a caller cannot backdate a row out of the window.
revoke insert on public.voice_turn_requests from anon, authenticated;
grant insert (user_id) on public.voice_turn_requests to authenticated;

create function public.delete_expired_voice_turn_requests()
returns setof public.voice_turn_requests
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  delete from public.voice_turn_requests
  where created_at < now() - interval '1 day'
  returning *;
end;
$$;

revoke execute on function public.delete_expired_voice_turn_requests() from public, anon, authenticated;
grant execute on function public.delete_expired_voice_turn_requests() to service_role;

select cron.schedule(
  'voice-turn-requests-retention-sweep',
  '*/15 * * * *',
  $cron$select public.delete_expired_voice_turn_requests();$cron$
);
