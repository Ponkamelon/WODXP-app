'use client';

import React, { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { B, SG, MO } from './theme';
import type { BetaWorkout } from './types';
import { buildHistories, recentBests, topExercises, weeklyStats, type TopExercise } from '@/lib/betaStats';

type WeekMetric = 'workouts' | 'sets' | 'volume';
const WEEK_METRIC_LABEL: Record<WeekMetric, string> = { workouts: 'Workouts', sets: 'Sets', volume: 'Volume (kg)' };

function num(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function mins(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

function Delta({ now, before }: { now: number; before: number }) {
  const d = now - before;
  if (d === 0) return <span className="text-[11px]" style={{ color: B.muted }}>same as last week</span>;
  return <span className="text-[11px]" style={{ color: d > 0 ? B.yellow : B.muted }}>{d > 0 ? '+' : ''}{num(d)} vs last week</span>;
}

function Tile({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border p-3" style={{ borderColor: B.border, backgroundColor: B.surface }}>
      <p className="text-[11px] uppercase tracking-wider" style={{ color: B.muted }}>{label}</p>
      <p className="mt-1 text-2xl font-bold" style={{ color: B.yellow, ...MO }}>{value}</p>
      {children}
    </div>
  );
}

function BarChart({ values, labels, highlightLast }: { values: number[]; labels: string[]; highlightLast: boolean }) {
  const W = 320, H = 140, PT = 16, PB = 22, gap = 8;
  const max = Math.max(1, ...values);
  const bw = (W - gap * (values.length + 1)) / values.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Weekly trend">
      {values.map((v, i) => {
        const h = Math.max(v > 0 ? 3 : 0, (v / max) * (H - PT - PB));
        const x = gap + i * (bw + gap);
        const isLast = i === values.length - 1;
        return (
          <g key={i}>
            <rect x={x} y={H - PB - h} width={bw} height={h} rx={4} fill={isLast && highlightLast ? B.yellow : B.pink} opacity={isLast && highlightLast ? 1 : 0.75} />
            {v > 0 && <text x={x + bw / 2} y={H - PB - h - 4} textAnchor="middle" fontSize="9" fill={B.muted}>{num(v)}</text>}
            <text x={x + bw / 2} y={H - 6} textAnchor="middle" fontSize="9" fill={B.muted}>{labels[i]}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Spark({ values }: { values: number[] }) {
  const W = 64, H = 26;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${values.length === 1 ? W / 2 : (i * (W - 4)) / (values.length - 1) + 2},${H - 3 - ((v - min) / span) * (H - 6)}`);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      {values.length > 1 && <polyline points={pts.join(' ')} fill="none" stroke={B.pink} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
      <circle cx={pts[pts.length - 1].split(',')[0]} cy={pts[pts.length - 1].split(',')[1]} r="3" fill={B.yellow} />
    </svg>
  );
}

function ChangeText({ t }: { t: TopExercise }) {
  const unit = t.metric === 'weight' ? 'kg' : 'reps';
  if (t.sessions < 2) return <span style={{ color: B.muted }}>1 session so far: {num(t.latest)} {unit}</span>;
  const d = t.latest - t.first;
  return (
    <span style={{ color: B.muted }}>
      {num(t.first)} → <span style={{ color: B.yellow }}>{num(t.latest)} {unit}</span> {d !== 0 && <span style={{ color: d > 0 ? B.yellow : B.muted }}>({d > 0 ? '+' : ''}{num(d)})</span>}
    </span>
  );
}

export default function HomeTab({ name, workouts, onStartTraining, onOpenExercise }: {
  name: string;
  workouts: BetaWorkout[];
  onStartTraining: () => void;
  onOpenExercise: (exerciseId: string) => void;
}) {
  const [metric, setMetric] = useState<WeekMetric>('workouts');
  const now = useMemo(() => new Date(), []);
  const weeks = useMemo(() => weeklyStats(workouts, now, 8), [workouts, now]);
  const histories = useMemo(() => buildHistories(workouts), [workouts]);
  const top = useMemo(() => topExercises(histories, 5), [histories]);
  const bests = useMemo(() => recentBests(histories, now, 14).slice(0, 3), [histories, now]);

  const thisWeek = weeks[weeks.length - 1];
  const lastWeek = weeks[weeks.length - 2];
  const values = weeks.map((w) => w[metric]);
  const labels = weeks.map((w, i) => (i === weeks.length - 1 ? 'Now' : w.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'numeric' })));

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-3xl font-bold" style={{ ...SG, backgroundImage: `linear-gradient(90deg, ${B.pink}, ${B.yellow})`, WebkitBackgroundClip: 'text', color: 'transparent' }}>
          {name ? `Hi ${name}!` : 'Your progress'}
        </h1>
        <p className="mt-1 text-sm" style={{ color: B.muted }}>How your training is going.</p>
      </div>

      {workouts.length === 0 ? (
        <div className="rounded-2xl border p-6 text-center" style={{ borderColor: B.border, backgroundColor: B.surface }}>
          <p className="mb-4 text-sm" style={{ color: B.muted }}>Your progress will show up here after your first workout.</p>
          <button onClick={onStartTraining} className="rounded-2xl px-6 py-3 text-base font-bold" style={{ backgroundImage: `linear-gradient(90deg, ${B.pink}, ${B.purple})`, color: '#fff', ...SG }}>Start training</button>
        </div>
      ) : (
        <>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>This week</p>
          <div className="grid grid-cols-2 gap-3">
            <Tile label="Workouts" value={String(thisWeek.workouts)}><Delta now={thisWeek.workouts} before={lastWeek.workouts} /></Tile>
            <Tile label="Sets" value={String(thisWeek.sets)}><Delta now={thisWeek.sets} before={lastWeek.sets} /></Tile>
            <Tile label="Volume" value={`${thisWeek.volume} kg`}><Delta now={thisWeek.volume} before={lastWeek.volume} /></Tile>
            <Tile label="Time" value={mins(thisWeek.seconds)}>
              <span className="text-[11px]" style={{ color: B.muted }}>last week {mins(lastWeek.seconds)}</span>
            </Tile>
          </div>

          <p className="mb-2 mt-6 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Last 8 weeks</p>
          <div className="mb-2 flex gap-2">
            {(['workouts', 'sets', 'volume'] as const).map((m) => (
              <button key={m} onClick={() => setMetric(m)} className="rounded-full border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: metric === m ? B.pink : B.border, backgroundColor: metric === m ? `${B.pink}26` : 'transparent', color: metric === m ? B.pink : B.muted }}>
                {WEEK_METRIC_LABEL[m]}
              </button>
            ))}
          </div>
          <div className="rounded-2xl border p-3" style={{ borderColor: B.border, backgroundColor: B.surface }}>
            <BarChart values={values} labels={labels} highlightLast={true} />
            <p className="mt-1 text-center text-[11px]" style={{ color: B.muted }}>Weeks start on Monday. The last bar is this week so far.</p>
          </div>

          <p className="mb-2 mt-6 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Your top 5 exercises</p>
          <div className="flex flex-col gap-2">
            {top.map((t, i) => (
              <button key={t.id} onClick={() => onOpenExercise(t.id)} className="flex items-center gap-3 rounded-2xl border p-3 text-left" style={{ borderColor: B.border, backgroundColor: B.surface }}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold" style={{ backgroundColor: `${B.purple}40`, color: B.text, ...MO }}>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold" style={SG}>{t.name}</p>
                  <p className="text-xs">{t.sessions} {t.sessions === 1 ? 'session' : 'sessions'} · <ChangeText t={t} /></p>
                </div>
                <Spark values={t.values} />
                <ChevronRight size={18} style={{ color: B.muted }} />
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px]" style={{ color: B.muted }}>Ranked by how often you have trained them. Tap one to see the full progress.</p>

          {bests.length > 0 && (
            <>
              <p className="mb-2 mt-6 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>New personal bests (last 2 weeks)</p>
              <div className="flex flex-col gap-2">
                {bests.map((b) => (
                  <button key={b.id} onClick={() => onOpenExercise(b.id)} className="flex items-center justify-between rounded-xl border px-3 py-2 text-left" style={{ borderColor: B.border, backgroundColor: B.surface }}>
                    <span className="min-w-0 truncate text-sm font-semibold">{b.name}</span>
                    <span className="ml-3 shrink-0 text-xs" style={{ color: B.yellow, ...MO }}>{num(b.previous)} → {num(b.value)} {b.metric === 'weight' ? 'kg' : 'reps'} · {shortDate(b.date)}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
