-- WODXP BETA, STEP 1 (training): tables for the /beta app + muscle groups for every exercise.
-- Separate from the game: nothing here touches XP, levels or the game's own tables.
-- Safe to re-run (the muscle classification is simply recalculated).

-- 1) Muscle groups per exercise. Calculated from the exercise names with simple rules
--    (see the rules list below); primary = the main muscles, secondary = helpers.
create table if not exists public.beta_exercise_muscles (
  exercise_id uuid primary key references public.exercises(id) on delete cascade,
  primary_muscles text[] not null,
  secondary_muscles text[] not null default '{}'
);
alter table public.beta_exercise_muscles enable row level security;
drop policy if exists beta_muscles_read on public.beta_exercise_muscles;
create policy beta_muscles_read on public.beta_exercise_muscles for select to authenticated using (true);
revoke all on public.beta_exercise_muscles from anon, public, authenticated;
grant select on public.beta_exercise_muscles to authenticated;

-- 2) A finished beta workout and its sets. Players only see and change their own rows.
create table if not exists public.beta_workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz not null default now(),
  muscles text[] not null default '{}',
  duration_seconds integer not null default 0 check (duration_seconds between 0 and 86400)
);
create index if not exists beta_workouts_user_idx on public.beta_workouts (user_id, finished_at desc);
alter table public.beta_workouts enable row level security;
drop policy if exists beta_workouts_select_own on public.beta_workouts;
drop policy if exists beta_workouts_insert_own on public.beta_workouts;
drop policy if exists beta_workouts_delete_own on public.beta_workouts;
create policy beta_workouts_select_own on public.beta_workouts for select using (auth.uid() = user_id);
create policy beta_workouts_insert_own on public.beta_workouts for insert with check (auth.uid() = user_id);
create policy beta_workouts_delete_own on public.beta_workouts for delete using (auth.uid() = user_id);
revoke all on public.beta_workouts from anon, public, authenticated;
grant select, insert, delete on public.beta_workouts to authenticated;

create table if not exists public.beta_workout_sets (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.beta_workouts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id),
  exercise_name text not null,
  set_no integer not null check (set_no between 1 and 50),
  reps integer not null check (reps between 0 and 1000),
  weight_kg numeric not null default 0 check (weight_kg between 0 and 1000)
);
create index if not exists beta_workout_sets_workout_idx on public.beta_workout_sets (workout_id);
create index if not exists beta_workout_sets_user_ex_idx on public.beta_workout_sets (user_id, exercise_id);
alter table public.beta_workout_sets enable row level security;
drop policy if exists beta_sets_select_own on public.beta_workout_sets;
drop policy if exists beta_sets_insert_own on public.beta_workout_sets;
drop policy if exists beta_sets_delete_own on public.beta_workout_sets;
create policy beta_sets_select_own on public.beta_workout_sets for select using (auth.uid() = user_id);
create policy beta_sets_insert_own on public.beta_workout_sets for insert with check (
  auth.uid() = user_id
  and exists (select 1 from public.beta_workouts w where w.id = workout_id and w.user_id = auth.uid())
);
create policy beta_sets_delete_own on public.beta_workout_sets for delete using (auth.uid() = user_id);
revoke all on public.beta_workout_sets from anon, public, authenticated;
grant select, insert, delete on public.beta_workout_sets to authenticated;

-- 3) Muscle classification of every normal exercise (seasonal Special exercises are left out).
with rules(muscle, kind, pattern) as (
  values
    ('chest', 'p', '^(?!.*without push-up).*(push-up|floor press|chest|bench press|incline press|incline dumbbell press|incline fly|dive-bomber|hindu|archer|planche|squeeze press)'),
    ('chest', 's', 'pullover|renegade row push-up|man maker|devil press|burpee'),
    ('triceps', 'p', '^(?!.*without push-up).*(triceps|skull crusher|close-grip|diamond push|kickback|squeeze press|push-up|floor press|bench press|chest press|dive-bomber|archer|hindu)'),
    ('triceps', 's', 'push-up|press|jerk|thruster|floor press|bench'),
    ('shoulders', 'p', 'shoulder press|strict press|push press|arnold|(lateral|front|side) raise|pike|handstand|z-press|upright row|reverse fly|rear delt|neutral-grip press|bent press|\yhalo\y|overhead press|seated press|kneeling press|one-arm shoulder|jerk|bottom-up press|half-kneeling press'),
    ('shoulders', 's', 'thruster|snatch|clean|push-up|overhead|windmill|get-up|man maker|devil press|dive-bomber|high pull|\yrow\y'),
    ('back', 'p', '\yrow\y|pull-up|pullover|muscle-up|gorilla|shrug|superman|upright row|face pull|bear crawl (row|drag)|plank (dumbbell |kettlebell )?drag|pull-through|high pull|snatch'),
    ('back', 's', 'deadlift|rdl|romanian|clean|good morning|swing|carry|bird dog|reverse snow'),
    ('biceps', 'p', '^(?!nordic).*curl$|chin-up|^zottman|^hammer'),
    ('biceps', 's', '\yrow\y|pull-up|muscle-up|gorilla|renegade|high pull|clean|snatch'),
    ('core', 'p', 'plank|crunch|sit-up|twist|leg raise|v-up|hollow|dead bug|bird dog|mountain climb|l-sit|side bend|knees-to-elbows|dragon flag|bicycle|toe touch|heel touch|oblique|knee tuck|superman|v-sit|windmill|front hold|bear plank|bottom-up hold'),
    ('core', 's', 'carry|hold|turkish|get-up|renegade|burpee|man maker|devil|overhead|rack'),
    ('glutes', 'p', 'glute|hip thrust|bridge|donkey|fire hydrant|swing|deadlift|rdl|romanian|good morning|sumo|hinge|kickstand|curtsy|step-up|bulgarian|jump squat|broad jump'),
    ('glutes', 's', 'squat|lunge|pistol|cossack|jump|step|clean|snatch'),
    ('quads', 'p', 'squat|lunge|pistol|step-up|bulgarian|wall sit|split squat|shrimp|cossack|box jump|squat jump|wall ball|thruster|curtsy|skater|front-rack|goblet'),
    ('quads', 's', 'jump|swing|clean|snatch|sumo|march|knee drive|high knee'),
    ('hamstrings', 'p', 'deadlift|rdl|romanian|good morning|nordic|hamstring walkout|swing|hinge|kickstand|sumo'),
    ('hamstrings', 's', 'glute bridge|hip thrust|lunge|step-up|bulgarian|clean|snatch|bridge|donkey'),
    ('calves', 'p', 'calf|pogo|double under'),
    ('calves', 's', 'jump|hop|run\y|sprint|skip|fast|high knee|butt kick|step|march|skater|jack'),
    ('forearms', 'p', 'farmer|carry|grip|waiter|suitcase|bottom-up|zottman|^hammer|shrug'),
    ('forearms', 's', 'hold|\yrow\y|swing|snatch|clean|deadlift|pull-up|gorilla'),
    ('full_body', 'p', 'man maker|burpee|turkish|thruster|devil|complex|flow|master|long cycle|get-up|bear crawl|sprawl|inchworm|world.?s greatest|crawl|clean|snatch|jerk'),
    ('cardio', 'p', 'jump|run\y|burpee|climber|high knee|butt kick|jack|shuffle|skater|\yhop|sprint|fast|double under|sprawl|front kick|switch kick|kick and step|side steps|skater steps')
),
cat_defaults(category, p, s) as (
  values
    ('push', '{chest,shoulders,triceps}'::text[], '{}'::text[]),
    ('pull', '{back,biceps}'::text[], '{forearms}'::text[]),
    ('squat', '{quads,glutes}'::text[], '{hamstrings,core}'::text[]),
    ('hinge', '{hamstrings,glutes}'::text[], '{back,core}'::text[]),
    ('carry', '{core,forearms}'::text[], '{shoulders}'::text[]),
    ('core', '{core}'::text[], '{}'::text[]),
    ('conditioning', '{cardio,full_body}'::text[], '{}'::text[])
),
ex as (
  select id, lower(name) as lname, category::text as cat
  from public.exercises
  where unlock_key is null
),
hits as (
  select ex.id, r.muscle, r.kind
  from ex join rules r on ex.lname ~ r.pattern
  where ex.cat <> 'mobility'
),
agg as (
  select ex.id, ex.cat,
    coalesce(array_agg(distinct h.muscle) filter (where h.kind = 'p'), '{}') as p,
    coalesce(array_agg(distinct h.muscle) filter (where h.kind = 's'), '{}') as s
  from ex left join hits h on h.id = ex.id
  group by ex.id, ex.cat
),
classified as (
  select a.id,
    case
      when a.cat = 'mobility' then array['mobility']
      when cardinality(a.p) = 0 then d.p
      else a.p || case when a.cat = 'conditioning' and not ('cardio' = any(a.p)) then array['cardio'] else '{}'::text[] end
    end as primary_muscles,
    case
      when a.cat = 'mobility' then '{}'::text[]
      when cardinality(a.p) = 0 then d.s
      else array(select unnest(a.s) except select unnest(a.p))
    end as secondary_muscles
  from agg a left join cat_defaults d on d.category = a.cat
)
insert into public.beta_exercise_muscles (exercise_id, primary_muscles, secondary_muscles)
select id, primary_muscles, secondary_muscles from classified
on conflict (exercise_id) do update
  set primary_muscles = excluded.primary_muscles, secondary_muscles = excluded.secondary_muscles;
