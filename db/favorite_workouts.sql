-- ============================================================================
-- Favorite workouts: from Quest level 9 a user can save a finished workout as a favorite (at most 5)
-- and start it again later from Generate Workout. A favorite stores a name and which exercises, in order.
-- Weight, reps and sets are NOT stored: a started favorite is pre-filled from the user's history, like any workout.
-- Run once in the Supabase SQL Editor ("Run without RLS"). Safe to re-run.
--
-- Users can only read, add and remove THEIR OWN favorites. Deleting an account removes them.
-- The level 9 limit is checked in the app (the feature is free, so it is not a security matter).
--
-- Follow up (SQL Editor): select count(*) as favorites, count(distinct user_id) as users from public.user_favorite_workouts;
-- ============================================================================

create table if not exists public.user_favorite_workouts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 40),
  exercise_ids uuid[] not null check (cardinality(exercise_ids) between 1 and 12),
  created_at   timestamptz not null default now()
);
create index if not exists user_favorite_workouts_user_idx on public.user_favorite_workouts (user_id, created_at desc);

alter table public.user_favorite_workouts enable row level security;

drop policy if exists favorites_select_own on public.user_favorite_workouts;
drop policy if exists favorites_insert_own on public.user_favorite_workouts;
drop policy if exists favorites_delete_own on public.user_favorite_workouts;
create policy favorites_select_own on public.user_favorite_workouts for select using (auth.uid() = user_id);
create policy favorites_insert_own on public.user_favorite_workouts for insert with check (auth.uid() = user_id);
create policy favorites_delete_own on public.user_favorite_workouts for delete using (auth.uid() = user_id);

revoke all on public.user_favorite_workouts from anon, public, authenticated;
grant select, insert, delete on public.user_favorite_workouts to authenticated;

-- At most 5 favorites per user.
create or replace function public.limit_favorite_workouts()
returns trigger
language plpgsql
as $$
begin
  if (select count(*) from public.user_favorite_workouts where user_id = new.user_id) >= 5 then
    raise exception 'too_many_favorite_workouts';
  end if;
  return new;
end;
$$;
drop trigger if exists limit_favorite_workouts_trg on public.user_favorite_workouts;
create trigger limit_favorite_workouts_trg before insert on public.user_favorite_workouts
  for each row execute function public.limit_favorite_workouts();
