'use client';

import React, { useMemo, useState } from 'react';
import { ArrowLeft, Search, ChevronRight } from 'lucide-react';
import { B, SG, MO } from './theme';
import type { BetaWorkout } from './types';

interface Session { date: string; topWeight: number; topWeightReps: number; volume: number; bestReps: number; sets: Array<{ reps: number; weightKg: number }> }
interface ExerciseHistory { id: string; name: string; sessions: Session[] } // sessions oldest first

type Metric = 'weight' | 'volume' | 'reps';
const METRIC_LABEL: Record<Metric, string> = { weight: 'Top weight', volume: 'Volume', reps: 'Best reps' };
const METRIC_UNIT: Record<Metric, string> = { weight: 'kg', volume: 'kg', reps: 'reps' };

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function num(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function buildHistories(workouts: BetaWorkout[]): ExerciseHistory[] {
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

function valueOf(s: Session, m: Metric): number {
  return m === 'weight' ? s.topWeight : m === 'volume' ? s.volume : s.bestReps;
}

function LineChart({ values, labels, unit }: { values: number[]; labels: string[]; unit: string }) {
  const W = 320, H = 150, PL = 34, PR = 12, PT = 12, PB = 24;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min === 0 ? Math.max(1, Math.abs(max) * 0.2) : max - min;
  const lo = max - min === 0 ? min - span : min - span * 0.1;
  const hi = max + span * 0.1;
  const x = (i: number): number => (values.length === 1 ? (PL + W - PR) / 2 : PL + (i * (W - PL - PR)) / (values.length - 1));
  const y = (v: number): number => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Progress chart">
      <line x1={PL} y1={y(max)} x2={W - PR} y2={y(max)} stroke={B.border} strokeDasharray="3 4" />
      <line x1={PL} y1={y(min)} x2={W - PR} y2={y(min)} stroke={B.border} strokeDasharray="3 4" />
      <text x={PL - 6} y={y(max) + 4} textAnchor="end" fontSize="10" fill={B.muted}>{num(max)}</text>
      {max !== min && <text x={PL - 6} y={y(min) + 4} textAnchor="end" fontSize="10" fill={B.muted}>{num(min)}</text>}
      {values.length > 1 && <polyline points={points} fill="none" stroke={B.pink} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
      {values.map((v, i) => (
        <circle key={i} cx={x(i)} cy={y(v)} r={i === values.length - 1 ? 5 : 3.5} fill={i === values.length - 1 ? B.yellow : B.pink} />
      ))}
      <text x={x(0)} y={H - 6} textAnchor={values.length === 1 ? 'middle' : 'start'} fontSize="10" fill={B.muted}>{labels[0]}</text>
      {values.length > 1 && <text x={x(values.length - 1)} y={H - 6} textAnchor="end" fontSize="10" fill={B.muted}>{labels[labels.length - 1]}</text>}
      <text x={W - PR} y={10} textAnchor="end" fontSize="10" fill={B.muted}>{unit}</text>
    </svg>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border p-3" style={{ borderColor: B.border, backgroundColor: B.surface }}>
      <p className="text-[11px] uppercase tracking-wider" style={{ color: B.muted }}>{label}</p>
      <p className="mt-1 text-xl font-bold" style={{ color: B.yellow, ...MO }}>{value}</p>
      {sub && <p className="text-[11px]" style={{ color: B.muted }}>{sub}</p>}
    </div>
  );
}

export default function ProgressTab({ workouts }: { workouts: BetaWorkout[] }) {
  const histories = useMemo(() => buildHistories(workouts), [workouts]);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [metricChoice, setMetricChoice] = useState<Metric | null>(null);

  const open = histories.find((h) => h.id === openId) ?? null;

  if (open) {
    const hasWeight = open.sessions.some((s) => s.topWeight > 0);
    const metric: Metric = metricChoice ?? (hasWeight ? 'weight' : 'reps');
    const values = open.sessions.map((s) => valueOf(s, metric));
    const first = values[0], last = values[values.length - 1];
    const heaviest = open.sessions.reduce((best, s) => (s.topWeight > best.topWeight || (s.topWeight === best.topWeight && s.topWeightReps > best.topWeightReps) ? s : best), open.sessions[0]);
    const bestVolume = Math.max(...open.sessions.map((s) => s.volume));
    const bestReps = Math.max(...open.sessions.map((s) => s.bestReps));
    const diff = last - first;
    return (
      <div>
        <button onClick={() => { setOpenId(null); setMetricChoice(null); }} className="mb-3 flex items-center gap-1 text-sm" style={{ color: B.muted }}><ArrowLeft size={18} /> All exercises</button>
        <h3 className="text-2xl font-bold leading-tight" style={SG}>{open.name}</h3>
        <p className="mb-4 text-xs" style={{ color: B.muted }}>{open.sessions.length} {open.sessions.length === 1 ? 'session' : 'sessions'}, last on {shortDate(open.sessions[open.sessions.length - 1].date)}</p>

        <div className="mb-3 flex gap-2">
          {(['weight', 'volume', 'reps'] as const).filter((m) => m !== 'weight' || hasWeight).map((m) => (
            <button key={m} onClick={() => setMetricChoice(m)} className="rounded-full border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: metric === m ? B.pink : B.border, backgroundColor: metric === m ? `${B.pink}26` : 'transparent', color: metric === m ? B.pink : B.muted }}>
              {METRIC_LABEL[m]}
            </button>
          ))}
        </div>
        <div className="rounded-2xl border p-3" style={{ borderColor: B.border, backgroundColor: B.surface }}>
          <LineChart values={values} labels={open.sessions.map((s) => shortDate(s.date))} unit={METRIC_UNIT[metric]} />
          {values.length === 1 && <p className="mt-1 text-center text-xs" style={{ color: B.muted }}>Do this exercise again to see a trend.</p>}
        </div>
        {values.length > 1 && (
          <p className="mt-2 text-sm" style={{ color: B.muted }}>
            {METRIC_LABEL[metric]}: {num(first)} → {num(last)} {METRIC_UNIT[metric]} ({diff > 0 ? '+' : ''}{num(diff)} since your first session)
          </p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3">
          {hasWeight && <Stat label="Heaviest" value={`${num(heaviest.topWeight)} kg`} sub={`for ${heaviest.topWeightReps} reps, ${shortDate(heaviest.date)}`} />}
          <Stat label="Most reps in a set" value={String(bestReps)} />
          {bestVolume > 0 && <Stat label="Best volume" value={`${bestVolume} kg`} sub="reps × kg in one session" />}
          <Stat label="Sessions" value={String(open.sessions.length)} />
        </div>

        <p className="mb-2 mt-5 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Recent sessions</p>
        <div className="flex flex-col gap-2">
          {open.sessions.slice().reverse().slice(0, 10).map((s, i) => (
            <div key={i} className="rounded-xl border px-3 py-2" style={{ borderColor: B.border, backgroundColor: B.surface }}>
              <p className="text-sm font-semibold">{shortDate(s.date)}</p>
              <p className="text-xs" style={{ color: B.muted, ...MO }}>{s.sets.map((x) => `${x.reps}×${num(x.weightKg)}kg`).join('  ')}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const shown = histories.filter((h) => q === '' || h.name.toLowerCase().includes(q));
  return (
    <div>
      <p className="mb-3 text-xs" style={{ color: B.muted }}>Pick an exercise to see how it is going.</p>
      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: B.muted }} />
        <input value={search} placeholder="Search your exercises"
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
          className="w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm outline-none"
          style={{ borderColor: B.border, backgroundColor: B.surface, color: B.text }} />
      </div>
      {histories.length === 0 && <p className="py-8 text-center text-sm" style={{ color: B.muted }}>Finish a workout to start tracking progress.</p>}
      <div className="flex flex-col gap-2">
        {shown.map((h) => {
          const last = h.sessions[h.sessions.length - 1];
          return (
            <button key={h.id} onClick={() => setOpenId(h.id)} className="flex items-center gap-3 rounded-2xl border p-3 text-left" style={{ borderColor: B.border, backgroundColor: B.surface }}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold" style={SG}>{h.name}</p>
                <p className="text-xs" style={{ color: B.muted }}>
                  {h.sessions.length} {h.sessions.length === 1 ? 'session' : 'sessions'} · last {shortDate(last.date)} · {last.topWeight > 0 ? `${num(last.topWeight)} kg × ${last.topWeightReps}` : `${last.bestReps} reps`}
                </p>
              </div>
              <ChevronRight size={18} style={{ color: B.muted }} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
