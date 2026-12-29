import type { BetaEquipment } from './theme';

export interface BetaExercise {
  id: string;
  name: string;
  category: string;
  difficulty: string;
  equipment: BetaEquipment[];
  instructions: string | null;
  defaultSets: number;
  defaultReps: number;
  defaultWeightKg: number;
  primary: string[];
  secondary: string[];
}
export interface BetaSetRecord { exerciseId: string; exerciseName: string; setNo: number; reps: number; weightKg: number }
export interface BetaWorkout { id: string; finishedAt: string; muscles: string[]; durationSeconds: number; sets: BetaSetRecord[] }

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export interface BetaMeal { id: string; eatenAt: string; mealType: MealType; summary: string; kcal: number; proteinG: number; carbsG: number; fatG: number }
