-- "About me": facts the user writes about their own life (study, work, plans,
-- personal notes, how they like to be spoken to), kept for the assistant to
-- know. Named `about_*` and kept apart from `library_*` on purpose: the rest of
-- the Library stays invisible to the assistant.
--
-- Plus a letter grade and a short reflection on each course.
--
-- Additive: new tables + two course columns + a view refresh.

create table public.about_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('education', 'work', 'plan', 'personal', 'preference')),
  title text not null check (char_length(title) between 1 and 200),
  details text not null default '' check (char_length(details) <= 2000),
  status text not null default 'current' check (status in ('current', 'planned', 'past')),
  start_date date,
  -- The target date of a plan, or when something ended.
  end_date date,
  -- Typed by the user; the app never calculates it.
  gpa numeric(3, 2) check (gpa between 0 and 4),
  -- Off = the assistant is never given this entry.
  use_in_assistant boolean not null default true,
  source text not null default 'manual' check (source in ('manual', 'assistant')),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint about_entries_date_order_chk check (start_date is null or end_date is null or start_date <= end_date),
  constraint about_entries_gpa_education_chk check (gpa is null or category = 'education')
);

create index about_entries_user_status_idx on public.about_entries (user_id, status) where deleted_at is null;
create index about_entries_user_id_idx on public.about_entries (user_id);

alter table public.about_entries enable row level security;

-- Soft-delete-only (NC-DATA-005): no DELETE policy.
create policy about_entries_select on public.about_entries
  for select using ((select auth.uid()) = user_id);
create policy about_entries_insert on public.about_entries
  for insert with check ((select auth.uid()) = user_id);
create policy about_entries_update on public.about_entries
  for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create trigger trg_about_entries_set_updated_at
before update on public.about_entries
for each row execute function public.set_updated_at();

create view public.active_about_entries with (security_invoker = on) as
  select * from public.about_entries where deleted_at is null;

revoke insert, update, delete on public.active_about_entries from anon, authenticated;

-- Tasks a plan is being worked through. A link is not content, so it can be removed outright.
create table public.about_entry_tasks (
  entry_id uuid not null references public.about_entries(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (entry_id, task_id)
);

create index about_entry_tasks_user_id_idx on public.about_entry_tasks (user_id);
create index about_entry_tasks_task_idx on public.about_entry_tasks (task_id);

alter table public.about_entry_tasks enable row level security;

create policy about_entry_tasks_select on public.about_entry_tasks
  for select using ((select auth.uid()) = user_id);
create policy about_entry_tasks_insert on public.about_entry_tasks
  for insert with check ((select auth.uid()) = user_id);
create policy about_entry_tasks_delete on public.about_entry_tasks
  for delete using ((select auth.uid()) = user_id);

-- Both ends of a link must be live and owned by the link's user; only the user's own tasks, never a tracked Person's.
create function public.guard_about_entry_task_ownership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.about_entries where id = NEW.entry_id and user_id = NEW.user_id and deleted_at is null
  ) then
    raise exception 'about_entry_tasks.entry_id must reference an about_entries row owned by about_entry_tasks.user_id';
  end if;
  if not exists (
    select 1 from public.tasks where id = NEW.task_id and user_id = NEW.user_id and person_id is null and deleted_at is null
  ) then
    raise exception 'about_entry_tasks.task_id must reference a task owned by about_entry_tasks.user_id';
  end if;
  return NEW;
end;
$$;

create trigger trg_guard_about_entry_task_ownership
before insert or update on public.about_entry_tasks
for each row execute function public.guard_about_entry_task_ownership();

alter table public.courses
  add column grade text check (grade in ('A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F')),
  add column reflection text check (char_length(reflection) <= 2000);

-- active_courses is a `select *` view whose column list is frozen at CREATE VIEW time (see 0014).
drop view public.active_courses;
create view public.active_courses with (security_invoker = on) as
  select * from public.courses where deleted_at is null;
revoke insert, update, delete on public.active_courses from anon, authenticated;
