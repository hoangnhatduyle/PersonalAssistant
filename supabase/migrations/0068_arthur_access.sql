-- What Arthur may read and propose changes to, per area (src/lib/assistant/access.ts).
-- NULL means the user has not chosen: he keeps what he could already do.
-- Existing row-level security on user_preferences covers the new column.
alter table public.user_preferences add column arthur_access jsonb
  constraint user_preferences_arthur_access_is_object check (arthur_access is null or jsonb_typeof(arthur_access) = 'object');
