/**
 * WODXP BETA: rough energy estimate for a workout.
 * Uses MET values for resistance training (about 3 to 5 for light/moderate to vigorous effort):
 * kcal = MET x body weight (kg) x hours. It is shown as a range, never as one exact number.
 */
export interface KcalRange { low: number; high: number }

const MET_LOW = 3.0;
const MET_HIGH = 5.0;

export function validWeight(kg: number): boolean {
  return Number.isFinite(kg) && kg >= 25 && kg <= 250;
}

function roundTo10(n: number): number { return Math.round(n / 10) * 10; }

/** Returns null when the weight is missing or the workout was too short to say anything. */
export function estimateWorkoutKcal(weightKg: number | null, seconds: number): KcalRange | null {
  if (weightKg === null || !validWeight(weightKg)) return null;
  if (!Number.isFinite(seconds) || seconds < 120) return null;
  const hours = Math.min(seconds, 4 * 3600) / 3600; // cap at 4 h so a forgotten timer cannot give silly numbers
  return { low: roundTo10(MET_LOW * weightKg * hours), high: roundTo10(MET_HIGH * weightKg * hours) };
}
