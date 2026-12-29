-- WODXP BETA, step 2: meal photos and saved meals.
-- Run once in the Supabase SQL Editor. Safe to re-run.
--
-- The photo itself is NEVER stored: it is sent to the analysis and thrown away.
-- beta_meal_scans only records that a scan happened (user + time) so the server can
-- limit how many photos one person can analyse per day (cost protection).
-- beta_meals holds the meals the user chooses to save: a short text and four numbers.

create table if not exists public.beta_meal_scans (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists beta_meal_scans_user_idx on public.beta_meal_scans (user_id, created_at desc);

create table if not exists public.beta_meals (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  eaten_at   timestamptz not null default now(),
  meal_type  text not null check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  summary    text not null check (char_length(summary) between 1 and 200),
  kcal       integer not null check (kcal between 0 and 5000),
  protein_g  numeric(6,1) not null check (protein_g between 0 and 500),
  carbs_g    numeric(6,1) not null check (carbs_g between 0 and 800),
  fat_g      numeric(6,1) not null check (fat_g between 0 and 500)
);
create index if not exists beta_meals_user_idx on public.beta_meals (user_id, eaten_at desc);

alter table public.beta_meal_scans enable row level security;
alter table public.beta_meals enable row level security;

drop policy if exists beta_meal_scans_select_own on public.beta_meal_scans;
create policy beta_meal_scans_select_own on public.beta_meal_scans for select using (auth.uid() = user_id);
drop policy if exists beta_meal_scans_insert_own on public.beta_meal_scans;
create policy beta_meal_scans_insert_own on public.beta_meal_scans for insert with check (auth.uid() = user_id);

drop policy if exists beta_meals_select_own on public.beta_meals;
create policy beta_meals_select_own on public.beta_meals for select using (auth.uid() = user_id);
drop policy if exists beta_meals_insert_own on public.beta_meals;
create policy beta_meals_insert_own on public.beta_meals for insert with check (auth.uid() = user_id);
drop policy if exists beta_meals_delete_own on public.beta_meals;
create policy beta_meals_delete_own on public.beta_meals for delete using (auth.uid() = user_id);

-- Only the grants the app needs (no update, no truncate, nothing for anon).
revoke all on public.beta_meal_scans from anon, authenticated, public;
revoke all on public.beta_meals from anon, authenticated, public;
grant select, insert on public.beta_meal_scans to authenticated;
grant select, insert, delete on public.beta_meals to authenticated;
