-- Questions Arthur agreed to ask later ("Shall I ask you how it goes, sir?"),
-- saved only after the user's yes and raised on a call (src/lib/about/followups.ts).
-- Dismissed rather than deleted.
create table public.about_followups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  entry_id uuid references public.about_entries(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 300),
  ask_after date not null,
  status text not null default 'waiting' check (status in ('waiting', 'asked', 'dismissed')),
  asked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint about_followups_asked_chk check (status <> 'asked' or asked_at is not null)
);

create index about_followups_user_status_idx on public.about_followups (user_id, status, ask_after);
create index about_followups_entry_idx on public.about_followups (entry_id);

alter table public.about_followups enable row level security;

create policy about_followups_select on public.about_followups
  for select using ((select auth.uid()) = user_id);
create policy about_followups_insert on public.about_followups
  for insert with check ((select auth.uid()) = user_id);
create policy about_followups_update on public.about_followups
  for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create trigger trg_about_followups_set_updated_at
before update on public.about_followups
for each row execute function public.set_updated_at();

-- A follow-up may only hang off a live entry of its own user. Checked when the
-- link is made, so one whose entry was later removed can still be dismissed.
create function public.guard_about_followup_ownership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.entry_id is not null and not exists (
    select 1 from public.about_entries where id = NEW.entry_id and user_id = NEW.user_id and deleted_at is null
  ) then
    raise exception 'about_followups.entry_id must reference an about_entries row owned by about_followups.user_id';
  end if;
  return NEW;
end;
$$;

create trigger trg_guard_about_followup_ownership
before insert or update of entry_id, user_id on public.about_followups
for each row execute function public.guard_about_followup_ownership();
