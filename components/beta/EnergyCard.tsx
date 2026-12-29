'use client';

import React, { useState } from 'react';
import { B, SG, MO } from './theme';
import type { BetaMeal } from './types';
import { estimateWorkoutKcal, validWeight } from '@/lib/betaEnergy';

function approx(n: number): number {
  return n >= 100 ? Math.round(n / 10) * 10 : Math.round(n);
}

/**
 * Shown on the "Workout done" screen. Neutral on purpose: it shows rough numbers and context,
 * it does not subtract one from the other and does not judge the day.
 */
export default function EnergyCard({ seconds, weightKg, todaysMeals, onSetWeight, onAddMeal }: {
  seconds: number;
  weightKg: number | null;
  todaysMeals: BetaMeal[];
  onSetWeight: (kg: number) => void;
  onAddMeal: () => void;
}) {
  const [draft, setDraft] = useState('');
  const range = estimateWorkoutKcal(weightKg, seconds);
  const eaten = todaysMeals.reduce((t, m) => ({ kcal: t.kcal + m.kcal, p: t.p + m.proteinG }), { kcal: 0, p: 0 });
  const draftKg = Number(draft.replace(',', '.'));

  return (
    <div className="mt-6 w-full rounded-2xl border p-4 text-left" style={{ borderColor: B.border, backgroundColor: B.surface }}>
      <h3 className="mb-3 text-sm font-bold uppercase tracking-wider" style={{ color: B.yellow, ...SG }}>Energy, roughly</h3>

      {weightKg === null ? (
        <div className="mb-4">
          <p className="mb-2 text-sm" style={{ color: B.muted }}>Add your body weight to see a rough estimate for this workout. It stays on this device only.</p>
          <div className="flex gap-2">
            <input inputMode="decimal" value={draft} placeholder="kg"
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value.replace(/[^0-9.,]/g, ''))}
              className="w-24 rounded-lg border px-3 py-2 text-sm outline-none" style={{ borderColor: B.border, backgroundColor: B.bg, color: B.text, ...MO }} />
            <button onClick={() => { if (validWeight(draftKg)) onSetWeight(draftKg); }} disabled={!validWeight(draftKg)}
              className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-40" style={{ borderColor: B.pink, color: B.pink }}>Show</button>
          </div>
        </div>
      ) : range ? (
        <p className="mb-4 text-sm leading-relaxed">
          This workout used about <span className="font-bold" style={{ color: B.pink, ...MO }}>{range.low}–{range.high} kcal</span>
          <span style={{ color: B.muted }}> (a rough range from your weight and the time).</span>
        </p>
      ) : (
        <p className="mb-4 text-sm" style={{ color: B.muted }}>The workout was too short for an estimate.</p>
      )}

      <p className="mb-1 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Eaten today (saved meals)</p>
      {todaysMeals.length > 0 ? (
        <p className="mb-4 text-sm">
          <span className="font-bold" style={{ color: B.yellow, ...MO }}>{approx(eaten.kcal)} kcal</span>, {Math.round(eaten.p)} g protein
          {weightKg !== null && eaten.p > 0 && <span style={{ color: B.muted }}> ({(eaten.p / weightKg).toFixed(1)} g per kg of body weight)</span>}
        </p>
      ) : (
        <div className="mb-4">
          <p className="mb-2 text-sm" style={{ color: B.muted }}>No meals saved today.</p>
          <button onClick={onAddMeal} className="text-sm font-semibold underline" style={{ color: B.pink }}>Add a meal</button>
        </div>
      )}

      <p className="text-xs leading-relaxed" style={{ color: B.muted }}>
        Your body uses energy all day, not only during training, so these two numbers are not a plus or a minus and say nothing about whether the day went well.
        Muscles grow slowly, from regular training, enough food (including protein) and sleep. One workout or one day does not show it either way.
        If you wonder how much you should eat, ask your school nurse, a doctor or a dietitian.
      </p>
    </div>
  );
}
