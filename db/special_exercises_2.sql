-- SPECIAL EXERCISES, STEP 2 of 2: seasonal exercises that a player unlocks by finishing
-- a workout on certain days. First one: Santa Sack Toss (Christmas, 24-26 Dec).
-- Run AFTER special_exercises_1_category.sql. Safe to re-run.

-- 1) Exercises can belong to an unlock group. NULL = a normal exercise (unchanged).
alter table public.exercises add column if not exists unlock_key text;

-- 2) Who has unlocked what. Players can only READ their own rows; rows are written
--    only by claim_christmas_unlock() below (security definer).
create table if not exists public.user_special_unlocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  unlock_key text not null check (char_length(unlock_key) between 1 and 40),
  unlocked_at timestamptz not null default now(),
  primary key (user_id, unlock_key)
);

alter table public.user_special_unlocks enable row level security;

drop policy if exists special_unlocks_select_own on public.user_special_unlocks;
create policy special_unlocks_select_own on public.user_special_unlocks
  for select using (auth.uid() = user_id);

revoke all on public.user_special_unlocks from anon, public, authenticated;
grant select on public.user_special_unlocks to authenticated;

-- 3) Called by the app right after a workout is saved. The player's own local date
--    is passed in (so 24-26 Dec follows their clock), but the server checks that:
--    - the date is 24, 25 or 26 December,
--    - it is within one day of the server's UTC date (covers every time zone),
--    - the player really completed a workout in the last 3 hours.
--    Returns true only when the unlock is NEW (first time), otherwise false.
create or replace function public.claim_christmas_unlock(p_local_date date)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_rows integer;
begin
  if v_uid is null or p_local_date is null then
    return false;
  end if;
  if extract(month from p_local_date) <> 12 or extract(day from p_local_date) not between 24 and 26 then
    return false;
  end if;
  if abs(p_local_date - (now() at time zone 'utc')::date) > 1 then
    return false;
  end if;
  if not exists (
    select 1 from public.workout_sessions
    where user_id = v_uid and status = 'completed' and completed_at > now() - interval '3 hours'
  ) then
    return false;
  end if;

  insert into public.user_special_unlocks (user_id, unlock_key)
  values (v_uid, 'christmas')
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke all on function public.claim_christmas_unlock(date) from public, anon;
grant execute on function public.claim_christmas_unlock(date) to authenticated;

-- 4) The exercises (one per equipment). unlock_level 1 because access is decided by
--    unlock_key, not by level.
insert into public.exercises
  (name, category, difficulty, equipment, focus_area, primary_attribute, unlock_level, xp_value,
   instructions, default_sets, default_reps, default_weight_kg, body_region, unlock_key)
select 'Santa Sack Toss', 'special', 'intermediate', '{kettlebell}', 'Full Body', 'strength', 1, 18,
  'Squat down and grip the kettlebell handle with both hands. Drive up through your legs and hips, keep the kettlebell close to your body and swing it up over one shoulder like a sack of presents. Lower it back to the floor with control and switch shoulder on the next rep.',
  3, 8, 12, 'full', 'christmas'
where not exists (select 1 from public.exercises where name = 'Santa Sack Toss' and equipment = '{kettlebell}');

insert into public.exercises
  (name, category, difficulty, equipment, focus_area, primary_attribute, unlock_level, xp_value,
   instructions, default_sets, default_reps, default_weight_kg, body_region, unlock_key)
select 'Santa Sack Toss', 'special', 'intermediate', '{dumbbell}', 'Full Body', 'strength', 1, 18,
  'Squat down and grip one dumbbell upright with both hands. Drive up through your legs and hips, keep the dumbbell close to your body and swing it up over one shoulder like a sack of presents. Lower it back to the floor with control and switch shoulder on the next rep.',
  3, 8, 12, 'full', 'christmas'
where not exists (select 1 from public.exercises where name = 'Santa Sack Toss' and equipment = '{dumbbell}');
