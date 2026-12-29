-- SPECIAL EXERCISES, STEP 3: New Year's exercises.
-- Unlocked by finishing a workout on 31 Dec or 1 Jan (player's own date).
-- Needs special_exercises_1_category.sql and special_exercises_2.sql to have been run already.
-- Safe to re-run.

-- Same rules as claim_christmas_unlock(): the server checks the date (31 Dec / 1 Jan,
-- within one day of the server's UTC date so every time zone works) and that the player
-- really completed a workout in the last 3 hours. Returns true only for a NEW unlock.
create or replace function public.claim_newyear_unlock(p_local_date date)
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
  if not (
    (extract(month from p_local_date) = 12 and extract(day from p_local_date) = 31)
    or (extract(month from p_local_date) = 1 and extract(day from p_local_date) = 1)
  ) then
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
  values (v_uid, 'newyear')
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke all on function public.claim_newyear_unlock(date) from public, anon;
grant execute on function public.claim_newyear_unlock(date) to authenticated;

insert into public.exercises
  (name, category, difficulty, equipment, focus_area, primary_attribute, unlock_level, xp_value,
   instructions, default_sets, default_reps, default_weight_kg, body_region, unlock_key)
select 'Midnight Press', 'special', 'beginner', '{dumbbell}', 'Shoulders, Arms', 'strength', 1, 18,
  'Hold a dumbbell in each hand at shoulder height. Brace your core and press both dumbbells straight overhead until your arms are fully locked out. Lower them back to your shoulders with control.',
  3, 8, 16, 'upper', 'newyear'
where not exists (select 1 from public.exercises where name = 'Midnight Press' and equipment = '{dumbbell}');

insert into public.exercises
  (name, category, difficulty, equipment, focus_area, primary_attribute, unlock_level, xp_value,
   instructions, default_sets, default_reps, default_weight_kg, body_region, unlock_key)
select 'Midnight Squat', 'special', 'beginner', '{bodyweight}', 'Legs/Glutes', 'strength', 1, 18,
  'Stand with your feet shoulder-width apart and your hands together in front of your chest. Sit down into a deep squat, then drive through your feet to stand tall and reach both arms up high, like cheering in the new year.',
  3, 15, 0, 'lower', 'newyear'
where not exists (select 1 from public.exercises where name = 'Midnight Squat' and equipment = '{bodyweight}');
