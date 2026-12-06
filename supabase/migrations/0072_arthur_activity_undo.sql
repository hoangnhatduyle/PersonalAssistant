-- A booking Arthur made on the user's yes can be taken back from the Activity
-- tab: the row remembers which study sessions it created, and when it was undone.
alter table public.arthur_activity
  add column undo_appointment_ids uuid[],
  add column undone_at timestamptz;

grant insert (undo_appointment_ids) on public.arthur_activity to authenticated;
-- The one change a user may make to a record: marking it undone.
grant update (undone_at) on public.arthur_activity to authenticated;

create policy arthur_activity_update on public.arthur_activity
  for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
