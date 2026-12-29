'use client';

import React, { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { B, SG, MO, EQUIPMENT_COLOR, EQUIPMENT_LABEL, type BetaEquipment } from './theme';
import type { BetaPrefs } from './prefs';
import { validWeight } from '@/lib/betaEnergy';

const EQUIPMENT_ORDER: BetaEquipment[] = ['dumbbell', 'kettlebell', 'bodyweight'];

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4 rounded-2xl border p-4" style={{ borderColor: B.border, backgroundColor: B.surface }}>
      <h3 className="mb-3 text-sm font-bold uppercase tracking-wider" style={{ color: B.yellow, ...SG }}>{title}</h3>
      {children}
    </div>
  );
}

function Chip({ label, active, color = B.pink, onClick }: { label: string; active: boolean; color?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-full border px-3 py-1.5 text-xs font-semibold"
      style={{ borderColor: active ? color : B.border, backgroundColor: active ? `${color}26` : 'transparent', color: active ? color : B.muted }}>
      {label}
    </button>
  );
}

// BMI: calculated here in the browser only. Nothing typed is sent anywhere or saved.
function BmiCalculator() {
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const h = Number(height.replace(',', '.'));
  const w = Number(weight.replace(',', '.'));
  const valid = h >= 100 && h <= 230 && w >= 20 && w <= 250;
  const bmi = valid ? w / ((h / 100) * (h / 100)) : null;
  const field = { borderColor: B.border, backgroundColor: B.bg, color: B.text, ...MO } as const;
  return (
    <div>
      <div className="flex gap-3">
        <label className="flex-1 text-xs" style={{ color: B.muted }}>Height (cm)
          <input inputMode="decimal" value={height} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHeight(e.target.value.replace(/[^0-9.,]/g, ''))}
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm outline-none" style={field} />
        </label>
        <label className="flex-1 text-xs" style={{ color: B.muted }}>Weight (kg)
          <input inputMode="decimal" value={weight} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setWeight(e.target.value.replace(/[^0-9.,]/g, ''))}
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm outline-none" style={field} />
        </label>
      </div>
      {bmi !== null && (
        <p className="mt-3 text-3xl font-bold" style={{ color: B.pink, ...MO }}>BMI {bmi.toFixed(1)}</p>
      )}
      <p className="mt-3 text-xs leading-relaxed" style={{ color: B.muted }}>
        BMI is a rough number from height and weight. It cannot see muscle, so training can raise it without anything being wrong.
        For people under 18 the number only means something when it is compared with growth charts for your age and sex, so this app does not call any number good or bad.
        If you wonder about your weight or growth, talk to your school nurse or a doctor.
        <span className="mt-1 block">Not saved: what you type here stays on your screen and disappears when you leave this page.</span>
      </p>
    </div>
  );
}

export default function ProfileTab({ userId, email, prefs, onPrefsChange, workoutCount, onHistoryCleared, mealCount, onMealsCleared }: {
  userId: string;
  email: string;
  prefs: BetaPrefs;
  onPrefsChange: (p: BetaPrefs) => void;
  workoutCount: number;
  onHistoryCleared: () => void;
  mealCount: number;
  onMealsCleared: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');

  const signOut = async () => {
    setBusy(true);
    await createClient().auth.signOut();
    window.location.href = '/beta';
  };

  const clearHistory = async () => {
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { error } = await supabase.from('beta_workouts').delete().eq('user_id', userId);
    const { error: mealError } = await supabase.from('beta_meals').delete().eq('user_id', userId);
    setBusy(false);
    setConfirmClear(false);
    if (error || mealError) { setMessage('Could not delete everything. Try again.'); return; }
    onHistoryCleared();
    onMealsCleared();
    setMessage('Your beta workouts and saved meals are deleted.');
  };

  const deleteAccount = async () => {
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { error } = await supabase.rpc('delete_my_account');
    if (error) { setBusy(false); setMessage('Could not delete the account. Try again.'); return; }
    await supabase.auth.signOut();
    window.location.href = '/beta';
  };

  const toggleEquipment = (eq: BetaEquipment) => {
    const next = prefs.equipment.includes(eq) ? prefs.equipment.filter((e) => e !== eq) : [...prefs.equipment, eq];
    onPrefsChange({ ...prefs, equipment: next });
  };

  return (
    <div>
      <h2 className="mb-4 text-2xl font-bold" style={SG}>Profile</h2>

      <Card title="Account">
        <p className="text-sm" style={{ color: B.muted }}>Logged in as</p>
        <p className="mb-3 break-all text-sm font-semibold">{email || 'unknown'}</p>
        <button onClick={signOut} disabled={busy} className="rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50" style={{ borderColor: B.pink, color: B.pink }}>Log out</button>
      </Card>

      <Card title="Settings">
        <label className="block text-xs" style={{ color: B.muted }}>Name on the home screen (optional)
          <input value={prefs.name} maxLength={20} placeholder="Your name"
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onPrefsChange({ ...prefs, name: e.target.value })}
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm outline-none" style={{ borderColor: B.border, backgroundColor: B.bg, color: B.text }} />
        </label>
        <label className="mt-4 block text-xs" style={{ color: B.muted }}>Body weight in kg (optional)
          <input inputMode="decimal" defaultValue={prefs.weightKg === null ? '' : String(prefs.weightKg)} placeholder="Used for the workout energy estimate"
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              const raw = e.target.value.replace(',', '.').trim();
              if (raw === '') { onPrefsChange({ ...prefs, weightKg: null }); return; }
              const kg = Number(raw);
              if (validWeight(kg)) onPrefsChange({ ...prefs, weightKg: Math.round(kg * 10) / 10 });
            }}
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm outline-none" style={{ borderColor: B.border, backgroundColor: B.bg, color: B.text, ...MO }} />
        </label>
        <p className="mb-2 mt-4 text-xs" style={{ color: B.muted }}>Exercises per workout</p>
        <div className="flex gap-2">
          {[4, 6, 8].map((n) => <Chip key={n} label={String(n)} active={prefs.count === n} color={B.purple} onClick={() => onPrefsChange({ ...prefs, count: n })} />)}
        </div>
        <p className="mb-2 mt-4 text-xs" style={{ color: B.muted }}>Equipment you have (none selected = all)</p>
        <div className="flex flex-wrap gap-2">
          {EQUIPMENT_ORDER.map((eq) => <Chip key={eq} label={EQUIPMENT_LABEL[eq]} active={prefs.equipment.includes(eq)} color={EQUIPMENT_COLOR[eq]} onClick={() => toggleEquipment(eq)} />)}
        </div>
        <p className="mt-3 text-xs" style={{ color: B.muted }}>These settings, including your weight, are saved on this device only.</p>
      </Card>

      <Card title="BMI calculator">
        <BmiCalculator />
      </Card>

      <Card title="Your data">
        <p className="mb-3 text-xs leading-relaxed" style={{ color: B.muted }}>
          The beta saves the workouts and sets you log and the meals you choose to save ({workoutCount} {workoutCount === 1 ? 'workout' : 'workouts'}, {mealCount} {mealCount === 1 ? 'meal' : 'meals'} loaded). Meal photos are never saved. See the <a href="/privacy" className="underline" style={{ color: B.yellow }}>privacy policy</a> for details.
        </p>
        {!confirmClear ? (
          <button onClick={() => setConfirmClear(true)} disabled={busy || (workoutCount === 0 && mealCount === 0)} className="rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-40" style={{ borderColor: B.border, color: B.text }}>Delete my beta workouts and meals</button>
        ) : (
          <div className="flex items-center gap-3">
            <button onClick={clearHistory} disabled={busy} className="rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50" style={{ backgroundColor: B.pink, color: '#fff' }}>Yes, delete all</button>
            <button onClick={() => setConfirmClear(false)} className="text-sm" style={{ color: B.muted }}>Cancel</button>
          </div>
        )}
        <div className="mt-5 border-t pt-4" style={{ borderColor: B.border }}>
          {!deleteOpen ? (
            <button onClick={() => setDeleteOpen(true)} className="text-sm font-semibold" style={{ color: B.muted }}>Delete my whole WODXP account…</button>
          ) : (
            <div>
              <p className="mb-2 text-xs leading-relaxed" style={{ color: B.muted }}>This permanently deletes your WODXP account and everything linked to it, including the game and the beta. It cannot be undone. Type DELETE to confirm.</p>
              <input value={deleteText} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDeleteText(e.target.value)} placeholder="DELETE"
                className="mb-3 w-full rounded-lg border px-3 py-2 text-sm outline-none" style={{ borderColor: B.border, backgroundColor: B.bg, color: B.text, ...MO }} />
              <div className="flex items-center gap-3">
                <button onClick={deleteAccount} disabled={busy || deleteText !== 'DELETE'} className="rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-40" style={{ backgroundColor: B.pink, color: '#fff' }}>Delete account</button>
                <button onClick={() => { setDeleteOpen(false); setDeleteText(''); }} className="text-sm" style={{ color: B.muted }}>Cancel</button>
              </div>
            </div>
          )}
        </div>
        {message && <p className="mt-3 text-sm" style={{ color: B.yellow }}>{message}</p>}
      </Card>
    </div>
  );
}
