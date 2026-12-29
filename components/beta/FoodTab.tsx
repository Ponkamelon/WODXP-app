'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Camera, Image as ImageIcon, Minus, Plus, Trash2, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { B, SG, MO } from './theme';
import type { BetaMeal, MealType } from './types';
import { totalsFor, type MealAnalysis } from '@/lib/betaMeal';

const MEAL_TYPES: ReadonlyArray<{ id: MealType; label: string }> = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snack' },
];
const SCALE_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];

function guessMealType(): MealType {
  const h = new Date().getHours();
  if (h < 10) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h < 21) return 'dinner';
  return 'snack';
}

function localDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function approx(n: number): number {
  return n >= 100 ? Math.round(n / 10) * 10 : Math.round(n);
}

/** Shrinks a photo to at most 1024 px on the long side and returns base64 JPEG (without the data: prefix). */
async function compressPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new window.Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image'));
      img.src = url;
    });
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    return dataUrl.slice(dataUrl.indexOf(',') + 1);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Macro({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="flex-1 rounded-xl p-2 text-center" style={{ backgroundColor: B.surface2 }}>
      <p className="text-[10px] uppercase tracking-wider" style={{ color: B.muted }}>{label}</p>
      <p className="text-lg font-bold" style={{ color: B.yellow, ...MO }}>{value}<span className="text-xs font-normal" style={{ color: B.muted }}> {unit}</span></p>
    </div>
  );
}

export default function FoodTab({ userId, meals, onMealsChange }: { userId: string; meals: BetaMeal[]; onMealsChange: (m: BetaMeal[]) => void }) {
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<MealAnalysis | null>(null);
  const [scales, setScales] = useState<number[]>([]);
  const [mealType, setMealType] = useState<MealType>(guessMealType());

  const todayKey = localDayKey(new Date().toISOString());
  const todays = useMemo(() => meals.filter((m) => localDayKey(m.eatenAt) === todayKey), [meals, todayKey]);
  const todayTotals = useMemo(() => todays.reduce((t, m) => ({ kcal: t.kcal + m.kcal, p: t.p + m.proteinG, c: t.c + m.carbsG, f: t.f + m.fatG }), { kcal: 0, p: 0, c: 0, f: 0 }), [todays]);
  const earlier = useMemo(() => {
    const byDay = new Map<string, { label: string; kcal: number; p: number; c: number }>();
    for (const m of meals) {
      const key = localDayKey(m.eatenAt);
      if (key === todayKey) continue;
      const cur = byDay.get(key) ?? { label: new Date(m.eatenAt).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }), kcal: 0, p: 0, c: 0 };
      cur.kcal += m.kcal; cur.p += m.proteinG; cur.c += m.carbsG;
      byDay.set(key, cur);
    }
    return Array.from(byDay.values()).slice(0, 6);
  }, [meals, todayKey]);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setAnalysis(null);
    setBusy(true);
    try {
      const image = await compressPhoto(file);
      const res = await fetch('/api/beta/meal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image }) });
      const data = (await res.json().catch(() => ({}))) as { analysis?: MealAnalysis; error?: string };
      if (!res.ok || !data.analysis) { setError(data.error ?? 'Something went wrong. Try again.'); return; }
      if (!data.analysis.isFood) { setError(data.analysis.note || 'No food found in that photo. Try again closer to the plate.'); return; }
      setAnalysis(data.analysis);
      setScales(data.analysis.items.map(() => 1));
      setMealType(guessMealType());
    } catch {
      setError('Could not read that photo. Try another one.');
    } finally {
      setBusy(false);
    }
  };

  const bump = (i: number, dir: 1 | -1) => {
    setScales((prev) => prev.map((s, idx) => {
      if (idx !== i) return s;
      const at = SCALE_STEPS.indexOf(s);
      const next = SCALE_STEPS[Math.min(SCALE_STEPS.length - 1, Math.max(0, (at < 0 ? 3 : at) + dir))];
      return next;
    }));
  };

  const removeItem = (i: number) => {
    if (!analysis) return;
    const items = analysis.items.filter((_, idx) => idx !== i);
    if (items.length === 0) { setAnalysis(null); return; }
    setAnalysis({ ...analysis, items });
    setScales((prev) => prev.filter((_, idx) => idx !== i));
  };

  const totals = analysis ? totalsFor(analysis.items, scales) : null;

  const save = async () => {
    if (!analysis || !totals) return;
    setSaving(true);
    setError(null);
    const summary = analysis.items.map((it) => it.name).join(', ').slice(0, 200);
    const { data, error: err } = await createClient()
      .from('beta_meals')
      .insert({ user_id: userId, meal_type: mealType, summary, kcal: totals.kcal, protein_g: totals.proteinG, carbs_g: totals.carbsG, fat_g: totals.fatG })
      .select('id, eaten_at')
      .single();
    setSaving(false);
    if (err || !data) { setError('Could not save the meal. Try again.'); return; }
    onMealsChange([{ id: data.id, eatenAt: data.eaten_at, mealType, summary, kcal: totals.kcal, proteinG: totals.proteinG, carbsG: totals.carbsG, fatG: totals.fatG }, ...meals]);
    setAnalysis(null);
  };

  const deleteMeal = async (id: string) => {
    const prev = meals;
    onMealsChange(meals.filter((m) => m.id !== id));
    const { error: err } = await createClient().from('beta_meals').delete().eq('id', id).eq('user_id', userId);
    if (err) onMealsChange(prev);
  };

  return (
    <div>
      <h2 className="mb-1 text-2xl font-bold" style={SG}>Food</h2>
      <p className="mb-4 text-xs leading-relaxed" style={{ color: B.muted }}>
        Take a photo of your plate to get a rough estimate. Estimates can be off by quite a lot, and they are not medical advice.
        Eating enough matters when you grow and train.
      </p>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
      <input ref={galleryRef} type="file" accept="image/*" className="hidden" onChange={onFile} />

      {!analysis && (
        <div className="mb-4 flex gap-3">
          <button onClick={() => cameraRef.current?.click()} disabled={busy} className="flex flex-1 items-center justify-center gap-2 rounded-2xl py-4 text-base font-bold disabled:opacity-50"
            style={{ backgroundImage: `linear-gradient(90deg, ${B.pink}, ${B.purple})`, color: '#fff', ...SG }}>
            <Camera size={20} /> Take photo
          </button>
          <button onClick={() => galleryRef.current?.click()} disabled={busy} aria-label="Choose a photo" className="flex items-center justify-center rounded-2xl border px-5 disabled:opacity-50" style={{ borderColor: B.border, color: B.pink }}>
            <ImageIcon size={22} />
          </button>
        </div>
      )}
      {busy && <p className="mb-4 text-center text-sm" style={{ color: B.yellow }}>Looking at your plate… this takes a few seconds.</p>}
      {error && <p className="mb-4 text-sm" style={{ color: B.pink }}>{error}</p>}

      {analysis && totals && (
        <div className="mb-5 rounded-2xl border p-4" style={{ borderColor: B.pink, backgroundColor: B.surface }}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-lg font-bold" style={SG}>Estimate</h3>
            <button onClick={() => setAnalysis(null)} aria-label="Discard" style={{ color: B.muted }}><X size={20} /></button>
          </div>
          <div className="flex flex-col gap-2">
            {analysis.items.map((it, i) => (
              <div key={`${it.name}-${i}`} className="flex items-center gap-2 rounded-xl border p-2" style={{ borderColor: B.border }}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{it.name}</p>
                  <p className="text-xs" style={{ color: B.muted, ...MO }}>about {Math.round(it.grams * (scales[i] ?? 1))} g · {approx(it.kcal * (scales[i] ?? 1))} kcal</p>
                </div>
                <button onClick={() => bump(i, -1)} aria-label="Smaller portion" className="rounded-lg border p-1.5" style={{ borderColor: B.border, color: B.pink }}><Minus size={14} /></button>
                <span className="w-10 text-center text-xs" style={{ color: B.text, ...MO }}>×{scales[i] ?? 1}</span>
                <button onClick={() => bump(i, 1)} aria-label="Bigger portion" className="rounded-lg border p-1.5" style={{ borderColor: B.border, color: B.pink }}><Plus size={14} /></button>
                <button onClick={() => removeItem(i)} aria-label="Remove item" className="p-1.5" style={{ color: B.muted }}><X size={16} /></button>
              </div>
            ))}
          </div>
          <p className="mb-2 mt-4 text-xs" style={{ color: B.muted }}>Total, about</p>
          <div className="flex gap-2">
            <Macro label="Energy" value={String(approx(totals.kcal))} unit="kcal" />
            <Macro label="Protein" value={String(Math.round(totals.proteinG))} unit="g" />
            <Macro label="Carbs" value={String(Math.round(totals.carbsG))} unit="g" />
          </div>
          {analysis.note && <p className="mt-3 text-xs" style={{ color: B.muted }}>{analysis.note}</p>}
          <p className="mb-2 mt-4 text-xs" style={{ color: B.muted }}>Meal</p>
          <div className="mb-4 flex flex-wrap gap-2">
            {MEAL_TYPES.map((t) => (
              <button key={t.id} onClick={() => setMealType(t.id)} className="rounded-full border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: mealType === t.id ? B.yellow : B.border, backgroundColor: mealType === t.id ? `${B.yellow}26` : 'transparent', color: mealType === t.id ? B.yellow : B.muted }}>{t.label}</button>
            ))}
          </div>
          <button onClick={save} disabled={saving} className="w-full rounded-2xl py-3.5 text-base font-bold disabled:opacity-50" style={{ backgroundImage: `linear-gradient(90deg, ${B.pink}, ${B.purple})`, color: '#fff', ...SG }}>
            {saving ? 'Saving…' : 'Save meal'}
          </button>
          <p className="mt-2 text-center text-[11px]" style={{ color: B.muted }}>The photo is not saved. Only the numbers are.</p>
        </div>
      )}

      <div className="mb-3 rounded-2xl border p-4" style={{ borderColor: B.border, backgroundColor: B.surface }}>
        <p className="mb-2 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Today</p>
        <div className="flex gap-2">
          <Macro label="Energy" value={String(approx(todayTotals.kcal))} unit="kcal" />
          <Macro label="Protein" value={String(Math.round(todayTotals.p))} unit="g" />
          <Macro label="Carbs" value={String(Math.round(todayTotals.c))} unit="g" />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {todays.map((m) => (
          <div key={m.id} className="flex items-center gap-3 rounded-xl border px-3 py-2" style={{ borderColor: B.border, backgroundColor: B.surface }}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{MEAL_TYPES.find((t) => t.id === m.mealType)?.label}: {m.summary}</p>
              <p className="text-xs" style={{ color: B.muted, ...MO }}>{approx(m.kcal)} kcal · {Math.round(m.proteinG)} g protein · {Math.round(m.carbsG)} g carbs</p>
            </div>
            <button onClick={() => deleteMeal(m.id)} aria-label="Delete meal" style={{ color: B.muted }}><Trash2 size={16} /></button>
          </div>
        ))}
        {todays.length === 0 && !analysis && <p className="py-3 text-center text-sm" style={{ color: B.muted }}>No meals saved today.</p>}
      </div>

      {earlier.length > 0 && (
        <>
          <p className="mb-2 mt-5 text-xs font-medium uppercase tracking-wider" style={{ color: B.muted }}>Earlier days</p>
          <div className="flex flex-col gap-1">
            {earlier.map((d) => (
              <div key={d.label} className="flex justify-between rounded-lg px-3 py-2 text-sm" style={{ backgroundColor: B.surface }}>
                <span>{d.label}</span>
                <span style={{ color: B.muted, ...MO }}>{approx(d.kcal)} kcal · {Math.round(d.p)} g protein</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
