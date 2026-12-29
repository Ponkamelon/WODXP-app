/**
 * WODXP BETA: statistics computed from the user's own logged workouts.
 * Pure functions (no network), shared by the Home tab and the Progress view.
 */
import type { BetaWorkout } from '@/components/beta/types';

export type Metric = 'weight' | 'volume' | 'reps';

export interface Session { date: string; topWeight: number; topWeightReps: number; volume: number; bestReps: number; sets: Array<{ reps: number; weightKg: number }> }
export interface ExerciseHistory { id: string; name: string; sessions: Session[] } // sessions oldest first

/** One history per exercise, sorted so the most recently trained comes first. */
export function buildHistories(workouts: BetaWorkout[]): ExerciseHistory[] {
  const map = new Map<string, ExerciseHistory>();
  const oldestFirst = workouts.slice().sort((a, b) => a.finishedAt.localeCompare(b.finishedAt));
  for (const w of oldestFirst) {
    const byEx = new Map<string, BetaWorkout['sets']>();
    for (const s of w.sets) byEx.set(s.exerciseId, [...(byEx.get(s.exerciseId) ?? []), s]);
    byEx.forEach((sets, exId) => {
      let top = sets[0];
      for (const s of sets) if (s.weightKg > top.weightKg || (s.weightKg === top.weightKg && s.reps > top.reps)) top = s;
      const session: Session = {
        date: w.finishedAt,
        topWeight: top.weightKg,
        topWeightReps: top.reps,
        volume: Math.round(sets.reduce((v, s) => v + s.reps * s.weightKg, 0)),
        bestReps: Math.max(...sets.map((s) => s.reps)),
        sets: sets.slice().sort((a, b) => a.setNo - b.setNo).map((s) => ({ reps: s.reps, weightKg: s.weightKg })),
      };
      const existing = map.get(exId);
      if (existing) existing.sessions.push(session);
      else map.set(exId, { id: exId, name: sets[0].exerciseName, sessions: [session] });
    });
  }
  return Array.from(map.values()).sort((a, b) => b.sessions[b.sessions.length - 1].date.localeCompare(a.sessions[a.sessions.length - 1].date));
}

export function valueOf(s: Session, m: Metric): number {
  return m === 'weight' ? s.topWeight : m === 'volume' ? s.volume : s.bestReps;
}

/** Monday 00:00 (local time) of the week that contains d. */
export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - dow);
  return x;
}

export interface WeekStat { start: Date; workouts: number; sets: number; volume: number; seconds: number }

/** The last `weeks` weeks, oldest first; the last entry is the current (partial) week. */
export function weeklyStats(workouts: BetaWorkout[], now: Date, weeks: number): WeekStat[] {
  const current = weekStart(now);
  const out: WeekStat[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = new Date(current);
    start.setDate(start.getDate() - i * 7);
    out.push({ start, workouts: 0, sets: 0, volume: 0, seconds: 0 });
  }
  for (const w of workouts) {
    const ws = weekStart(new Date(w.finishedAt)).getTime();
    const bucket = out.find((b) => b.start.getTime() === ws);
    if (!bucket) continue;
    bucket.workouts += 1;
    bucket.sets += w.sets.length;
    bucket.volume += Math.round(w.sets.reduce((v, s) => v + s.reps * s.weightKg, 0));
    bucket.seconds += w.durationSeconds;
  }
  return out;
}

export interface TopExercise {
  id: string;
  name: string;
  sessions: number;
  metric: 'weight' | 'reps';
  first: number;
  latest: number;
  values: number[]; // oldest first, for a small sparkline
}

/** The `n` most trained exercises, with how the main number has changed since the first session. */
export function topExercises(histories: ExerciseHistory[], n: number): TopExercise[] {
  return histories
    .slice()
    .sort((a, b) => b.sessions.length - a.sessions.length || b.sessions[b.sessions.length - 1].date.localeCompare(a.sessions[a.sessions.length - 1].date))
    .slice(0, n)
    .map((h) => {
      const metric: 'weight' | 'reps' = h.sessions.some((s) => s.topWeight > 0) ? 'weight' : 'reps';
      const values = h.sessions.map((s) => valueOf(s, metric));
      return { id: h.id, name: h.name, sessions: h.sessions.length, metric, first: values[0], latest: values[values.length - 1], values };
    });
}

export interface RecentBest { id: string; name: string; date: string; metric: 'weight' | 'reps'; value: number; previous: number }

/** Sessions in the last `days` days that beat everything before them (heaviest weight, or most reps for bodyweight work). */
export function recentBests(histories: ExerciseHistory[], now: Date, days: number): RecentBest[] {
  const since = now.getTime() - days * 24 * 3600 * 1000;
  const out: RecentBest[] = [];
  for (const h of histories) {
    if (h.sessions.length < 2) continue;
    const metric: 'weight' | 'reps' = h.sessions.some((s) => s.topWeight > 0) ? 'weight' : 'reps';
    let best = valueOf(h.sessions[0], metric);
    for (let i = 1; i < h.sessions.length; i++) {
      const v = valueOf(h.sessions[i], metric);
      if (v > best) {
        if (new Date(h.sessions[i].date).getTime() >= since) out.push({ id: h.id, name: h.name, date: h.sessions[i].date, metric, value: v, previous: best });
        best = v;
      }
    }
  }
  // newest first, and only the latest best per exercise
  out.sort((a, b) => b.date.localeCompare(a.date));
  const seen = new Set<string>();
  return out.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}
