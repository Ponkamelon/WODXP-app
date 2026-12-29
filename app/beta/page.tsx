import { createClient } from '@/lib/supabase/server';
import BetaClient from '@/components/beta/BetaClient';
import type { BetaExercise, BetaWorkout, BetaMeal, MealType } from '@/components/beta/types';
import BetaLogin from '@/components/beta/BetaLogin';

// Always fresh: depends on who is logged in.
export const dynamic = 'force-dynamic';

interface ExerciseRow {
  id: string;
  name: string;
  category: string;
  difficulty: string;
  equipment: string[];
  instructions: string | null;
  default_sets: number | null;
  default_reps: number | null;
  default_weight_kg: number | null;
}
interface MuscleRow { exercise_id: string; primary_muscles: string[]; secondary_muscles: string[] }

export default async function BetaPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // The beta has its own login screen so the son never lands in the game.
  if (!user) return <BetaLogin />;

  const mealsSince = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  const [{ data: exerciseRows }, { data: muscleRows }, { data: workoutRows }, { data: mealRows }] = await Promise.all([
    supabase
      .from('exercises')
      .select('id, name, category, difficulty, equipment, instructions, default_sets, default_reps, default_weight_kg')
      .is('unlock_key', null)
      .order('name', { ascending: true }),
    supabase.from('beta_exercise_muscles').select('exercise_id, primary_muscles, secondary_muscles'),
    supabase
      .from('beta_workouts')
      .select('id, finished_at, muscles, duration_seconds, beta_workout_sets(exercise_id, exercise_name, set_no, reps, weight_kg)')
      .order('finished_at', { ascending: false })
      .limit(300),
    supabase
      .from('beta_meals')
      .select('id, eaten_at, meal_type, summary, kcal, protein_g, carbs_g, fat_g')
      .gte('eaten_at', mealsSince)
      .order('eaten_at', { ascending: false }),
  ]);

  const muscles = new Map<string, MuscleRow>(((muscleRows ?? []) as MuscleRow[]).map((m) => [m.exercise_id, m]));
  const exercises: BetaExercise[] = ((exerciseRows ?? []) as ExerciseRow[]).map((e) => ({
    id: e.id,
    name: e.name,
    category: e.category,
    difficulty: e.difficulty,
    equipment: (e.equipment ?? []) as BetaExercise['equipment'],
    instructions: e.instructions,
    defaultSets: e.default_sets ?? 3,
    defaultReps: e.default_reps ?? 10,
    defaultWeightKg: Number(e.default_weight_kg ?? 0),
    primary: muscles.get(e.id)?.primary_muscles ?? [],
    secondary: muscles.get(e.id)?.secondary_muscles ?? [],
  }));

  const workouts: BetaWorkout[] = ((workoutRows ?? []) as unknown as Array<{
    id: string; finished_at: string; muscles: string[]; duration_seconds: number;
    beta_workout_sets: Array<{ exercise_id: string; exercise_name: string; set_no: number; reps: number; weight_kg: number }>;
  }>).map((w) => ({
    id: w.id,
    finishedAt: w.finished_at,
    muscles: w.muscles,
    durationSeconds: w.duration_seconds,
    sets: (w.beta_workout_sets ?? []).map((s) => ({
      exerciseId: s.exercise_id, exerciseName: s.exercise_name, setNo: s.set_no, reps: s.reps, weightKg: Number(s.weight_kg),
    })),
  }));

  const meals: BetaMeal[] = ((mealRows ?? []) as Array<{ id: string; eaten_at: string; meal_type: string; summary: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number }>).map((m) => ({
    id: m.id, eatenAt: m.eaten_at, mealType: m.meal_type as MealType, summary: m.summary,
    kcal: m.kcal, proteinG: Number(m.protein_g), carbsG: Number(m.carbs_g), fatG: Number(m.fat_g),
  }));

  return <BetaClient userId={user.id} userEmail={user.email ?? ''} exercises={exercises} initialWorkouts={workouts} initialMeals={meals} />;
}
