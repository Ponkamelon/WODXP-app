-- Tighten privileges: Supabase default privileges gave authenticated extra rights (update, truncate, references, trigger).
revoke all on public.user_favorite_workouts from anon, public, authenticated;
grant select, insert, delete on public.user_favorite_workouts to authenticated;
