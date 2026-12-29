'use client';

import React from 'react';
import { ArrowLeft, Dumbbell } from 'lucide-react';
import { EXERCISE_ILLUSTRATION_IMAGES } from '@/lib/exerciseImages';
import { B, SG, MO, EQUIPMENT_COLOR, EQUIPMENT_LABEL, MUSCLE_LABEL } from './theme';
import type { BetaExercise } from './types';

export function imageFor(ex: BetaExercise): string | null {
  for (const eq of ex.equipment) {
    const src = EXERCISE_ILLUSTRATION_IMAGES[`${ex.name}|${eq}`];
    if (src) return src;
  }
  return null;
}

/** Splits a flowing instruction paragraph into numbered steps (same as the game). */
function splitIntoSteps(text: string | null): string[] {
  if (!text) return [];
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** Full-screen view of one exercise: large illustration, muscles and step-by-step instructions. */
export default function ExerciseDetail({ exercise, onClose }: { exercise: BetaExercise; onClose: () => void }) {
  const src = imageFor(exercise);
  const steps = splitIntoSteps(exercise.instructions);
  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-auto" style={{ backgroundColor: B.bg, color: B.text }} role="dialog" aria-label={exercise.name}>
      <div className="px-5 pb-2 pt-6">
        <button onClick={onClose} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: B.border, backgroundColor: B.surface }}>
          <ArrowLeft size={16} style={{ color: B.text }} />
        </button>
      </div>

      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center px-5 pb-10 pt-2">
        {src ? (
          <img src={src} alt={exercise.name} className="aspect-square w-full rounded-2xl object-cover" />
        ) : (
          <div className="flex aspect-square w-full items-center justify-center rounded-2xl" style={{ backgroundColor: B.surface2, color: B.muted }}>
            <Dumbbell size={56} />
          </div>
        )}

        <h1 className="mt-5 text-center text-2xl font-bold" style={SG}>{exercise.name}</h1>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {exercise.equipment.map((eq) => (
            <span key={eq} className="text-xs font-medium uppercase tracking-wider" style={{ color: EQUIPMENT_COLOR[eq] }}>{EQUIPMENT_LABEL[eq]}</span>
          ))}
          <span className="text-xs font-medium uppercase tracking-wider capitalize" style={{ color: B.muted }}>{exercise.difficulty}</span>
        </div>

        <div className="mt-5 grid w-full grid-cols-2 gap-2">
          <div className="rounded-xl border p-3 text-center" style={{ borderColor: B.border, backgroundColor: B.surface }}>
            <p className="text-[10px] uppercase tracking-wider" style={{ color: B.muted }}>Main muscles</p>
            <p className="mt-1 text-sm font-semibold">{exercise.primary.map((m) => MUSCLE_LABEL[m] ?? m).join(', ') || '–'}</p>
          </div>
          <div className="rounded-xl border p-3 text-center" style={{ borderColor: B.border, backgroundColor: B.surface }}>
            <p className="text-[10px] uppercase tracking-wider" style={{ color: B.muted }}>Suggested</p>
            <p className="mt-1 font-bold" style={{ color: B.yellow, ...MO }}>{exercise.defaultSets}×{exercise.defaultReps}</p>
          </div>
        </div>
        {exercise.secondary.length > 0 && (
          <p className="mt-3 w-full text-center text-xs" style={{ color: B.muted }}>Also works: {exercise.secondary.map((m) => MUSCLE_LABEL[m] ?? m).join(', ')}</p>
        )}

        {steps.length > 0 && (
          <div className="mt-6 w-full">
            <h2 className="text-sm font-bold uppercase tracking-wide" style={SG}>How to do it</h2>
            <ol className="mt-3 flex flex-col gap-3">
              {steps.map((step, i) => (
                <li key={i} className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold" style={{ backgroundColor: `${B.pink}26`, color: B.pink, ...MO }}>{i + 1}</span>
                  <span className="pt-0.5 text-sm leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
