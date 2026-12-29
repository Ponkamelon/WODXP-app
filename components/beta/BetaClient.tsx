'use client';

/**
 * WODXP BETA (training, step 1)
 *
 * A plain training app that lives at /beta: all exercises, pick muscle groups (or Mix),
 * log sets, see history. No XP, levels or game. Own colors: pink, yellow, purple.
 * Data: reads the shared `exercises` table + beta_exercise_muscles; writes only to
 * beta_workouts / beta_workout_sets (see db/beta_training.sql).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dumbbell, Library, History as HistoryIcon, Shuffle, X, Plus, Check, Trash2, Search,
  ArrowLeft, RefreshCw, Sparkles, ChevronRight, ChevronDown, User, Utensils, Home,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { EXERCISE_ILLUSTRATION_IMAGES } from '@/lib/exerciseImages';
import { B, SG, MO, EQUIPMENT_COLOR, EQUIPMENT_LABEL, MUSCLES, MUSCLE_LABEL, type BetaEquipment } from './theme';
import type { BetaExercise, BetaSetRecord, BetaWorkout, BetaMeal } from './types';
import { DEFAULT_PREFS, loadPrefs, savePrefs, type BetaPrefs } from './prefs';
import ProgressTab from './ProgressTab';
import ProfileTab from './ProfileTab';
import FoodTab from './FoodTab';
import EnergyCard from './EnergyCard';
import HomeTab from './HomeTab';

// ─── Types ───
export type { BetaExercise, BetaSetRecord, BetaWorkout } from './types';

interface SetRow { reps: string; kg: string; done: boolean }
interface Summary { sets: number; volume: number; seconds: number; exercises: number }

type Tab = 'home' | 'train' | 'library' | 'history' | 'food' | 'profile';
type Screen = 'tab' | 'preview' | 'workout' | 'done';

const EQUIPMENT_ORDER: BetaEquipment[] = ['dumbbell', 'kettlebell', 'bodyweight'];
// The groups used when you pick "Mix" (a balanced strength session).
const MIX_GROUPS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'core', 'glutes', 'quads', 'hamstrings'];

// ─── Helpers ───
function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function isComplex(name: string): boolean {
  return /complex|flow|master|combination|long cycle|\+/i.test(name);
}

function primaryEquipment(ex: BetaExercise, wanted: Set<BetaEquipment>): BetaEquipment {
  const match = EQUIPMENT_ORDER.find((e) => ex.equipment.includes(e) && wanted.has(e));
  return match ?? EQUIPMENT_ORDER.find((e) => ex.equipment.includes(e)) ?? 'bodyweight';
}

function imageFor(ex: BetaExercise): string | null {
  for (const eq of ex.equipment) {
    const src = EXERCISE_ILLUSTRATION_IMAGES[`${ex.name}|${eq}`];
    if (src) return src;
  }
  return null;
}

function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

function matchesEquipment(ex: BetaExercise, equip: Set<BetaEquipment>): boolean {
  return equip.size === 0 || ex.equipment.some((e) => equip.has(e));
}

/** Exercises that train the selected muscles, best matches first (random order within a tier). */
function candidatesFor(all: BetaExercise[], muscles: string[], equip: Set<BetaEquipment>): BetaExercise[] {
  const wantsMobility = muscles.includes('mobility');
  const scored = all
    .filter((ex) => matchesEquipment(ex, equip) && (wantsMobility || !ex.primary.includes('mobility')))
    .map((ex) => {
      let score = 0;
      for (const m of muscles) {
        if (ex.primary.includes(m)) score += 2;
        else if (ex.secondary.includes(m)) score += 1;
      }
      return { ex, tier: score * 2 - (isComplex(ex.name) ? 1 : 0), score };
    })
    .filter((x) => x.score > 0);
  const sorted = shuffle(scored).sort((a, b) => b.tier - a.tier);
  const seen = new Set<string>();
  const out: BetaExercise[] = [];
  for (const { ex } of sorted) {
    if (seen.has(ex.name)) continue; // same movement with another equipment: keep one
    seen.add(ex.name);
    out.push(ex);
  }
  return out;
}

function buildPlan(all: BetaExercise[], muscles: string[], mix: boolean, equip: Set<BetaEquipment>, count: number): BetaExercise[] {
  if (!mix) return candidatesFor(all, muscles, equip).slice(0, count);
  const groups = shuffle(MIX_GROUPS);
  const pools = new Map<string, BetaExercise[]>();
  for (const g of groups) {
    pools.set(g, candidatesFor(all, [g], equip).filter((ex) => ex.primary.includes(g) && !isComplex(ex.name)));
  }
  const plan: BetaExercise[] = [];
  const names = new Set<string>();
  for (let i = 0; i < count * 4 && plan.length < count; i++) {
    const pool = pools.get(groups[i % groups.length]) ?? [];
    const pick = pool.find((ex) => !names.has(ex.name));
    if (pick) { plan.push(pick); names.add(pick.name); }
  }
  return plan;
}

function lastSetsByExercise(workouts: BetaWorkout[]): Map<string, BetaSetRecord[]> {
  const map = new Map<string, BetaSetRecord[]>();
  for (const w of workouts) { // newest first
    const byEx = new Map<string, BetaSetRecord[]>();
    for (const s of w.sets) byEx.set(s.exerciseId, [...(byEx.get(s.exerciseId) ?? []), s]);
    byEx.forEach((sets, id) => {
      if (!map.has(id)) map.set(id, sets.slice().sort((a, b) => a.setNo - b.setNo));
    });
  }
  return map;
}

// ─── Small UI pieces ───
function Chip({ label, active, onClick, color = B.pink }: { label: string; active: boolean; onClick: () => void; color?: string }) {
  return (
    <button
      onClick={onClick}
      className="rounded-full border px-3 py-1.5 text-xs font-semibold"
      style={{
        borderColor: active ? color : B.border,
        backgroundColor: active ? `${color}26` : 'transparent',
        color: active ? color : B.muted,
      }}
    >
      {label}
    </button>
  );
}

function EquipmentDots({ equipment }: { equipment: BetaEquipment[] }) {
  return (
    <span className="flex items-center gap-2">
      {equipment.map((eq) => (
        <span key={eq} className="flex items-center gap-1 text-[11px] font-medium" style={{ color: EQUIPMENT_COLOR[eq] }}>
          <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: EQUIPMENT_COLOR[eq] }} />
          {EQUIPMENT_LABEL[eq]}
        </span>
      ))}
    </span>
  );
}

function MuscleTags({ ex }: { ex: BetaExercise }) {
  const main = ex.primary.slice(0, 3);
  return (
    <span className="flex flex-wrap gap-1">
      {main.map((m) => (
        <span key={m} className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: `${B.purple}30`, color: B.text }}>
          {MUSCLE_LABEL[m] ?? m}
        </span>
      ))}
    </span>
  );
}

function ExerciseImage({ ex, size = 'md' }: { ex: BetaExercise; size?: 'sm' | 'md' }) {
  const src = imageFor(ex);
  const dim = size === 'sm' ? 'h-14 w-14' : 'w-full max-w-xs';
  if (src) {
    return <img src={src} alt={ex.name} className={`${dim} rounded-xl object-cover`} loading="lazy" />;
  }
  return (
    <div className={`${size === 'sm' ? 'h-14 w-14' : 'h-48 w-full max-w-xs'} flex items-center justify-center rounded-xl`} style={{ backgroundColor: B.surface2, color: B.muted }}>
      <Dumbbell size={size === 'sm' ? 20 : 40} />
    </div>
  );
}

function PrimaryButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="w-full rounded-2xl py-4 text-lg font-bold disabled:opacity-40"
      style={{ backgroundImage: `linear-gradient(90deg, ${B.pink}, ${B.purple})`, color: '#fff', ...SG }}
    >
      {children}
    </button>
  );
}

// ─── Main component ───
export default function BetaClient({ userId, userEmail, exercises, initialWorkouts, initialMeals }: { userId: string; userEmail: string; exercises: BetaExercise[]; initialWorkouts: BetaWorkout[]; initialMeals: BetaMeal[] }) {
  const [tab, setTab] = useState<Tab>('home');
  const [historyView, setHistoryView] = useState<'workouts' | 'progress'>('workouts');
  const [progressFocus, setProgressFocus] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>('tab');
  const [workouts, setWorkouts] = useState<BetaWorkout[]>(initialWorkouts);
  const [meals, setMeals] = useState<BetaMeal[]>(initialMeals);

  // Train: selection
  const [muscles, setMuscles] = useState<string[]>([]);
  const [mix, setMix] = useState(false);
  const [equip, setEquip] = useState<Set<BetaEquipment>>(new Set());
  const [count, setCount] = useState(6);
  const [plan, setPlan] = useState<BetaExercise[]>([]);
  const [planNote, setPlanNote] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<BetaPrefs>(DEFAULT_PREFS);

  // Device-only settings (name, default exercise count, default equipment).
  useEffect(() => {
    const p = loadPrefs();
    setPrefs(p);
    setCount(p.count);
    setEquip(new Set(p.equipment));
  }, []);

  const changePrefs = (p: BetaPrefs) => {
    setPrefs(p);
    savePrefs(p);
    setCount(p.count);
    setEquip(new Set(p.equipment));
  };

  // Workout in progress
  const [sets, setSets] = useState<Record<string, SetRow[]>>({});
  const [startedAt, setStartedAt] = useState<number>(0);
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);

  const lastSets = useMemo(() => lastSetsByExercise(workouts), [workouts]);

  useEffect(() => {
    if (screen !== 'workout') return;
    const id = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [screen, startedAt]);

  const toggleMuscle = (id: string) => {
    setMix(false);
    setMuscles((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));
  };
  const toggleEquip = (eq: BetaEquipment) => {
    setEquip((prev) => {
      const next = new Set(prev);
      if (next.has(eq)) next.delete(eq); else next.add(eq);
      return next;
    });
  };

  const generate = () => {
    const built = buildPlan(exercises, muscles, mix, equip, count);
    setPlan(built);
    setPlanNote(built.length === 0
      ? 'No exercises match that combination. Try another muscle group or allow more equipment.'
      : built.length < count ? `Only ${built.length} exercises match this combination.` : null);
    setScreen('preview');
  };

  const swapExercise = (index: number) => {
    const current = plan[index];
    const used = new Set(plan.map((p) => p.name));
    const targetMuscles = mix ? [current.primary.find((m) => MIX_GROUPS.includes(m)) ?? current.primary[0]] : muscles;
    const options = candidatesFor(exercises, targetMuscles, equip).filter((ex) => !used.has(ex.name));
    if (options.length === 0) { setPlanNote('No other exercise to swap in for that one.'); return; }
    const next = options[Math.floor(Math.random() * Math.min(8, options.length))];
    setPlan((prev) => prev.map((p, i) => (i === index ? next : p)));
    setPlanNote(null);
  };

  const startWorkout = () => {
    const initial: Record<string, SetRow[]> = {};
    for (const ex of plan) {
      const last = lastSets.get(ex.id);
      initial[ex.id] = last && last.length > 0
        ? last.slice(0, 6).map((s) => ({ reps: String(s.reps), kg: String(s.weightKg), done: false }))
        : Array.from({ length: ex.defaultSets }, () => ({ reps: String(ex.defaultReps), kg: String(ex.defaultWeightKg), done: false }));
    }
    setSets(initial);
    setStartedAt(Date.now());
    setElapsed(0);
    setSaveError(null);
    setScreen('workout');
  };

  const updateSet = (exId: string, i: number, patch: Partial<SetRow>) => {
    setSets((prev) => ({ ...prev, [exId]: prev[exId].map((row, idx) => (idx === i ? { ...row, ...patch } : row)) }));
  };
  const addSet = (exId: string) => {
    setSets((prev) => {
      const rows = prev[exId];
      const last = rows[rows.length - 1];
      return { ...prev, [exId]: [...rows, { reps: last?.reps ?? '10', kg: last?.kg ?? '0', done: false }] };
    });
  };

  const doneSetCount = Object.values(sets).reduce((n, rows) => n + rows.filter((r) => r.done).length, 0);

  const leaveWorkout = () => {
    if (doneSetCount > 0 && !window.confirm('Leave this workout? Your logged sets will be lost.')) return;
    setScreen('tab');
  };

  const finishWorkout = async () => {
    setSaving(true);
    setSaveError(null);
    const supabase = createClient();
    const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    const records: BetaSetRecord[] = [];
    for (const ex of plan) {
      let n = 0;
      for (const row of sets[ex.id] ?? []) {
        if (!row.done) continue;
        n += 1;
        records.push({
          exerciseId: ex.id, exerciseName: ex.name, setNo: n,
          reps: Math.max(0, Math.min(1000, Math.round(Number(row.reps) || 0))),
          weightKg: Math.max(0, Math.min(1000, Number(row.kg.replace(',', '.')) || 0)),
        });
      }
    }
    const musclesUsed = mix ? ['mix'] : muscles;
    const { data: workout, error: wErr } = await supabase
      .from('beta_workouts')
      .insert({ user_id: userId, started_at: new Date(startedAt).toISOString(), finished_at: new Date().toISOString(), muscles: musclesUsed, duration_seconds: Math.min(seconds, 86400) })
      .select('id, finished_at')
      .single();
    if (wErr || !workout) { setSaving(false); setSaveError('Could not save the workout. Check your connection and try again.'); return; }
    const { error: sErr } = await supabase.from('beta_workout_sets').insert(
      records.map((r) => ({ workout_id: workout.id, user_id: userId, exercise_id: r.exerciseId, exercise_name: r.exerciseName, set_no: r.setNo, reps: r.reps, weight_kg: r.weightKg }))
    );
    if (sErr) {
      await supabase.from('beta_workouts').delete().eq('id', workout.id); // do not leave an empty workout behind
      setSaving(false);
      setSaveError('Could not save the sets. Try again.');
      return;
    }
    setWorkouts((prev) => [{ id: workout.id, finishedAt: workout.finished_at, muscles: musclesUsed, durationSeconds: seconds, sets: records }, ...prev]);
    setSummary({
      sets: records.length,
      volume: Math.round(records.reduce((v, r) => v + r.reps * r.weightKg, 0)),
      seconds,
      exercises: new Set(records.map((r) => r.exerciseId)).size,
    });
    setSaving(false);
    setScreen('done');
  };

  // ─── Screens ───
  const shell = (children: React.ReactNode, withNav: boolean) => (
    <div className="min-h-screen w-full" style={{ backgroundColor: B.bg, color: B.text, fontFamily: "'Inter', sans-serif" }}>
      <div className="mx-auto w-full max-w-md px-4 pb-28 pt-6">{children}</div>
      {withNav && (
        <nav className="fixed inset-x-0 bottom-0 border-t" style={{ borderColor: B.border, backgroundColor: B.surface }}>
          <div className="mx-auto flex max-w-md">
            {([['home', 'Home', Home], ['train', 'Train', Dumbbell], ['library', 'Library', Library], ['history', 'History', HistoryIcon], ['food', 'Food', Utensils], ['profile', 'Profile', User]] as const).map(([id, label, Icon]) => (
              <button key={id} onClick={() => { setProgressFocus(null); setTab(id); }} className="flex flex-1 flex-col items-center gap-1 py-3 text-[11px] font-semibold" style={{ color: tab === id ? B.pink : B.muted }}>
                <Icon size={20} />
                {label}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  );

  const title = (
    <div className="flex items-center gap-3">
      <img src="/beta/icon-192.png" alt="WODXP Beta" width={52} height={52} className="rounded-xl" />
      <h1 className="text-3xl font-bold" style={{ ...SG, backgroundImage: `linear-gradient(90deg, ${B.pink}, ${B.yellow})`, WebkitBackgroundClip: 'text', color: 'transparent' }}>
        WODXP BETA
      </h1>
    </div>
  );

  // Workout
  if (screen === 'workout') {
    return shell(
      <div>
        <div className="mb-4 flex items-center justify-between">
          <button onClick={leaveWorkout} aria-label="Back" style={{ color: B.muted }}><ArrowLeft size={22} /></button>
          <span className="text-lg font-bold" style={{ color: B.yellow, ...MO }}>{formatTime(elapsed)}</span>
          <span className="text-xs" style={{ color: B.muted }}>{doneSetCount} sets done</span>
        </div>
        <div className="flex flex-col gap-4">
          {plan.map((ex) => (
            <div key={ex.id} className="rounded-2xl border p-3" style={{ borderColor: B.border, backgroundColor: B.surface }}>
              <div className="flex items-start gap-3">
                <ExerciseImage ex={ex} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold leading-tight" style={SG}>{ex.name}</p>
                  <div className="mt-1"><MuscleTags ex={ex} /></div>
                  <div className="mt-1"><EquipmentDots equipment={ex.equipment} /></div>
                </div>
              </div>
              {ex.instructions && <p className="mt-2 text-xs leading-relaxed" style={{ color: B.muted }}>{ex.instructions}</p>}
              <div className="mt-3 flex flex-col gap-2">
                {(sets[ex.id] ?? []).map((row, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="w-6 text-center text-xs" style={{ color: B.muted, ...MO }}>{i + 1}</span>
                    <input
                      inputMode="numeric" value={row.reps} aria-label="Reps"
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateSet(ex.id, i, { reps: e.target.value.replace(/[^0-9]/g, '') })}
                      className="w-16 rounded-lg border px-2 py-2 text-center text-sm outline-none"
                      style={{ borderColor: B.border, backgroundColor: B.bg, color: B.text, ...MO }}
                    />
                    <span className="text-xs" style={{ color: B.muted }}>reps</span>
                    <input
                      inputMode="decimal" value={row.kg} aria-label="Weight in kg"
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateSet(ex.id, i, { kg: e.target.value.replace(/[^0-9.,]/g, '') })}
                      className="w-16 rounded-lg border px-2 py-2 text-center text-sm outline-none"
                      style={{ borderColor: B.border, backgroundColor: B.bg, color: B.text, ...MO }}
                    />
                    <span className="text-xs" style={{ color: B.muted }}>kg</span>
                    <button
                      onClick={() => updateSet(ex.id, i, { done: !row.done })}
                      aria-label="Mark set done"
                      className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg border"
                      style={{ borderColor: row.done ? B.yellow : B.border, backgroundColor: row.done ? B.yellow : 'transparent', color: row.done ? '#1A0B2E' : B.muted }}
                    >
                      <Check size={18} />
                    </button>
                  </div>
                ))}
              </div>
              <button onClick={() => addSet(ex.id)} className="mt-3 flex items-center gap-1 text-xs font-semibold" style={{ color: B.pink }}>
                <Plus size={14} /> Add set
              </button>
            </div>
          ))}
        </div>
        {saveError && <p className="mt-4 text-sm" style={{ color: B.pink }}>{saveError}</p>}
        <div className="mt-6">
          <PrimaryButton onClick={finishWorkout} disabled={saving || doneSetCount === 0}>{saving ? 'Saving…' : 'Finish workout'}</PrimaryButton>
          {doneSetCount === 0 && <p className="mt-2 text-center text-xs" style={{ color: B.muted }}>Tick off at least one set to finish.</p>}
        </div>
      </div>,
      false,
    );
  }

  // Done
  if (screen === 'done' && summary) {
    return shell(
      <div className="flex flex-col items-center pt-10 text-center">
        <Sparkles size={48} style={{ color: B.yellow }} />
        <h2 className="mt-4 text-3xl font-bold" style={SG}>Workout done!</h2>
        <div className="mt-6 grid w-full grid-cols-2 gap-3">
          {([['Exercises', String(summary.exercises)], ['Sets', String(summary.sets)], ['Time', formatTime(summary.seconds)], ['Volume', `${summary.volume} kg`]] as const).map(([label, value]) => (
            <div key={label} className="rounded-2xl border p-4" style={{ borderColor: B.border, backgroundColor: B.surface }}>
              <p className="text-xs uppercase tracking-wider" style={{ color: B.muted }}>{label}</p>
              <p className="mt-1 text-2xl font-bold" style={{ color: B.yellow, ...MO }}>{value}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs" style={{ color: B.muted }}>Volume = reps × kg for the sets you ticked off.</p>
        <EnergyCard
          seconds={summary.seconds}
          weightKg={prefs.weightKg}
          todaysMeals={meals.filter((m) => new Date(m.eatenAt).toDateString() === new Date().toDateString())}
          onSetWeight={(kg: number) => changePrefs({ ...prefs, weightKg: kg })}
          onAddMeal={() => { setScreen('tab'); setTab('food'); }}
        />
        <div className="mt-8 w-full">
          <PrimaryButton onClick={() => { setScreen('tab'); setTab('history'); }}>See history</PrimaryButton>
          <button onClick={() => { setScreen('tab'); setTab('train'); }} className="mt-3 w-full py-3 text-sm font-semibold" style={{ color: B.muted }}>Back to Train</button>
        </div>
      </div>,
      false,
    );
  }

  // Preview
  if (screen === 'preview') {
    return shell(
      <div>
        <div className="mb-4 flex items-center justify-between">
          <button onClick={() => setScreen('tab')} aria-label="Back" style={{ color: B.muted }}><ArrowLeft size={22} /></button>
          <h2 className="text-xl font-bold" style={SG}>Your workout</h2>
          <button onClick={generate} aria-label="New workout" className="flex items-center gap-1 text-xs font-semibold" style={{ color: B.pink }}><Shuffle size={16} /> New</button>
        </div>
        <p className="mb-3 text-xs" style={{ color: B.muted }}>
          {mix ? 'Mix of muscle groups' : muscles.map((m) => MUSCLE_LABEL[m] ?? m).join(', ')}
        </p>
        {planNote && <p className="mb-3 text-sm" style={{ color: B.yellow }}>{planNote}</p>}
        <div className="flex flex-col gap-2">
          {plan.map((ex, i) => (
            <div key={ex.id} className="flex items-center gap-3 rounded-2xl border p-3" style={{ borderColor: B.border, backgroundColor: B.surface }}>
              <ExerciseImage ex={ex} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold" style={SG}>{ex.name}</p>
                <div className="mt-1"><MuscleTags ex={ex} /></div>
                <div className="mt-1"><EquipmentDots equipment={ex.equipment} /></div>
              </div>
              <div className="flex shrink-0 flex-col gap-2">
                <button onClick={() => swapExercise(i)} aria-label="Swap exercise" className="rounded-lg border p-1.5" style={{ borderColor: B.border, color: B.pink }}><RefreshCw size={16} /></button>
                <button onClick={() => setPlan((prev) => prev.filter((_, idx) => idx !== i))} aria-label="Remove exercise" className="rounded-lg border p-1.5" style={{ borderColor: B.border, color: B.muted }}><X size={16} /></button>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-6">
          <PrimaryButton onClick={startWorkout} disabled={plan.length === 0}>Start workout</PrimaryButton>
        </div>
      </div>,
      false,
    );
  }

  // Tabs
  if (tab === 'library') {
    return shell(<LibraryTab exercises={exercises} />, true);
  }
  if (tab === 'history') {
    return shell(
      <div>
        <div className="mb-4 flex gap-2">
          <Chip label="Workouts" active={historyView === 'workouts'} onClick={() => setHistoryView('workouts')} />
          <Chip label="Progress" active={historyView === 'progress'} onClick={() => setHistoryView('progress')} />
        </div>
        {historyView === 'progress' ? (
          <ProgressTab workouts={workouts} initialOpenId={progressFocus} />
        ) : (
          <HistoryTab
            workouts={workouts}
            onDelete={async (id: string) => {
              const prev = workouts;
              setWorkouts((w) => w.filter((x) => x.id !== id));
              const { error } = await createClient().from('beta_workouts').delete().eq('id', id).eq('user_id', userId);
              if (error) setWorkouts(prev);
            }}
          />
        )}
      </div>,
      true,
    );
  }
  if (tab === 'home') {
    return shell(
      <HomeTab
        name={prefs.name}
        workouts={workouts}
        onStartTraining={() => setTab('train')}
        onOpenExercise={(id: string) => { setProgressFocus(id); setHistoryView('progress'); setTab('history'); }}
      />,
      true,
    );
  }
  if (tab === 'food') {
    return shell(<FoodTab userId={userId} meals={meals} onMealsChange={setMeals} />, true);
  }
  if (tab === 'profile') {
    return shell(
      <ProfileTab userId={userId} email={userEmail} prefs={prefs} onPrefsChange={changePrefs} workoutCount={workouts.length} onHistoryCleared={() => setWorkouts([])} mealCount={meals.length} onMealsCleared={() => setMeals([])} />,
      true,
    );
  }

  // Train (home)
  return shell(
    <div>
      <div className="mb-6">{title}<p className="mt-1 text-sm" style={{ color: B.muted }}>{prefs.name ? `Hi ${prefs.name}! ` : ''}Pick what you want to train.</p></div>

      <p className="mb-2 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Muscle group</p>
      <div className="flex flex-wrap gap-2">
        <Chip label="Mix" active={mix} color={B.yellow} onClick={() => { setMix(!mix); setMuscles([]); }} />
        {MUSCLES.map((m) => (
          <Chip key={m.id} label={m.label} active={muscles.includes(m.id)} onClick={() => toggleMuscle(m.id)} />
        ))}
      </div>

      <p className="mb-2 mt-6 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Equipment <span className="normal-case">(none selected = all)</span></p>
      <div className="flex flex-wrap gap-2">
        {EQUIPMENT_ORDER.map((eq) => (
          <Chip key={eq} label={EQUIPMENT_LABEL[eq]} active={equip.has(eq)} color={EQUIPMENT_COLOR[eq]} onClick={() => toggleEquip(eq)} />
        ))}
      </div>

      <p className="mb-2 mt-6 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Number of exercises</p>
      <div className="flex gap-2">
        {[4, 6, 8].map((n) => (
          <Chip key={n} label={String(n)} active={count === n} color={B.purple} onClick={() => setCount(n)} />
        ))}
      </div>

      <div className="mt-8">
        <PrimaryButton onClick={generate} disabled={!mix && muscles.length === 0}>Generate workout</PrimaryButton>
        {!mix && muscles.length === 0 && <p className="mt-2 text-center text-xs" style={{ color: B.muted }}>Choose a muscle group or Mix.</p>}
      </div>
    </div>,
    true,
  );
}

// ─── Library ───
function LibraryTab({ exercises }: { exercises: BetaExercise[] }) {
  const [search, setSearch] = useState('');
  const [muscle, setMuscle] = useState<string>('all');
  const [equip, setEquip] = useState<BetaEquipment | 'all'>('all');
  const [limit, setLimit] = useState(60);
  const [open, setOpen] = useState<BetaExercise | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return exercises.filter((ex) =>
      (q === '' || ex.name.toLowerCase().includes(q)) &&
      (muscle === 'all' || ex.primary.includes(muscle) || ex.secondary.includes(muscle)) &&
      (equip === 'all' || ex.equipment.includes(equip)));
  }, [exercises, search, muscle, equip]);

  useEffect(() => { setLimit(60); }, [search, muscle, equip]);

  return (
    <div>
      <h2 className="mb-1 text-2xl font-bold" style={SG}>Exercise library</h2>
      <p className="mb-4 text-xs" style={{ color: B.muted }}>{filtered.length} of {exercises.length} exercises</p>
      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: B.muted }} />
        <input
          value={search} placeholder="Search exercises"
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
          className="w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm outline-none"
          style={{ borderColor: B.border, backgroundColor: B.surface, color: B.text }}
        />
      </div>
      <div className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-2">
        <Chip label="All muscles" active={muscle === 'all'} onClick={() => setMuscle('all')} />
        {MUSCLES.map((m) => <Chip key={m.id} label={m.label} active={muscle === m.id} onClick={() => setMuscle(m.id)} />)}
      </div>
      <div className="mb-4 flex gap-2">
        <Chip label="Any" active={equip === 'all'} color={B.purple} onClick={() => setEquip('all')} />
        {EQUIPMENT_ORDER.map((eq) => <Chip key={eq} label={EQUIPMENT_LABEL[eq]} active={equip === eq} color={EQUIPMENT_COLOR[eq]} onClick={() => setEquip(eq)} />)}
      </div>
      <div className="flex flex-col gap-2">
        {filtered.slice(0, limit).map((ex) => (
          <button key={ex.id} onClick={() => setOpen(ex)} className="flex items-center gap-3 rounded-2xl border p-3 text-left" style={{ borderColor: B.border, backgroundColor: B.surface }}>
            <ExerciseImage ex={ex} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold" style={SG}>{ex.name}</p>
              <div className="mt-1"><MuscleTags ex={ex} /></div>
              <div className="mt-1"><EquipmentDots equipment={ex.equipment} /></div>
            </div>
            <ChevronRight size={18} style={{ color: B.muted }} />
          </button>
        ))}
      </div>
      {filtered.length > limit && (
        <button onClick={() => setLimit(limit + 60)} className="mt-4 w-full rounded-xl border py-3 text-sm font-semibold" style={{ borderColor: B.border, color: B.pink }}>Show more</button>
      )}
      {filtered.length === 0 && <p className="py-8 text-center text-sm" style={{ color: B.muted }}>No exercises match.</p>}

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ backgroundColor: 'rgba(10,3,20,0.8)' }} onClick={() => setOpen(null)}>
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl border p-5" style={{ borderColor: B.border, backgroundColor: B.surface }} onClick={(e: React.MouseEvent) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <h3 className="text-xl font-bold leading-tight" style={SG}>{open.name}</h3>
              <button onClick={() => setOpen(null)} aria-label="Close" style={{ color: B.muted }}><X size={22} /></button>
            </div>
            <div className="flex justify-center"><ExerciseImage ex={open} /></div>
            <div className="mt-3"><EquipmentDots equipment={open.equipment} /></div>
            <p className="mb-1 mt-4 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Main muscles</p>
            <p className="text-sm">{open.primary.map((m) => MUSCLE_LABEL[m] ?? m).join(', ') || '–'}</p>
            {open.secondary.length > 0 && (
              <>
                <p className="mb-1 mt-3 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Also works</p>
                <p className="text-sm">{open.secondary.map((m) => MUSCLE_LABEL[m] ?? m).join(', ')}</p>
              </>
            )}
            {open.instructions && (
              <>
                <p className="mb-1 mt-3 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>How to</p>
                <p className="text-sm leading-relaxed">{open.instructions}</p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── History ───
function HistoryTab({ workouts, onDelete }: { workouts: BetaWorkout[]; onDelete: (id: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const confirmTimer = useRef<number | null>(null);

  useEffect(() => () => { if (confirmTimer.current) window.clearTimeout(confirmTimer.current); }, []);

  return (
    <div>
      <h2 className="mb-4 text-2xl font-bold" style={SG}>History</h2>
      {workouts.length === 0 && <p className="py-8 text-center text-sm" style={{ color: B.muted }}>No workouts yet. Go train!</p>}
      <div className="flex flex-col gap-2">
        {workouts.map((w) => {
          const volume = Math.round(w.sets.reduce((v, s) => v + s.reps * s.weightKg, 0));
          const byExercise = new Map<string, BetaSetRecord[]>();
          for (const s of w.sets) byExercise.set(s.exerciseName, [...(byExercise.get(s.exerciseName) ?? []), s]);
          const isOpen = openId === w.id;
          return (
            <div key={w.id} className="rounded-2xl border" style={{ borderColor: B.border, backgroundColor: B.surface }}>
              <button onClick={() => setOpenId(isOpen ? null : w.id)} className="flex w-full items-center justify-between p-3 text-left">
                <div>
                  <p className="font-bold" style={SG}>{formatDate(w.finishedAt)}</p>
                  <p className="text-xs" style={{ color: B.muted }}>
                    {w.muscles.map((m) => (m === 'mix' ? 'Mix' : MUSCLE_LABEL[m] ?? m)).join(', ') || 'Workout'} · {w.sets.length} sets · {volume} kg · {formatTime(w.durationSeconds)}
                  </p>
                </div>
                <ChevronDown size={18} style={{ color: B.muted, transform: isOpen ? 'rotate(180deg)' : 'none' }} />
              </button>
              {isOpen && (
                <div className="border-t px-3 pb-3 pt-2" style={{ borderColor: B.border }}>
                  {Array.from(byExercise.entries()).map(([name, rows]) => (
                    <div key={name} className="mb-2">
                      <p className="text-sm font-semibold">{name}</p>
                      <p className="text-xs" style={{ color: B.muted, ...MO }}>
                        {rows.slice().sort((a, b) => a.setNo - b.setNo).map((r) => `${r.reps}×${r.weightKg}kg`).join('  ')}
                      </p>
                    </div>
                  ))}
                  <button
                    onClick={() => {
                      if (confirmId === w.id) { onDelete(w.id); setConfirmId(null); return; }
                      setConfirmId(w.id);
                      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
                      confirmTimer.current = window.setTimeout(() => setConfirmId(null), 4000);
                    }}
                    className="mt-1 flex items-center gap-1 text-xs font-semibold"
                    style={{ color: confirmId === w.id ? B.pink : B.muted }}
                  >
                    <Trash2 size={14} /> {confirmId === w.id ? 'Tap again to delete' : 'Delete workout'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
