'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { readPendingCode, clearPendingCode } from '@/lib/pendingCode';
import { playSound, installClickSounds, soundEnabled, setSoundEnabled } from '@/lib/sounds';
import { motion, useMotionValue, animate } from 'motion/react';
import {
  Flame, ChevronRight, Search, Lock, Trophy, Swords, Plus, Crown,
  TrendingUp, Award, Sparkles, Target, Clock, Gauge,
  Minus, Check, ArrowLeft, Users, Timer, RefreshCw, Star, Ban, Trash2,
  X, ChevronLeft, Share2, Download, Dumbbell,
} from 'lucide-react';
import {
  CATEGORY_ICONS, CATEGORY_LABELS, EQUIPMENT_LABELS, EQUIPMENT_COLORS,
  pickPrimaryEquipment, NEON, neonIconStyles, type ExerciseCategory, type Equipment,
} from './MovementIcons';
import { ExerciseIllustration, illustrationStyles } from './ExerciseIllustrations';

// ─── Types ───────────────────────────────────────────────────────────────────
interface User { id: string; email: string; username: string; }
interface UserStats {
  level: number; xp_total: number;
  xp_strength: number; xp_mobility: number; xp_conditioning: number;
  level_strength: number; level_mobility: number; level_conditioning: number;
  current_streak: number; longest_streak: number; streak_freeze_count: number;
  onboarding_seen_at?: string | null;
}
interface Exercise {
  id: string; name: string; category: ExerciseCategory; difficulty: string;
  equipment: string[]; primary_attribute: string; unlock_level: number;
  xp_value: number; default_sets: number; default_reps: number;
  default_weight_kg: number; illustration_url?: string; instructions?: string;
  body_region?: 'upper' | 'lower' | 'core' | 'full';
  unlock_key?: string | null;
}
interface BossExercise { exercise_name: string; reps?: number; duration_seconds?: number; }
interface LevelChallenge {
  level: number; name: string; description: string; exercise_name: string | null;
  target_reps: number | null; target_duration_seconds: number | null;
  structure: BossExercise[] | null; time_cap_seconds: number | null;
  equipment: string[]; scaled_description: string | null; xp_reward: number;
}
interface BossBattle {
  level: number; name: string; description: string; rounds: number;
  structure: BossExercise[]; scaled_structure: BossExercise[] | null;
  time_cap_seconds: number | null; medal_silver_seconds: number | null; medal_gold_seconds: number | null;
  xp_reward: number;
}
interface AllTimeStats { totalWorkouts: number; totalKg: number; totalSeconds: number; }
interface ClassicWod {
  slot: number; name: string; unlock_level: number; description: string | null;
  structure: BossExercise[] | null; time_cap_seconds: number | null;
  wod_type: string | null; difficulty_tier: string | null;
  scoring_type: 'time' | 'rounds' | 'points'; format_label: string | null;
  amrap_duration_seconds: number | null;
  medal_bronze_value: number | null; medal_silver_value: number | null; medal_gold_value: number | null;
  is_ready: boolean;
}
interface WodSummary { completed: number; gold: number; silver: number; bronze: number; }
interface Props {
  user: User; stats: UserStats; exercises: Exercise[]; specialExercises: Exercise[]; unlockedSpecialKeys: string[]; challengeExercises: Exercise[]; allTimeStats: AllTimeStats;
  levelChallenges: LevelChallenge[]; bossBattles: BossBattle[]; totalExerciseCount: number;
  classicWods: ClassicWod[]; wodSummary: WodSummary; wodMedals: Record<number, string>;
}

// ─── Design tokens (neon-on-dark) ─────────────────────────────────────────────
const C = {
  bg: NEON.bg, surface: NEON.surface, raised: NEON.surfaceRaised, border: NEON.border,
  text: NEON.textPrimary, muted: NEON.textSecondary, xp: NEON.xp, boss: NEON.boss,
  strength: NEON.xp, mobility: NEON.mobility, conditioning: NEON.conditioning,
  kettlebell: NEON.kettlebell, dumbbell: NEON.dumbbell, bodyweight: NEON.bodyweight,
};

// ─── XP helpers ──────────────────────────────────────────────────────────────
function xpForLevel(level: number) { return Math.round(60 * Math.pow(level, 2.1)); }
function progressToNext(xp: number, level: number) {
  const current = xpForLevel(level);
  const next = xpForLevel(level + 1);
  return { progress: Math.min(1, (xp - current) / (next - current)), xpLeft: next - xp };
}
function xpDerivedLevel(xpTotal: number): number {
  let lvl = 1;
  for (let i = 1; i <= 50; i++) if (xpTotal >= xpForLevel(i)) lvl = i;
  return lvl;
}

// ─── Exercise records (times done + best weight / reps, derived from workout_exercises) ───
interface ExerciseRecord {
  times: number; maxWeight: number; repsAtMaxWeight: number; maxReps: number;
  lastDate: string; totalVolume: number; // total kg lifted: weight × reps × sets, summed over every logged session
  recent: { weight: number; reps: number; sets: number; date: string }[]; // oldest → newest
}
interface SessionExerciseSummary {
  id: string; name: string; weight: number; reps: number;
  times: number; best: string; flag: 'first' | 'pb' | null;
}
function buildExerciseRecords(rows: { exercise_id: string; weight: number; reps: number; sets: number; completed_at: string }[]): Record<string, ExerciseRecord> {
  const sorted = [...rows].sort((a, b) => a.completed_at.localeCompare(b.completed_at));
  const out: Record<string, ExerciseRecord> = {};
  for (const r of sorted) {
    const rec = out[r.exercise_id] ?? (out[r.exercise_id] = { times: 0, maxWeight: 0, repsAtMaxWeight: 0, maxReps: 0, lastDate: '', totalVolume: 0, recent: [] });
    rec.times += 1;
    if (r.weight > rec.maxWeight || (r.weight === rec.maxWeight && r.reps > rec.repsAtMaxWeight)) { rec.maxWeight = r.weight; rec.repsAtMaxWeight = r.reps; }
    if (r.reps > rec.maxReps) rec.maxReps = r.reps;
    rec.lastDate = r.completed_at;
    rec.totalVolume += r.weight * r.reps * r.sets;
    rec.recent.push({ weight: r.weight, reps: r.reps, sets: r.sets, date: r.completed_at });
  }
  return out;
}
/** Compares one logged exercise against the user's previous record for it. */
function personalBestFlag(prev: ExerciseRecord | undefined, weight: number, reps: number): 'first' | 'pb' | null {
  if (!prev) return 'first';
  if (weight > 0) return weight > prev.maxWeight || (weight === prev.maxWeight && reps > prev.repsAtMaxWeight) ? 'pb' : null;
  return reps > prev.maxReps ? 'pb' : null;
}
/** "24 kg × 8" for weighted exercises, "15 reps" for bodyweight ones. */
function recordBestLabel(rec: ExerciseRecord): string {
  return rec.maxWeight > 0 ? `${rec.maxWeight} kg × ${rec.repsAtMaxWeight}` : `${rec.maxReps} reps`;
}

/** Computes the current Level Challenge / Boss Battle gating state.
 *  `level` (cleared level) only advances via completing a challenge or
 *  boss — see clear_level_challenge / attempt_boss_battle in the DB. */
function getLevelProgress(stats: UserStats, levelChallenges: LevelChallenge[], bossBattles: BossBattle[]) {
  const pendingLevel = stats.level + 1;
  const isBossPending = bossBattles.some((b) => b.level === pendingLevel); // data-driven: a boss row exists for this level
  const isComplete = pendingLevel > 50;
  const derivedLevel = xpDerivedLevel(stats.xp_total);
  const isUnlocked = !isComplete && derivedLevel >= pendingLevel;
  const isXpFrozen = isUnlocked && isBossPending; // matches award_xp's freeze logic
  const challenge = !isComplete && !isBossPending ? levelChallenges.find((c) => c.level === pendingLevel) ?? null : null;
  const boss = !isComplete && isBossPending ? bossBattles.find((b) => b.level === pendingLevel) ?? null : null;
  return { pendingLevel, isBossPending, isComplete, isUnlocked, isXpFrozen, challenge, boss };
}

// ─── Shared UI ────────────────────────────────────────────────────────────────
const SG = { fontFamily: "'Oswald', sans-serif" };
const MO = { fontFamily: "'JetBrains Mono', monospace" };

/**
 * Wraps a screen's content with a soft fade + slide-up entrance whenever it
 * mounts. This is a first, low-risk pass at "page transitions" — it doesn't
 * yet animate the OUTGOING screen (that needs AnimatePresence around a
 * single conditional render point, which is a bigger structural change to
 * revisit in the broader animation pass).
 */
/**
 * Direction-aware page slide, per the Motion & Visual Design spec section 11:
 * forward navigation slides in from the right (x: 16 -> 0), back navigation
 * slides in from the left (x: -16 -> 0). Direction is inferred from a simple
 * depth ranking per screen — deeper screens are "forward", shallower ones
 * (like returning to the tab bar) are "back" — so call sites don't each need
 * to declare direction explicitly.
 */
function PageTransition({ children, screenKey }: { children: React.ReactNode; screenKey: string }) {
  const prevDepthRef = React.useRef(0);
  const depth = SCREEN_DEPTH[screenKey] ?? 0;
  const direction = depth >= prevDepthRef.current ? 1 : -1;
  prevDepthRef.current = depth;

  return (
    <motion.div
      key={screenKey}
      initial={{ opacity: 0, x: 16 * direction }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Animates a numeric value smoothly counting from its previous value to the
 * new one, per spec section 14/17 ("NumberRoll rather than instant
 * replacement"). Used for XP, attribute levels, stats, and workout counters.
 */
function NumberRoll({ value, className, style, duration = 0.6 }: {
  value: number; className?: string; style?: React.CSSProperties; duration?: number;
}) {
  const motionValue = useMotionValue(value);
  const [display, setDisplay] = useState(value);
  const isFirstRender = React.useRef(true);

  React.useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      motionValue.set(value);
      setDisplay(value);
      return;
    }
    const controls = animate(motionValue, value, { duration, ease: 'easeOut' });
    const unsubscribe = motionValue.on('change', (v) => setDisplay(Math.round(v)));
    return () => { controls.stop(); unsubscribe(); };
  }, [value]);

  return <span className={className} style={style}>{display}</span>;
}

/**
 * Shared press/release feedback for interactive buttons, per spec section 9:
 * scale 1 -> 0.96 on press, spring release back to 1 (stiffness 450,
 * damping 28). The static Lime glow on primary CTAs is already handled via
 * `boxShadow` in each button's own style — an animated "glow pulse on
 * release" is a nice P1/P2 polish item to revisit once this base motion is
 * confirmed feeling right, rather than risk an unreliable first pass.
 */

/**
 * TEST — one LED-streak border effect, applied to a single flagship button
 * first so it can be evaluated before rolling out to every CTA.
 *
 * On press: a short (~13% of the perimeter) light streak travels once
 * around the rounded border. The streak's OWN color continuously cycles
 * Lime -> Orange -> Blue -> Lime as it moves (not three separate dots) —
 * done by rotating a repeating gradient underneath a moving dashed stroke,
 * so the visible dash samples a different point in the color cycle every
 * frame. A blur filter behind the stroke gives the glow/trail. Runs once
 * per press (~700ms), then unmounts itself; button scale (1 -> 0.97 -> 1)
 * is the standard tap spring, layered underneath.
 *
 * `radius` should match the button's actual Tailwind rounding in px
 * (rounded-2xl = 16, rounded-xl = 12, etc.) so the streak traces the real
 * corners rather than cutting across them.
 */
function LedBorderButton({ children, onClick, className, style, disabled, radius = 16 }: {
  children: React.ReactNode; onClick?: () => void; className?: string; style?: React.CSSProperties;
  disabled?: boolean; radius?: number;
}) {
  const [playing, setPlaying] = useState(false);
  const reactId = React.useId().replace(/[:]/g, '');

  // The whole point of this effect is to be SEEN before anything else
  // happens — for CTAs that navigate or change screens on click (Generate
  // Workout, Finish & Save, etc.), calling onClick immediately would unmount
  // this button mid-animation, so the streak never gets a chance to render.
  // Delaying the actual action by the animation's own duration guarantees
  // it plays out first, on every button this is used on.
  const ANIMATION_MS = 560;
  const handleClick = () => {
    if (disabled) return;
    setPlaying(true);
    window.setTimeout(() => {
      setPlaying(false);
      onClick?.();
    }, ANIMATION_MS);
  };

  return (
    <motion.button
      onClick={handleClick}
      disabled={disabled}
      className={className}
      style={{ position: 'relative', ...style }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 450, damping: 28 }}
    >
      {children}
      {playing && (
        <svg className="pointer-events-none absolute inset-0" width="100%" height="100%" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
          <defs>
            {/* Each stop cycles through the WODXP colors on its own, phase-
                offset from the others — this makes the color flow smoothly
                across the gradient over time, independent of the button's
                exact geometry (much more robust than rotating/translating
                the gradient shape to try to track a rect's stroke path). */}
            <linearGradient id={`led-grad-${reactId}`} gradientUnits="objectBoundingBox" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#A8FF00">
                <animate attributeName="stop-color" values="#A8FF00;#FF6A00;#007BFF;#A8FF00" dur="0.525s" repeatCount="1" fill="freeze" />
              </stop>
              <stop offset="50%" stopColor="#FF6A00">
                <animate attributeName="stop-color" values="#FF6A00;#007BFF;#A8FF00;#FF6A00" dur="0.525s" repeatCount="1" fill="freeze" />
              </stop>
              <stop offset="100%" stopColor="#007BFF">
                <animate attributeName="stop-color" values="#007BFF;#A8FF00;#FF6A00;#007BFF" dur="0.525s" repeatCount="1" fill="freeze" />
              </stop>
            </linearGradient>
            <filter id={`led-glow-${reactId}`} x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <rect
            x="0" y="0"
            width="100%" height="100%"
            rx={radius} ry={radius}
            fill="none"
            stroke={`url(#led-grad-${reactId})`}
            strokeWidth={2.9}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray="13 87"
            filter={`url(#led-glow-${reactId})`}
          >
            <animate attributeName="stroke-dashoffset" from="0" to="-100" dur="0.525s" repeatCount="1" fill="freeze" />
          </rect>
        </svg>
      )}
    </motion.button>
  );
}

/**
 * Shared modal shell for centered-card modals, per spec section 12: backdrop
 * fades to 65% opacity, card springs in with a slight scale + rise. Used for
 * Quit Workout and future reward modals (Level Up, Boss Unlock, Medal, PR).
 */
function ModalTransition({ children, onBackdropClick }: { children: React.ReactNode; onBackdropClick?: () => void }) {
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center px-5"
      initial={{ backgroundColor: 'rgba(0,0,0,0)' }}
      animate={{ backgroundColor: 'rgba(0,0,0,0.65)' }}
      transition={{ duration: 0.2 }}
      onClick={onBackdropClick}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 26 }}
        onClick={(e: React.MouseEvent) => e.stopPropagation()}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

/**
 * Keeps the screen from sleeping/dimming while `active` is true, using the
 * standard Screen Wake Lock API. Used during running timers (Boss Battles,
 * Classic WODs, timed Level Challenges) and during a whole normal workout, so the
 * phone doesn't lock between exercises.
 * Fails silently on browsers without support — the timer itself still
 * works fine, the screen just might dim on its own timeout there.
 */
function useWakeLock(active: boolean) {
  const wakeLockRef = React.useRef<any>(null);

  React.useEffect(() => {
    if (!active) {
      wakeLockRef.current?.release?.().catch(() => {});
      wakeLockRef.current = null;
      return;
    }

    let cancelled = false;
    const requestLock = async () => {
      try {
        if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
          const lock = await (navigator as any).wakeLock.request('screen');
          if (cancelled) {
            lock.release().catch(() => {});
          } else {
            wakeLockRef.current = lock;
            // The OS can release the lock by itself (low battery, app switch). Forget it then,
            // so it is requested again when the page becomes visible.
            lock.addEventListener?.('release', () => { if (wakeLockRef.current === lock) wakeLockRef.current = null; });
          }
        }
      } catch {
        // Wake Lock not available/permitted here — ignore, timer still works.
      }
    };
    requestLock();

    // The OS releases the lock automatically when the tab is backgrounded
    // (e.g. switching apps) — re-acquire it once the page is visible again.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !wakeLockRef.current) requestLock();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      wakeLockRef.current?.release?.().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [active]);
}

/**
 * Real illustrated exercise images (from the WODXP Exercise Image Production
 * Pack). Falls back to the programmatic pose illustration for anything not
 * yet generated. Keyed by "Exercise Name|equipment" to disambiguate
 * exercises available in more than one equipment version.
 */
const EXERCISE_ILLUSTRATION_IMAGES: Record<string, string> = {
  'Midnight Press|dumbbell': '/exercise-images/dumbbell/midnight_press.png',
  'Midnight Squat|bodyweight': '/exercise-images/bodyweight/midnight_squat.png',
  'Santa Sack Toss|kettlebell': '/exercise-images/kettlebell/santa_sack_toss__kettlebell.png',
  'Santa Sack Toss|dumbbell': '/exercise-images/dumbbell/santa_sack_toss__dumbbell.png',
  'Alternating Curl|dumbbell': '/exercise-images/dumbbell/alternating_curl.png',
  'Forward Lunge|dumbbell': '/exercise-images/dumbbell/forward_lunge__dumbbell.png',
  'Alternating Swing|kettlebell': '/exercise-images/kettlebell/alternating_swing.png',
  'Arnold Press|dumbbell': '/exercise-images/dumbbell/arnold_press.png',
  'Bear Crawl|bodyweight': '/exercise-images/bodyweight/bear_crawl.png',
  'Bulgarian Split Squat|kettlebell': '/exercise-images/kettlebell/bulgarian_split_squat__kettlebell.png',
  'Burpee|bodyweight': '/exercise-images/bodyweight/burpee.png',
  'Dumbbell Chest Press|dumbbell': '/exercise-images/dumbbell/dumbbell_chest_press.png',
  'Clean|kettlebell': '/exercise-images/kettlebell/clean.png',
  'Kettlebell Deadlift|kettlebell': '/exercise-images/kettlebell/kettlebell_deadlift.png',
  'Decline Push-Up|bodyweight': '/exercise-images/bodyweight/decline_push_up.png',
  'Diamond Push-Up|bodyweight': '/exercise-images/bodyweight/diamond_push_up.png',
  'Farmer Carry|kettlebell': '/exercise-images/kettlebell/farmer_carry.png',
  'Hammer Curl|dumbbell': '/exercise-images/dumbbell/hammer_curl.png',
  'Goblet Squat|kettlebell': '/exercise-images/kettlebell/goblet_squat__kettlebell.png',
  'Hip Thrust|bodyweight': '/exercise-images/bodyweight/hip_thrust__bodyweight.png',
  'Incline Dumbbell Press|dumbbell': '/exercise-images/dumbbell/incline_dumbbell_press.png',
  'Inchworm|bodyweight': '/exercise-images/bodyweight/inchworm.png',
  'Snatch|kettlebell': '/exercise-images/kettlebell/snatch.png',
  'Lateral Raise|dumbbell': '/exercise-images/dumbbell/lateral_raise.png',
  'Mountain Climber|bodyweight': '/exercise-images/bodyweight/mountain_climber.png',
  'Romanian Deadlift|kettlebell': '/exercise-images/kettlebell/romanian_deadlift__kettlebell.png',
  // Batch 2 + 3 additions:
  'Reverse Lunge|bodyweight': '/exercise-images/bodyweight/reverse_lunge__bodyweight.png',
  'Bent-Over Row|dumbbell': '/exercise-images/dumbbell/bent_over_row.png',
  'Plank|bodyweight': '/exercise-images/bodyweight/plank.png',
  'Side Plank|bodyweight': '/exercise-images/bodyweight/side_plank.png',
  'Upright Row|dumbbell': '/exercise-images/dumbbell/upright_row__dumbbell.png',
  'High Pull|kettlebell': '/exercise-images/kettlebell/high_pull.png',
  'Triceps Extension|dumbbell': '/exercise-images/dumbbell/triceps_extension__dumbbell.png',
  'Bodyweight Squat|bodyweight': '/exercise-images/bodyweight/bodyweight_squat.png',
  'Dumbbell Bench Press|dumbbell': '/exercise-images/dumbbell/dumbbell_bench_press.png',
  'V-Up|bodyweight': '/exercise-images/bodyweight/v_up.png',
  'Lateral Lunge|dumbbell': '/exercise-images/dumbbell/lateral_lunge__dumbbell.png',
  'Thruster|kettlebell': '/exercise-images/kettlebell/thruster__kettlebell.png',
  'Jumping Jacks|bodyweight': '/exercise-images/bodyweight/jumping_jacks.png',
  'Renegade Row|dumbbell': '/exercise-images/dumbbell/renegade_row__dumbbell.png',
  'Sumo Deadlift|kettlebell': '/exercise-images/kettlebell/sumo_deadlift.png',
  'Dumbbell Seated Shoulder Press|dumbbell': '/exercise-images/dumbbell/dumbbell_seated_shoulder_press.png',
  'Glute Bridge|bodyweight': '/exercise-images/bodyweight/glute_bridge__bodyweight.png',
  'Step-Up|dumbbell': '/exercise-images/dumbbell/step_up__dumbbell.png',
  'Kettlebell Halo|kettlebell': '/exercise-images/kettlebell/kettlebell_halo.png',
  'Plank Shoulder Tap|bodyweight': '/exercise-images/bodyweight/plank_shoulder_tap.png',
  'KB Clean and Press|kettlebell': '/exercise-images/kettlebell/kb_clean_and_press.png',
  'Biceps Curl|dumbbell': '/exercise-images/dumbbell/biceps_curl__dumbbell.png',
  'Dumbbell Romanian Deadlift|dumbbell': '/exercise-images/dumbbell/dumbbell_romanian_deadlift.png',
  'Donkey Kick|bodyweight': '/exercise-images/bodyweight/donkey_kick.png',
  'Kettlebell Swing|kettlebell': '/exercise-images/kettlebell/kettlebell_swing.png',
  'Forearm Plank|bodyweight': '/exercise-images/bodyweight/forearm_plank.png',
  'Windmill|kettlebell': '/exercise-images/kettlebell/windmill.png',
  // Batch 4 + 5 additions (individually cropped, not grid-sliced):
  'One-Arm Swing|kettlebell': '/exercise-images/kettlebell/one_arm_swing.png',
  'Turkish Get-Up|kettlebell': '/exercise-images/kettlebell/turkish_get_up__kettlebell.png',
  'Two-Hand Swing|kettlebell': '/exercise-images/kettlebell/two_hand_swing.png',
  'Clean and Press|dumbbell': '/exercise-images/dumbbell/clean_and_press.png',
  'Concentration Curl|dumbbell': '/exercise-images/dumbbell/concentration_curl.png',
  'Reverse Fly|dumbbell': '/exercise-images/dumbbell/reverse_fly.png',
  'Shrugs|dumbbell': '/exercise-images/dumbbell/shrugs.png',
  'Skull Crusher|dumbbell': '/exercise-images/dumbbell/skull_crusher.png',
  'Dumbbell Snatch|dumbbell': '/exercise-images/dumbbell/dumbbell_snatch.png',
  'Dumbbell Dead Bug Hold|dumbbell': '/exercise-images/dumbbell/dumbbell_dead_bug_hold.png',
  // Batch 50 additions:
  // Batch 98 additions:
  'Oblique Hip Dip|bodyweight': '/exercise-images/bodyweight/oblique_hip_dip.png',
  'V-Sit Twist|bodyweight': '/exercise-images/bodyweight/v_sit_twist.png',
  'Jumping Switch Kick|bodyweight': '/exercise-images/bodyweight/jumping_switch_kick.png',
  'Push-Up Jack|bodyweight': '/exercise-images/bodyweight/push_up_jack.png',
  'Side-to-Side Push-Up|bodyweight': '/exercise-images/bodyweight/side_to_side_push_up.png',
  'Explosive Push-Up|bodyweight': '/exercise-images/bodyweight/explosive_push_up.png',
  'Push-Up to Knee Tuck|bodyweight': '/exercise-images/bodyweight/push_up_to_knee_tuck.png',
  'Frog Jump|bodyweight': '/exercise-images/bodyweight/frog_jump.png',
  'Squat Reach Jump|bodyweight': '/exercise-images/bodyweight/squat_reach_jump.png',
  'Diamond Hop|bodyweight': '/exercise-images/bodyweight/diamond_hop.png',
  'Single-Leg Push-Up|bodyweight': '/exercise-images/bodyweight/single_leg_push_up.png',
  'Single-Leg Pike Push-Up|bodyweight': '/exercise-images/bodyweight/single_leg_pike_push_up.png',
  // Batch 97 additions:
  'Knee Hug Stretch|bodyweight': '/exercise-images/bodyweight/knee_hug_stretch.png',
  'Cross Jack|bodyweight': '/exercise-images/bodyweight/cross_jack.png',
  'Standing Oblique Crunch|bodyweight': '/exercise-images/bodyweight/standing_oblique_crunch.png',
  'Seated Twist|bodyweight': '/exercise-images/bodyweight/seated_twist.png',
  'Seated Core Hold|bodyweight': '/exercise-images/bodyweight/seated_core_hold.png',
  'In-and-Out Crunch|bodyweight': '/exercise-images/bodyweight/in_and_out_crunch.png',
  'Seated Knee Tuck|bodyweight': '/exercise-images/bodyweight/seated_knee_tuck.png',
  'Pogo Hop|bodyweight': '/exercise-images/bodyweight/pogo_hop.png',
  'Front Kick|bodyweight': '/exercise-images/bodyweight/front_kick.png',
  'Kick and Step Back|bodyweight': '/exercise-images/bodyweight/kick_and_step_back.png',
  'Kickstand Floor Touch|bodyweight': '/exercise-images/bodyweight/kickstand_floor_touch.png',
  'Twisting High Knees|bodyweight': '/exercise-images/bodyweight/twisting_high_knees.png',
  // Batch 96 additions:
  'Dumbbell Man Maker to Overhead Carry|dumbbell': '/exercise-images/dumbbell/dumbbell_man_maker_to_overhead_carry.png',
  'Double KB Overhead Carry Complex|kettlebell': '/exercise-images/kettlebell/double_kb_overhead_carry_complex.png',
  'Double KB Overhead March|kettlebell': '/exercise-images/kettlebell/double_kb_overhead_march.png',
  'Heavy Double KB Farmer Carry|kettlebell': '/exercise-images/kettlebell/heavy_double_kb_farmer_carry.png',
  'Heavy Double KB Rack Carry|kettlebell': '/exercise-images/kettlebell/heavy_double_kb_rack_carry.png',
  'Heavy KB Front Rack Carry|kettlebell': '/exercise-images/kettlebell/heavy_kb_front_rack_carry.png',
  'Heavy KB Suitcase Carry|kettlebell': '/exercise-images/kettlebell/heavy_kb_suitcase_carry.png',
  'KB Bottom-Up Walking Carry|kettlebell': '/exercise-images/kettlebell/kb_bottom_up_walking_carry.png',
  // Batch 95 additions:
  'Dumbbell Offset Farmer Carry|dumbbell': '/exercise-images/dumbbell/dumbbell_offset_farmer_carry.png',
  'Double KB Farmer Carry|kettlebell': '/exercise-images/kettlebell/double_kb_farmer_carry.png',
  'Double KB Overhead Carry|kettlebell': '/exercise-images/kettlebell/double_kb_overhead_carry.png',
  'Double KB Rack Carry|kettlebell': '/exercise-images/kettlebell/double_kb_rack_carry.png',
  'Double KB Rack March|kettlebell': '/exercise-images/kettlebell/double_kb_rack_march.png',
  'Double KB Suitcase Carry|kettlebell': '/exercise-images/kettlebell/double_kb_suitcase_carry.png',
  'KB Bottom-Up Overhead Carry|kettlebell': '/exercise-images/kettlebell/kb_bottom_up_overhead_carry.png',
  'KB Offset Farmer Carry|kettlebell': '/exercise-images/kettlebell/kb_offset_farmer_carry.png',
  'KB Rack-to-Overhead Carry|kettlebell': '/exercise-images/kettlebell/kb_rack_to_overhead_carry.png',
  'KB Snatch Overhead Carry|kettlebell': '/exercise-images/kettlebell/kb_snatch_overhead_carry.png',
  // Batch 94 additions:
  'Bodyweight Movement Master Flow|bodyweight': '/exercise-images/bodyweight/bodyweight_movement_master_flow.png',
  'Dragon Flag Progression|bodyweight': '/exercise-images/bodyweight/dragon_flag_progression.png',
  'Mobility Boss Flow|bodyweight': '/exercise-images/bodyweight/mobility_boss_flow.png',
  'Planche Lean|bodyweight': '/exercise-images/bodyweight/planche_lean.png',
  'WODXP Bodyweight Master Flow|bodyweight': '/exercise-images/bodyweight/wodxp_bodyweight_master_flow.png',
  'Dumbbell Strength Master Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_strength_master_complex.png',
  'Dumbbell WODXP Master Flow|dumbbell': '/exercise-images/dumbbell/dumbbell_wodxp_master_flow.png',
  'Double KB Front Rack Hold|kettlebell': '/exercise-images/kettlebell/double_kb_front_rack_hold.png',
  'Double KB Overhead Hold|kettlebell': '/exercise-images/kettlebell/double_kb_overhead_hold.png',
  'KB Master Complex|kettlebell': '/exercise-images/kettlebell/kb_master_complex.png',
  // Batch 93 additions:
  'Advanced Ground Movement Flow|bodyweight': '/exercise-images/bodyweight/advanced_ground_movement_flow.png',
  'Bodyweight Conditioning Master Complex|bodyweight': '/exercise-images/bodyweight/bodyweight_conditioning_master_complex.png',
  'WODXP Mobility Master Flow|bodyweight': '/exercise-images/bodyweight/wodxp_mobility_master_flow.png',
  'Dumbbell Conditioning Master Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_conditioning_master_complex.png',
  'Dumbbell Devil Press Man Maker Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_devil_press_man_maker_complex.png',
  'Dumbbell Full-Body Power Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_full_body_power_complex.png',
  'Dumbbell Turkish Get-Up Master Flow|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_master_flow.png',
  'Double KB Clean-Jerk-Lunge Complex|kettlebell': '/exercise-images/kettlebell/double_kb_clean_jerk_lunge_complex.png',
  'Double KB Clean-Squat-Press Complex|kettlebell': '/exercise-images/kettlebell/double_kb_clean_squat_press_complex.png',
  'Double KB Full-Body Flow|kettlebell': '/exercise-images/kettlebell/double_kb_full_body_flow.png',
  // Batch 92 additions:
  'Burpee Tuck Broad Jump Complex|bodyweight': '/exercise-images/bodyweight/burpee_tuck_broad_jump_complex.png',
  'Cossack-Hip Airplane-Lunge Complex|bodyweight': '/exercise-images/bodyweight/cossack_hip_airplane_lunge_complex.png',
  'Full-Body Plyometric Flow|bodyweight': '/exercise-images/bodyweight/full_body_plyometric_flow.png',
  'Dumbbell Clean-Jerk-Lunge Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_jerk_lunge_complex.png',
  'Dumbbell Double Snatch Walking Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_double_snatch_walking_lunge.png',
  'Dumbbell Overhead Mobility Flow|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_mobility_flow.png',
  'Dumbbell Snatch-Squat-Lunge Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_snatch_squat_lunge_complex.png',
  'Double KB Long Cycle Complex|kettlebell': '/exercise-images/kettlebell/double_kb_long_cycle_complex.png',
  'Double KB Thruster to Reverse Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_thruster_to_reverse_lunge.png',
  'KB Snatch-Windmill-Get-Up Complex|kettlebell': '/exercise-images/kettlebell/kb_snatch_windmill_get_up_complex.png',
  // Batch 91 additions:
  'Advanced Hip Flow without Hands|bodyweight': '/exercise-images/bodyweight/advanced_hip_flow_without_hands.png',
  'Burpee 180 Broad Jump Complex|bodyweight': '/exercise-images/bodyweight/burpee_180_broad_jump_complex.png',
  'Full-Body Mobility Complex|bodyweight': '/exercise-images/bodyweight/full_body_mobility_complex.png',
  'Jumping Lunge Burpee Tuck Complex|bodyweight': '/exercise-images/bodyweight/jumping_lunge_burpee_tuck_complex.png',
  'Dumbbell Clean-Thruster-Lunge Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_thruster_lunge_complex.png',
  'Dumbbell Get-Up Windmill Lunge Flow|dumbbell': '/exercise-images/dumbbell/dumbbell_get_up_windmill_lunge_flow.png',
  'Dumbbell Man Maker Thruster Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_man_maker_thruster_complex.png',
  'Double KB Clean-Jerk-Squat Complex|kettlebell': '/exercise-images/kettlebell/double_kb_clean_jerk_squat_complex.png',
  'Double KB Snatch Walking Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_snatch_walking_lunge.png',
  'KB Bottom-Up Turkish Get-Up|kettlebell': '/exercise-images/kettlebell/kb_bottom_up_turkish_get_up.png',
  // Batch 90 additions:
  'Burpee Tuck Jump Mountain Climber Complex|bodyweight': '/exercise-images/bodyweight/burpee_tuck_jump_mountain_climber_complex.png',
  'Ground-to-Standing Flow|bodyweight': '/exercise-images/bodyweight/ground_to_standing_flow.png',
  'Skater Jump Broad Jump Complex|bodyweight': '/exercise-images/bodyweight/skater_jump_broad_jump_complex.png',
  'Dumbbell Clean Overhead Walking Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_overhead_walking_lunge.png',
  'Dumbbell Renegade Row Devil Press|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_devil_press.png',
  'Dumbbell Snatch-Squat-Press Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_snatch_squat_press_complex.png',
  'Double KB Jerk|kettlebell': '/exercise-images/kettlebell/double_kb_jerk.png',
  'Double KB Overhead Walking Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_overhead_walking_lunge.png',
  'Double KB Plank Row Complex|kettlebell': '/exercise-images/kettlebell/double_kb_plank_row_complex.png',
  'KB Turkish Get-Up Complex|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_up_complex.png',
  // Batch 89 additions:
  'Cossack to Ground Flow|bodyweight': '/exercise-images/bodyweight/cossack_to_ground_flow.png',
  'Double KB Clean Walking Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_clean_walking_lunge.png',
  'Double KB Snatch to Squat|kettlebell': '/exercise-images/kettlebell/double_kb_snatch_to_squat.png',
  'Dumbbell Clean-Jerk-Squat Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_jerk_squat_complex.png',
  'Dumbbell Devil Press Reverse Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_devil_press_reverse_lunge.png',
  'Dumbbell Turkish Get-Up Press Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_press_complex.png',
  'Hip Airplane to Shin Box|bodyweight': '/exercise-images/bodyweight/hip_airplane_to_shin_box.png',
  'Jumping Lunge Tuck Jump Complex|bodyweight': '/exercise-images/bodyweight/jumping_lunge_tuck_jump_complex.png',
  'KB Windmill to Overhead Squat|kettlebell': '/exercise-images/kettlebell/kb_windmill_to_overhead_squat.png',
  'One-Arm Push-Up Progression|bodyweight': '/exercise-images/bodyweight/one_arm_push_up_progression.png',
  // Batch 88 additions:
  'Bear Crawl Tuck Jump Complex|bodyweight': '/exercise-images/bodyweight/bear_crawl_tuck_jump_complex.png',
  'Burpee + Tuck + 180 Complex|bodyweight': '/exercise-images/bodyweight/burpee_tuck_180_complex.png',
  'Double KB Long Cycle|kettlebell': '/exercise-images/kettlebell/double_kb_long_cycle.png',
  'Dumbbell Devil Press Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_devil_press_complex.png',
  'Dumbbell Renegade Row Thruster|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_thruster.png',
  'Dumbbell Snatch Overhead Walking Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_snatch_overhead_walking_lunge.png',
  'Dumbbell Windmill Overhead Squat Flow|dumbbell': '/exercise-images/dumbbell/dumbbell_windmill_overhead_squat_flow.png',
  'Full Hip Mobility Flow|bodyweight': '/exercise-images/bodyweight/full_hip_mobility_flow.png',
  'KB Turkish Get-Up to Overhead Lunge|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_up_to_overhead_lunge.png',
  'Burpee Broad Jump Lateral Shuffle|bodyweight': '/exercise-images/bodyweight/burpee_broad_jump_lateral_shuffle.png',
  // Batch 87 additions:
  'Deep Squat Ground Transition|bodyweight': '/exercise-images/bodyweight/deep_squat_ground_transition.png',
  'Dumbbell Man Maker to Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_man_maker_to_lunge.png',
  'Dumbbell Overhead Bulgarian Split Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_bulgarian_split_squat.png',
  'Dumbbell Squat Clean Thruster|dumbbell': '/exercise-images/dumbbell/dumbbell_squat_clean_thruster.png',
  'Dumbbell Turkish Get-Up with Overhead Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_with_overhead_lunge.png',
  'Hip Airplane Lunge Flow|bodyweight': '/exercise-images/bodyweight/hip_airplane_lunge_flow.png',
  'Jumping Lunge Mountain Climber Complex|bodyweight': '/exercise-images/bodyweight/jumping_lunge_mountain_climber_complex.png',
  'KB Snatch Turkish Get-Down|kettlebell': '/exercise-images/kettlebell/kb_snatch_turkish_get_down.png',
  'Advanced Crab Flow|bodyweight': '/exercise-images/bodyweight/advanced_crab_flow.png',
  'Double KB Front Squat Thruster|kettlebell': '/exercise-images/kettlebell/double_kb_front_squat_thruster.png',
  // Batch 86 additions:
  'Dumbbell Devil Press to Thruster|dumbbell': '/exercise-images/dumbbell/dumbbell_devil_press_to_thruster.png',
  'Dumbbell Front Rack Walking Lunge to Press|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_walking_lunge_to_press.png',
  'Dumbbell Overhead Cossack Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_cossack_complex.png',
  'Dumbbell Renegade Row to Burpee|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_to_burpee.png',
  'Ground Flow to Standing Balance|bodyweight': '/exercise-images/bodyweight/ground_flow_to_standing_balance.png',
  'KB Bottom-Up Windmill|kettlebell': '/exercise-images/kettlebell/kb_bottom_up_windmill.png',
  'Skater Jump Burpee Complex|bodyweight': '/exercise-images/bodyweight/skater_jump_burpee_complex.png',
  'Burpee Broad Jump Tuck Complex|bodyweight': '/exercise-images/bodyweight/burpee_broad_jump_tuck_complex.png',
  'Double KB Bulgarian Split Squat|kettlebell': '/exercise-images/kettlebell/double_kb_bulgarian_split_squat.png',
  'Double KB Clean Thruster|kettlebell': '/exercise-images/kettlebell/double_kb_clean_thruster.png',
  // Batch 85 additions:
  'Dumbbell Renegade Row Push-Up Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_push_up_complex.png',
  'Hip Airplane to Deep Squat|bodyweight': '/exercise-images/bodyweight/hip_airplane_to_deep_squat.png',
  'KB Turkish Get-Up to Windmill|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_up_to_windmill.png',
  'Shin Box to Cossack Flow|bodyweight': '/exercise-images/bodyweight/shin_box_to_cossack_flow.png',
  'Advanced Cossack Rotation|bodyweight': '/exercise-images/bodyweight/advanced_cossack_rotation.png',
  'Burpee + Tuck + Lateral Jump|bodyweight': '/exercise-images/bodyweight/burpee_tuck_lateral_jump.png',
  'Double KB Front Rack Walking Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_front_rack_walking_lunge.png',
  'Double KB Push Jerk|kettlebell': '/exercise-images/kettlebell/double_kb_push_jerk.png',
  'Double KB Renegade Row Push-Up|kettlebell': '/exercise-images/kettlebell/double_kb_renegade_row_push_up.png',
  // Batch 84 additions:
  'Cossack to Hip Airplane Flow|bodyweight': '/exercise-images/bodyweight/cossack_to_hip_airplane_flow.png',
  'Dumbbell Double Snatch to Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_double_snatch_to_squat.png',
  'Dumbbell Overhead Walking Lunge Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_walking_lunge_complex.png',
  'Ground Flow Rotation|bodyweight': '/exercise-images/bodyweight/ground_flow_rotation.png',
  'Jumping Lunge Burpee Complex|bodyweight': '/exercise-images/bodyweight/jumping_lunge_burpee_complex_v2.png',
  'KB Snatch to Windmill|kettlebell': '/exercise-images/kettlebell/kb_snatch_to_windmill.png',
  'Bear Crawl + Burpee + Broad Jump|bodyweight': '/exercise-images/bodyweight/bear_crawl_burpee_broad_jump.png',
  'Burpee 180 + Tuck Jump|bodyweight': '/exercise-images/bodyweight/burpee_180_tuck_jump.png',
  'Double KB Overhead Reverse Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_overhead_reverse_lunge.png',
  'Dumbbell Clean and Push Jerk|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_and_push_jerk.png',
  // Batch 81 additions:
  'Advanced Mobility Flow|bodyweight': '/exercise-images/bodyweight/advanced_mobility_flow.png',
  'Dumbbell Clean and Jerk Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_and_jerk_complex.png',
  'Dumbbell Turkish Get-Up Flow|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_flow.png',
  'Dumbbell Clean Walking Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_walking_lunge.png',
  'Dumbbell Turkish Get-Up Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_complex.png',
  'Full-Body Ground Flow|bodyweight': '/exercise-images/bodyweight/full_body_ground_flow.png',
  'Hip Mobility Master Flow|bodyweight': '/exercise-images/bodyweight/hip_mobility_master_flow.png',
  'Burpee Tuck Jump Broad Jump|bodyweight': '/exercise-images/bodyweight/burpee_tuck_jump_broad_jump.png',
  'Double KB Clean Front Squat|kettlebell': '/exercise-images/kettlebell/double_kb_clean_front_squat.png',
  'Double KB Snatch|kettlebell': '/exercise-images/kettlebell/double_kb_snatch.png',
  // Batch 80 additions:
  'Broad Jump + Burpee + High Knees|bodyweight': '/exercise-images/bodyweight/broad_jump_burpee_high_knees.png',
  'Double KB Front Squat to Press|kettlebell': '/exercise-images/kettlebell/double_kb_front_squat_to_press.png',
  'Dumbbell Snatch to Overhead Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_snatch_to_overhead_squat.png',
  'Tuck Jump Burpee Complex|bodyweight': '/exercise-images/bodyweight/tuck_jump_burpee_complex.png',
  'Double KB Snatch Preparation|kettlebell': '/exercise-images/kettlebell/double_kb_snatch_preparation.png',
  'Dumbbell Renegade Row Burpee|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_burpee.png',
  'Jumping Lunge + Skater Jump Complex|bodyweight': '/exercise-images/bodyweight/jumping_lunge_skater_jump_complex.png',
  'Dumbbell Man Maker Lite|dumbbell': '/exercise-images/dumbbell/dumbbell_man_maker_lite.png',
  'KB Turkish Get-Up Flow|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_up_flow.png',
  'Burpee + Tuck Jump + Mountain Climbers|bodyweight': '/exercise-images/bodyweight/burpee_tuck_jump_mountain_climbers.png',
  // Batch 79 additions:
  'Crab Reach to Cossack|bodyweight': '/exercise-images/bodyweight/crab_reach_to_cossack.png',
  'Double KB Swing|kettlebell': '/exercise-images/kettlebell/double_kb_swing.png',
  'Dumbbell Windmill to Overhead Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_windmill_to_overhead_squat.png',
  'Burpee + Lateral Jump|bodyweight': '/exercise-images/bodyweight/burpee_lateral_jump.png',
  'Double KB Clean Reverse Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_clean_reverse_lunge.png',
  'Dumbbell Push-Up Row to Rotation|dumbbell': '/exercise-images/dumbbell/dumbbell_push_up_row_to_rotation.png',
  'Cossack Squat to Single-Leg Balance|bodyweight': '/exercise-images/bodyweight/cossack_squat_to_single_leg_balance.png',
  'Dumbbell Overhead Reverse Lunge to Knee Drive|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_reverse_lunge_to_knee_drive.png',
  'Jumping Lunge + Burpee Complex|bodyweight': '/exercise-images/bodyweight/jumping_lunge_burpee_complex.png',
  'KB Bottom-Up Turkish Get-Up Partial|kettlebell': '/exercise-images/kettlebell/kb_bottom_up_turkish_get_up_partial.png',
  // Batch 78 additions:
  'Cossack to Lunge Flow|bodyweight': '/exercise-images/bodyweight/cossack_to_lunge_flow.png',
  'Double KB Thruster|kettlebell': '/exercise-images/kettlebell/double_kb_thruster.png',
  'Dumbbell Devil Press to Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_devil_press_to_lunge.png',
  'Bear Crawl to Broad Jump|bodyweight': '/exercise-images/bodyweight/bear_crawl_to_broad_jump.png',
  'Double KB Front Rack Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_front_rack_lunge.png',
  'Dumbbell Turkish Get-Up to Windmill|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_to_windmill.png',
  'Burpee + Tuck + 180|bodyweight': '/exercise-images/bodyweight/burpee_tuck_180.png',
  'KB Windmill to Press|kettlebell': '/exercise-images/kettlebell/kb_windmill_to_press.png',
  'Dumbbell Front Rack Step-Up to Knee Drive|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_step_up_to_knee_drive.png',
  'Deep Squat to Hip Airplane|bodyweight': '/exercise-images/bodyweight/deep_squat_to_hip_airplane.png',
  // Batch 77 additions:
  'Deep Squat to Reverse Tabletop|bodyweight': '/exercise-images/bodyweight/deep_squat_to_reverse_tabletop.png',
  'Double KB Clean to Squat|kettlebell': '/exercise-images/kettlebell/double_kb_clean_to_squat.png',
  'Dumbbell Clean-Squat-Press|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_squat_press.png',
  'Mountain Climber + Jump Squat|bodyweight': '/exercise-images/bodyweight/mountain_climber_jump_squat.png',
  'Double KB Single-Leg RDL|kettlebell': '/exercise-images/kettlebell/double_kb_single_leg_rdl.png',
  'Dumbbell Single-Leg RDL Row to Knee Drive|dumbbell': '/exercise-images/dumbbell/dumbbell_single_leg_rdl_row_to_knee_drive.png',
  'Burpee Broad Jump + Backpedal|bodyweight': '/exercise-images/bodyweight/burpee_broad_jump_backpedal.png',
  'KB Turkish Get-Up with Press|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_up_with_press.png',
  'Hip Airplane to Reverse Lunge|bodyweight': '/exercise-images/bodyweight/hip_airplane_to_reverse_lunge.png',
  'Dumbbell Renegade Row Complex|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_complex.png',
  // Batch 76 additions:
  'Hip Airplane Flow|bodyweight': '/exercise-images/bodyweight/hip_airplane_flow.png',
  'Double KB Renegade Row|kettlebell': '/exercise-images/kettlebell/double_kb_renegade_row.png',
  'Dumbbell Squat Clean|dumbbell': '/exercise-images/dumbbell/dumbbell_squat_clean.png',
  'Skater Jump to Tuck Jump|bodyweight': '/exercise-images/bodyweight/skater_jump_to_tuck_jump.png',
  'Double KB Step-Up|kettlebell': '/exercise-images/kettlebell/double_kb_step_up.png',
  'Dumbbell Overhead Cossack Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_cossack_squat.png',
  'Burpee Tuck Jump Continuous|bodyweight': '/exercise-images/bodyweight/burpee_tuck_jump_continuous.png',
  'Dumbbell Plank Row to Push-Up|dumbbell': '/exercise-images/dumbbell/dumbbell_plank_row_to_push_up.png',
  'Shin Box to Standing without Hands|bodyweight': '/exercise-images/bodyweight/shin_box_to_standing_without_hands.png',
  'Dumbbell Snatch Walking Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_snatch_walking_lunge.png',
  // Batch 75 additions:
  'Kneeling Backbend to Reach|bodyweight': '/exercise-images/bodyweight/kneeling_backbend_to_reach.png',
  'Double KB Push Press|kettlebell': '/exercise-images/kettlebell/double_kb_push_press.png',
  'Dumbbell Overhead Split Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_split_squat.png',
  'Tuck Jump + Mountain Climbers|bodyweight': '/exercise-images/bodyweight/tuck_jump_mountain_climbers.png',
  'Double KB Split Squat|kettlebell': '/exercise-images/kettlebell/double_kb_split_squat.png',
  'Dumbbell Turkish Get-Up with Press|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_with_press.png',
  'Broad Jump + Tuck Jump|bodyweight': '/exercise-images/bodyweight/broad_jump_tuck_jump.png',
  'Heavy KB Turkish Get-Up|kettlebell': '/exercise-images/kettlebell/heavy_kb_turkish_get_up.png',
  'Dumbbell Renegade Row to Knee Drive|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_to_knee_drive.png',
  'Cossack Squat Deep Flow|bodyweight': '/exercise-images/bodyweight/cossack_squat_deep_flow.png',
  // Batch 74 additions:
  'Shin Box Get-Up to Balance|bodyweight': '/exercise-images/bodyweight/shin_box_get_up_to_balance.png',
  'Double KB Gorilla Row|kettlebell': '/exercise-images/kettlebell/double_kb_gorilla_row.png',
  'Dumbbell Clean and Jerk|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_and_jerk.png',
  'Burpee + Jumping Lunge|bodyweight': '/exercise-images/bodyweight/burpee_jumping_lunge.png',
  'Double KB Strict Press|kettlebell': '/exercise-images/kettlebell/double_kb_strict_press.png',
  'Dumbbell Windmill to Press|dumbbell': '/exercise-images/dumbbell/dumbbell_windmill_to_press.png',
  'Deep Squat to Shin Box|bodyweight': '/exercise-images/bodyweight/deep_squat_to_shin_box.png',
  'Double KB Walking Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_walking_lunge.png',
  'Dumbbell Front Rack Bulgarian Split Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_bulgarian_split_squat.png',
  'Dumbbell Bear Crawl Row|dumbbell': '/exercise-images/dumbbell/dumbbell_bear_crawl_row.png',
  // Batch 73 additions:
  'Bear Crawl Burpee Combination|bodyweight': '/exercise-images/bodyweight/bear_crawl_burpee_combination.png',
  'Cossack Squat to Hip Airplane|bodyweight': '/exercise-images/bodyweight/cossack_squat_to_hip_airplane.png',
  'Inchworm to Deep Lunge Flow|bodyweight': '/exercise-images/bodyweight/inchworm_to_deep_lunge_flow.png',
  'Double KB Clean|kettlebell': '/exercise-images/kettlebell/double_kb_clean.png',
  'Double KB Reverse Lunge|kettlebell': '/exercise-images/kettlebell/double_kb_reverse_lunge.png',
  'KB Overhead Windmill|kettlebell': '/exercise-images/kettlebell/kb_overhead_windmill.png',
  'Dumbbell Bulgarian Split Squat to Curl|dumbbell': '/exercise-images/dumbbell/dumbbell_bulgarian_split_squat_to_curl.png',
  'Dumbbell Overhead Step-Up|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_step_up.png',
  'Dumbbell Push Jerk|dumbbell': '/exercise-images/dumbbell/dumbbell_push_jerk.png',
  'Dumbbell Renegade Row to Rotation|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_to_rotation.png',
  // Batch 72 additions:
  'Burpee + 180 Jump|bodyweight': '/exercise-images/bodyweight/burpee_180_jump.png',
  'Deep Squat to Crab Transition|bodyweight': '/exercise-images/bodyweight/deep_squat_to_crab_transition.png',
  'Double KB Bent-Over Row|kettlebell': '/exercise-images/kettlebell/double_kb_bent_over_row.png',
  'Double KB Deadlift High Pull|kettlebell': '/exercise-images/kettlebell/double_kb_deadlift_high_pull.png',
  'Double KB Front Squat|kettlebell': '/exercise-images/kettlebell/double_kb_front_squat.png',
  'Dumbbell Clean Reverse Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_reverse_lunge.png',
  'Dumbbell Hang Snatch|dumbbell': '/exercise-images/dumbbell/dumbbell_hang_snatch.png',
  'Dumbbell Push-Up Renegade Row|dumbbell': '/exercise-images/dumbbell/dumbbell_push_up_renegade_row.png',
  'Dumbbell Turkish Get-Up to Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_to_lunge.png',
  'Skater Jump + Burpee|bodyweight': '/exercise-images/bodyweight/skater_jump_burpee.png',
  // Batch 71 additions:
  'Burpee + Broad Jump Continuous|bodyweight': '/exercise-images/bodyweight/burpee_broad_jump_continuous.png',
  'Cossack Squat with Overhead Reach|bodyweight': '/exercise-images/bodyweight/cossack_squat_with_overhead_reach.png',
  'Double KB Goblet Squat|kettlebell': '/exercise-images/kettlebell/double_kb_goblet_squat.png',
  'Double KB Romanian Deadlift|kettlebell': '/exercise-images/kettlebell/double_kb_romanian_deadlift.png',
  'Dumbbell Clean Front Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_front_squat.png',
  'Dumbbell Double Snatch|dumbbell': '/exercise-images/dumbbell/dumbbell_double_snatch.png',
  'Dumbbell Overhead Walking Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_walking_lunge.png',
  'Hip Airplane to Cossack Transition|bodyweight': '/exercise-images/bodyweight/hip_airplane_to_cossack_transition.png',
  'Jumping Lunge + Tuck Jump|bodyweight': '/exercise-images/bodyweight/jumping_lunge_tuck_jump.png',
  // Batch 70 additions:
  'Bear Crawl + Mountain Climbers|bodyweight': '/exercise-images/bodyweight/bear_crawl_mountain_climbers.png',
  'Burpee + Tuck Jump + Squat|bodyweight': '/exercise-images/bodyweight/burpee_tuck_jump_squat.png',
  'Deep Squat Mobility Flow|bodyweight': '/exercise-images/bodyweight/deep_squat_mobility_flow.png',
  "World's Greatest Stretch Advanced Flow|bodyweight": '/exercise-images/bodyweight/worlds_greatest_stretch_advanced_flow.png',
  'Dumbbell Front Rack Squat to Press|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_squat_to_press.png',
  'Dumbbell Snatch to Reverse Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_snatch_to_reverse_lunge.png',
  'Dumbbell Turkish Get-Up with Pause|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_with_pause.png',
  'KB Double Deadlift|kettlebell': '/exercise-images/kettlebell/kb_double_deadlift.png',
  'KB Snatch to Reverse Lunge|kettlebell': '/exercise-images/kettlebell/kb_snatch_to_reverse_lunge.png',
  'KB Turkish Get-Up with Pause|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_up_with_pause.png',
  // Batch 69 additions:
  'Shin Box to Lunge|bodyweight': '/exercise-images/bodyweight/shin_box_to_lunge.png',
  'KB Overhead March|kettlebell': '/exercise-images/kettlebell/kb_overhead_march.png',
  'Broad Jump to Burpee|bodyweight': '/exercise-images/bodyweight/broad_jump_to_burpee.png',
  'Burpee + High Knees|bodyweight': '/exercise-images/bodyweight/burpee_high_knees.png',
  'Cossack to Deep Squat Flow|bodyweight': '/exercise-images/bodyweight/cossack_to_deep_squat_flow.png',
  'Hip Airplane to Side Reach|bodyweight': '/exercise-images/bodyweight/hip_airplane_to_side_reach.png',
  'Dumbbell Single-Leg RDL to Curl|dumbbell': '/exercise-images/dumbbell/dumbbell_single_leg_rdl_to_curl.png',
  'KB Clean to Front Squat|kettlebell': '/exercise-images/kettlebell/kb_clean_to_front_squat.png',
  'KB Single-Leg RDL to Knee Drive|kettlebell': '/exercise-images/kettlebell/kb_single_leg_rdl_to_knee_drive.png',
  'KB Windmill to Side Bend|kettlebell': '/exercise-images/kettlebell/kb_windmill_to_side_bend.png',
  // Batch 68 additions:
  'Deep Squat to Forward Fold|bodyweight': '/exercise-images/bodyweight/deep_squat_to_forward_fold.png',
  'Dumbbell Devil Press Preparation|dumbbell': '/exercise-images/dumbbell/dumbbell_devil_press_preparation.png',
  'Dumbbell Front Rack Lateral Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_lateral_lunge.png',
  'Dumbbell Plank Row|dumbbell': '/exercise-images/dumbbell/dumbbell_plank_row.png',
  'Dumbbell Turkish Get-Up to Kneeling|dumbbell': '/exercise-images/dumbbell/dumbbell_turkish_get_up_to_kneeling.png',
  'KB Front Rack Lateral Lunge|kettlebell': '/exercise-images/kettlebell/kb_front_rack_lateral_lunge.png',
  'KB Half-Kneeling Bottom-Up Press|kettlebell': '/exercise-images/kettlebell/kb_half_kneeling_bottom_up_press.png',
  'KB Single-Arm Bear Crawl Drag|kettlebell': '/exercise-images/kettlebell/kb_single_arm_bear_crawl_drag.png',
  'Mountain Climber to Frogger|bodyweight': '/exercise-images/bodyweight/mountain_climber_to_frogger.png',
  'Tuck Jump to Squat|bodyweight': '/exercise-images/bodyweight/tuck_jump_to_squat.png',
  // Batch 67 additions:
  'Burpee 180|bodyweight': '/exercise-images/bodyweight/burpee_180.png',
  'Cossack Squat to Knee Drive|bodyweight': '/exercise-images/bodyweight/cossack_squat_to_knee_drive.png',
  'Crab Reach Flow|bodyweight': '/exercise-images/bodyweight/crab_reach_flow.png',
  'Dumbbell Clean Thruster|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_thruster.png',
  'Dumbbell Renegade Row to Push-Up|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_to_push_up.png',
  'Dumbbell Reverse Lunge to Press|dumbbell': '/exercise-images/dumbbell/dumbbell_reverse_lunge_to_press.png',
  'KB Clean Thruster|kettlebell': '/exercise-images/kettlebell/kb_clean_thruster.png',
  'KB Lateral Lunge to Row|kettlebell': '/exercise-images/kettlebell/kb_lateral_lunge_to_row.png',
  'KB Seated Press with Legs Straight|kettlebell': '/exercise-images/kettlebell/kb_seated_press_with_legs_straight.png',
  'Skater Jump Continuous|bodyweight': '/exercise-images/bodyweight/skater_jump_continuous.png',
  // Batch 66b additions:
  'Nordic Hamstring Curl|bodyweight': '/exercise-images/bodyweight/nordic_hamstring_curl.png',
  // Batch 66 additions:
  'Bridge Progression|bodyweight': '/exercise-images/bodyweight/bridge_progression.png',
  'Deadlift-Clean-Squat-Press Complex|dumbbell': '/exercise-images/dumbbell/deadlift_clean_squat_press_complex.png',
  'L-Sit|bodyweight': '/exercise-images/bodyweight/l_sit.png',
  'Long Cycle Clean & Jerk|kettlebell': '/exercise-images/kettlebell/long_cycle_clean_jerk.png',
  'Overhead Cossack Squat|kettlebell': '/exercise-images/kettlebell/overhead_cossack_squat.png',
  'Renegade Row + Push-Up|dumbbell': '/exercise-images/dumbbell/renegade_row_push_up.png',
  'Shrimp Squat|bodyweight': '/exercise-images/bodyweight/shrimp_squat.png',
  'Single-Arm Overhead Squat|dumbbell': '/exercise-images/dumbbell/single_arm_overhead_squat.png',
  'Swing-Clean-Squat-Press Complex|kettlebell': '/exercise-images/kettlebell/swing_clean_squat_press_complex.png',
  // Batch 65 additions:
  'Burpee + Tuck Jump|bodyweight': '/exercise-images/bodyweight/burpee_tuck_jump.png',
  'Dumbbell Bear Crawl Drag|dumbbell': '/exercise-images/dumbbell/dumbbell_bear_crawl_drag.png',
  'Dumbbell Clean and Push Press|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_and_push_press.png',
  'Dumbbell Lateral Lunge to Curl|dumbbell': '/exercise-images/dumbbell/dumbbell_lateral_lunge_to_curl.png',
  'Dumbbell Pistol Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_pistol_squat.png',
  'Hip Airplane with Rotation|bodyweight': '/exercise-images/bodyweight/hip_airplane_with_rotation.png',
  'KB Swing Lunge Transition|kettlebell': '/exercise-images/kettlebell/kb_swing_lunge_transition.png',
  'KB Turkish Get-Down|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_down.png',
  'Kettlebell Pistol Squat|kettlebell': '/exercise-images/kettlebell/kettlebell_pistol_squat.png',
  'Squat Jump to Lunge|bodyweight': '/exercise-images/bodyweight/squat_jump_to_lunge.png',
  // Batch 64 additions:
  'Burpee Broad Jump|bodyweight': '/exercise-images/bodyweight/burpee_broad_jump.png',
  'Deep Squat to Cossack|bodyweight': '/exercise-images/bodyweight/deep_squat_to_cossack.png',
  'Dumbbell Overhead Reverse Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_reverse_lunge.png',
  'Dumbbell Renegade Row Alternating|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_alternating.png',
  'Dumbbell Single-Arm Snatch|dumbbell': '/exercise-images/dumbbell/dumbbell_single_arm_snatch.png',
  'Inchworm Push-Up Flow|bodyweight': '/exercise-images/bodyweight/inchworm_push_up_flow.png',
  'KB Overhead Reverse Lunge|kettlebell': '/exercise-images/kettlebell/kb_overhead_reverse_lunge.png',
  'Mountain Climber Sprint|bodyweight': '/exercise-images/bodyweight/mountain_climber_sprint.png',
  'Bear Crawl to Burpee|bodyweight': '/exercise-images/bodyweight/bear_crawl_to_burpee.png',
  'Turkish Get-Up|dumbbell': '/exercise-images/dumbbell/turkish_get_up.png',
  // Batch 63 additions:
  'Burpee Lateral Step|bodyweight': '/exercise-images/bodyweight/burpee_lateral_step.png',
  'Cossack Squat Flow|bodyweight': '/exercise-images/bodyweight/cossack_squat_flow.png',
  'Dumbbell Front Rack Walking Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_walking_lunge.png',
  'Dumbbell Push-Up to Row|dumbbell': '/exercise-images/dumbbell/dumbbell_push_up_to_row.png',
  'Dumbbell Windmill Preparation|dumbbell': '/exercise-images/dumbbell/dumbbell_windmill_preparation.png',
  'Hip Airplane to Knee Drive|bodyweight': '/exercise-images/bodyweight/hip_airplane_to_knee_drive.png',
  'KB Clean and Push Press|kettlebell': '/exercise-images/kettlebell/kb_clean_and_push_press.png',
  'KB Rack Carry with March|kettlebell': '/exercise-images/kettlebell/kb_rack_carry_with_march.png',
  'KB Single-Leg RDL to Row|kettlebell': '/exercise-images/kettlebell/kb_single_leg_rdl_to_row.png',
  'KB Windmill Preparation|kettlebell': '/exercise-images/kettlebell/kb_windmill_preparation.png',
  // Batch 62 additions:
  'Crab Reach to Sit-Through|bodyweight': '/exercise-images/bodyweight/crab_reach_to_sit_through.png',
  'Deep Lunge to Hamstring Shift|bodyweight': '/exercise-images/bodyweight/deep_lunge_to_hamstring_shift.png',
  'Dumbbell Clean to Front Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_clean_to_front_squat.png',
  'Dumbbell Half-Kneeling Halo|dumbbell': '/exercise-images/dumbbell/dumbbell_half_kneeling_halo.png',
  'Dumbbell Renegade Row Elevated Feet|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_elevated_feet.png',
  'Dumbbell Single-Leg RDL to Knee Drive|dumbbell': '/exercise-images/dumbbell/dumbbell_single_leg_rdl_to_knee_drive.png',
  'KB Push-Up to Bell Drag|kettlebell': '/exercise-images/kettlebell/kb_push_up_to_bell_drag.png',
  'KB Turkish Get-Up to Kneeling|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_up_to_kneeling.png',
  'Skater Jump + Knee Drive|bodyweight': '/exercise-images/bodyweight/skater_jump_knee_drive.png',
  'Broad Jump + Backpedal|bodyweight': '/exercise-images/bodyweight/broad_jump_backpedal.png',
  // Batch 61 additions:
  'Hip Airplane with Reach|bodyweight': '/exercise-images/bodyweight/hip_airplane_with_reach.png',
  'Jumping Lunge + Squat|bodyweight': '/exercise-images/bodyweight/jumping_lunge_squat.png',
  'KB Front Rack Walking Lunge|kettlebell': '/exercise-images/kettlebell/kb_front_rack_walking_lunge.png',
  'Bear Crawl Shoulder Tap|bodyweight': '/exercise-images/bodyweight/bear_crawl_shoulder_tap.png',
  'Cossack Squat to Stand|bodyweight': '/exercise-images/bodyweight/cossack_squat_to_stand.png',
  'Dumbbell Push-Up to Drag|dumbbell': '/exercise-images/dumbbell/dumbbell_push_up_to_drag.png',
  'Dumbbell Walking Lunge to Curl|dumbbell': '/exercise-images/dumbbell/dumbbell_walking_lunge_to_curl.png',
  'KB Offset Goblet Squat|kettlebell': '/exercise-images/kettlebell/kb_offset_goblet_squat.png',
  'KB Turkish Get-Up to Hip Lift|kettlebell': '/exercise-images/kettlebell/kb_turkish_get_up_to_hip_lift.png',
  'Shin Box Get-Up without Hands|bodyweight': '/exercise-images/bodyweight/shin_box_get_up_without_hands.png',
  // Batch 60 additions:
  'Dumbbell Goblet Cossack Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_goblet_cossack_squat.png',
  'Dumbbell Push-Up on Dumbbells|dumbbell': '/exercise-images/dumbbell/dumbbell_push_up_on_dumbbells.png',
  'Jumping Jack + Mountain Climber|bodyweight': '/exercise-images/bodyweight/jumping_jack_mountain_climber.png',
  'KB Clean to Reverse Lunge|kettlebell': '/exercise-images/kettlebell/kb_clean_to_reverse_lunge.png',
  'KB Double Farmer Carry|kettlebell': '/exercise-images/kettlebell/kb_double_farmer_carry.png',
  "World's Greatest Stretch Flow|bodyweight": '/exercise-images/bodyweight/worlds_greatest_stretch_flow.png',
  'Burpee + Tuck Preparation|bodyweight': '/exercise-images/bodyweight/burpee_tuck_preparation.png',
  'Deep Squat to Rotation Flow|bodyweight': '/exercise-images/bodyweight/deep_squat_to_rotation_flow.png',
  'Dumbbell Single-Leg RDL to Row|dumbbell': '/exercise-images/dumbbell/dumbbell_single_leg_rdl_to_row.png',
  'KB Snatch Preparation|kettlebell': '/exercise-images/kettlebell/kb_snatch_preparation.png',
  // Batch 59 additions:
  'Dumbbell Front Rack Step-Up|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_step_up.png',
  'Dumbbell Plank Pull-Through|dumbbell': '/exercise-images/dumbbell/dumbbell_plank_pull_through.png',
  'KB Front Rack Split Squat|kettlebell': '/exercise-images/kettlebell/kb_front_rack_split_squat.png',
  'KB Plank Pull-Through|kettlebell': '/exercise-images/kettlebell/kb_plank_pull_through.png',
  'KB Swing to Squat|kettlebell': '/exercise-images/kettlebell/kb_swing_to_squat.png',
  'Mountain Climber Cross-Body|bodyweight': '/exercise-images/bodyweight/mountain_climber_cross_body.png',
  'Squat Jump + Step Back|bodyweight': '/exercise-images/bodyweight/squat_jump_step_back.png',
  'Burpee + Squat|bodyweight': '/exercise-images/bodyweight/burpee_squat.png',
  'Cossack Squat with Reach|bodyweight': '/exercise-images/bodyweight/cossack_squat_with_reach.png',
  "Dumbbell Waiter's Carry|dumbbell": '/exercise-images/dumbbell/dumbbell_waiters_carry.png',
  // Batch 58 additions:
  'Dumbbell Renegade Row Elevated|dumbbell': '/exercise-images/dumbbell/dumbbell_renegade_row_elevated.png',
  'Dumbbell Sit-Up Hold|dumbbell': '/exercise-images/dumbbell/dumbbell_sit_up_hold.png',
  'KB Bear-Hug Carry|kettlebell': '/exercise-images/kettlebell/kb_bear_hug_carry.png',
  'KB Goblet Curtsy Lunge|kettlebell': '/exercise-images/kettlebell/kb_goblet_curtsy_lunge.png',
  'KB Sit-Up Hold|kettlebell': '/exercise-images/kettlebell/kb_sit_up_hold.png',
  'Kneeling Backbend Preparation|bodyweight': '/exercise-images/bodyweight/kneeling_backbend_preparation.png',
  'Pancake Reach|bodyweight': '/exercise-images/bodyweight/pancake_reach.png',
  'Skater Jump to Balance|bodyweight': '/exercise-images/bodyweight/skater_jump_to_balance.png',
  'Deep Squat to Stand|bodyweight': '/exercise-images/bodyweight/deep_squat_to_stand.png',
  'Dumbbell Alternating Floor Press|dumbbell': '/exercise-images/dumbbell/dumbbell_alternating_floor_press.png',
  // Batch 57 additions:
  'Z-Press|dumbbell': '/exercise-images/dumbbell/z_press.png',
  'Bear Crawl Forward and Back|bodyweight': '/exercise-images/bodyweight/bear_crawl_forward_and_back.png',
  'Crab Reach Rotation|bodyweight': '/exercise-images/bodyweight/crab_reach_rotation.png',
  'Dumbbell Neutral-Grip Press|dumbbell': '/exercise-images/dumbbell/dumbbell_neutral_grip_press.png',
  'Dumbbell Overhead March|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_march.png',
  'Dumbbell Rear Delt Row|dumbbell': '/exercise-images/dumbbell/dumbbell_rear_delt_row.png',
  'KB Half-Kneeling Windmill|kettlebell': '/exercise-images/kettlebell/kb_half_kneeling_windmill.png',
  'KB Renegade Row Elevated|kettlebell': '/exercise-images/kettlebell/kb_renegade_row_elevated.png',
  'Burpee + Knee Drive|bodyweight': '/exercise-images/bodyweight/burpee_knee_drive.png',
  'Dumbbell Front Rack Reverse Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_reverse_lunge.png',
  // Batch 56 additions:
  'Kettlebell Burpee + Deadlift|kettlebell': '/exercise-images/kettlebell/kettlebell_burpee_deadlift.png',
  'Light Kettlebell Windmill|kettlebell': '/exercise-images/kettlebell/light_kettlebell_windmill.png',
  'Renegade Row|kettlebell': '/exercise-images/kettlebell/renegade_row.png',
  'Single-Arm Floor Press + Bridge|dumbbell': '/exercise-images/dumbbell/single_arm_floor_press_bridge.png',
  'Single-Leg RDL + Row|kettlebell': '/exercise-images/kettlebell/single_leg_rdl_row.png',
  'Step-Up + Press|dumbbell': '/exercise-images/dumbbell/step_up_press.png',
  'Sumo Deadlift High Pull|dumbbell': '/exercise-images/dumbbell/sumo_deadlift_high_pull.png',
  'Turkish Get-Up to Hand|dumbbell': '/exercise-images/dumbbell/turkish_get_up_to_hand.png',
  'Wall Handstand Hold|bodyweight': '/exercise-images/bodyweight/wall_handstand_hold.png',
  'Weighted Cossack Squat|dumbbell': '/exercise-images/dumbbell/weighted_cossack_squat.png',
  // Batch 55 additions:
  'Kneeling Backbend|bodyweight': '/exercise-images/bodyweight/kneeling_backbend.png',
  'Pancake Forward Fold|bodyweight': '/exercise-images/bodyweight/pancake_forward_fold.png',
  'Side Lunge Stretch|bodyweight': '/exercise-images/bodyweight/side_lunge_stretch.png',
  'Dumbbell Windmill|dumbbell': '/exercise-images/dumbbell/dumbbell_windmill.png',
  'Get-Up Stability Position|dumbbell': '/exercise-images/dumbbell/get_up_stability_position.png',
  'Hang Clean|dumbbell': '/exercise-images/dumbbell/hang_clean.png',
  'Clean + Push Press|kettlebell': '/exercise-images/kettlebell/clean_push_press.png',
  'Double Kettlebell Clean|kettlebell': '/exercise-images/kettlebell/double_kettlebell_clean.png',
  'Half Snatch|kettlebell': '/exercise-images/kettlebell/half_snatch.png',
  'KB Suitcase Reverse Lunge|kettlebell': '/exercise-images/kettlebell/kb_suitcase_reverse_lunge.png',
  // Batch 54 additions:
  'Fast Mountain Climbers|bodyweight': '/exercise-images/bodyweight/fast_mountain_climbers.png',
  'Hindu Push-Up|bodyweight': '/exercise-images/bodyweight/hindu_push_up.png',
  'Hip Airplane|bodyweight': '/exercise-images/bodyweight/hip_airplane.png',
  'Dumbbell Incline Fly|dumbbell': '/exercise-images/dumbbell/dumbbell_incline_fly.png',
  'Dumbbell Single-Arm Shoulder Press|dumbbell': '/exercise-images/dumbbell/dumbbell_single_arm_shoulder_press.png',
  'Dumbbell Suitcase March|dumbbell': '/exercise-images/dumbbell/dumbbell_suitcase_march.png',
  'Clean + Front Squat + Press|kettlebell': '/exercise-images/kettlebell/clean_front_squat_press.png',
  'Double Clean + Press|kettlebell': '/exercise-images/kettlebell/double_clean_press.png',
  'Double Front-Rack Lunge|kettlebell': '/exercise-images/kettlebell/double_front_rack_lunge.png',
  'Double Strict Press|kettlebell': '/exercise-images/kettlebell/double_strict_press.png',
  // Batch 53 additions:
  'Crow/Frog Stand|bodyweight': '/exercise-images/bodyweight/crow_frog_stand.png',
  'Deep Lunge Reach|bodyweight': '/exercise-images/bodyweight/deep_lunge_reach.png',
  'Burpee + Deadlift|dumbbell': '/exercise-images/dumbbell/burpee_deadlift.png',
  'Dumbbell Burpee|dumbbell': '/exercise-images/dumbbell/dumbbell_burpee.png',
  'Dumbbell Clean|dumbbell': '/exercise-images/dumbbell/dumbbell_clean.png',
  'Bottom-Up Half-Kneeling Hold|kettlebell': '/exercise-images/kettlebell/bottom_up_half_kneeling_hold.png',
  'Clean + Press|kettlebell': '/exercise-images/kettlebell/clean_press.png',
  'Clean to Squat|kettlebell': '/exercise-images/kettlebell/clean_to_squat.png',
  'Double Front Squat|kettlebell': '/exercise-images/kettlebell/double_front_squat.png',
  'Double Kettlebell Swing|kettlebell': '/exercise-images/kettlebell/double_kettlebell_swing.png',
  // Batch 52 additions:
  '180-Degree Squat Jump|bodyweight': '/exercise-images/bodyweight/180_degree_squat_jump.png',
  'Beast to Kick-Through|bodyweight': '/exercise-images/bodyweight/beast_to_kick_through.png',
  'Standing Hip Airplane Preparation|bodyweight': '/exercise-images/bodyweight/standing_hip_airplane_preparation.png',
  'Alternating Dumbbell Clean|dumbbell': '/exercise-images/dumbbell/alternating_dumbbell_clean.png',
  'Alternating Dumbbell Snatch|dumbbell': '/exercise-images/dumbbell/alternating_dumbbell_snatch.png',
  'Dumbbell Chest-Supported Row|dumbbell': '/exercise-images/dumbbell/dumbbell_chest_supported_row.png',
  'Dumbbell Single-Leg Deadlift Supported|dumbbell': '/exercise-images/dumbbell/dumbbell_single_leg_deadlift_supported.png',
  'Alternating Snatch|kettlebell': '/exercise-images/kettlebell/alternating_snatch.png',
  'Bottom-Up Carry|kettlebell': '/exercise-images/kettlebell/bottom_up_carry.png',
  'KB Single-Leg Deadlift Supported|kettlebell': '/exercise-images/kettlebell/kb_single_leg_deadlift_supported.png',
  // Batch 51 additions:
  'Lunge with Rotation|bodyweight': '/exercise-images/bodyweight/lunge_with_rotation.png',
  'Shin Box Rotation|bodyweight': '/exercise-images/bodyweight/shin_box_rotation.png',
  'Jumping Lunges Preparation|bodyweight': '/exercise-images/bodyweight/jumping_lunges_preparation.png',
  'Dumbbell Incline Row|dumbbell': '/exercise-images/dumbbell/dumbbell_incline_row.png',
  'Dumbbell Plank Drag|dumbbell': '/exercise-images/dumbbell/dumbbell_plank_drag.png',
  'Dumbbell Push Press|dumbbell': '/exercise-images/dumbbell/dumbbell_push_press.png',
  'Dumbbell Bear-Hug Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_bear_hug_squat.png',
  'KB Dead Bug Hold|kettlebell': '/exercise-images/kettlebell/kb_dead_bug_hold.png',
  'KB Goblet Cossack Squat|kettlebell': '/exercise-images/kettlebell/kb_goblet_cossack_squat.png',
  'KB Clean to Front Rack|kettlebell': '/exercise-images/kettlebell/kb_clean_to_front_rack.png',
  'KB Goblet Good Morning|kettlebell': '/exercise-images/kettlebell/kb_goblet_good_morning.png',
  'KB Kneeling Press|kettlebell': '/exercise-images/kettlebell/kb_kneeling_press.png',
  'KB Single-Arm Swing|kettlebell': '/exercise-images/kettlebell/kb_single_arm_swing.png',
  'KB Plank Drag|kettlebell': '/exercise-images/kettlebell/kb_plank_drag.png',
  'Knee-to-Wall Ankle Mobility|bodyweight': '/exercise-images/bodyweight/knee_to_wall_ankle_mobility.png',
  'Scorpion Stretch|bodyweight': '/exercise-images/bodyweight/scorpion_stretch.png',
  'Dumbbell Romanian Deadlift to Row|dumbbell': '/exercise-images/dumbbell/dumbbell_romanian_deadlift_to_row.png',
  'Thruster|dumbbell': '/exercise-images/dumbbell/thruster__dumbbell.png',
  'Triceps Kickback|dumbbell': '/exercise-images/dumbbell/triceps_kickback.png',
  'Bear Plank|bodyweight': '/exercise-images/bodyweight/bear_plank.png',
  'Bicycle Crunch|bodyweight': '/exercise-images/bodyweight/bicycle_crunch.png',
  'Butt Kicks|bodyweight': '/exercise-images/bodyweight/butt_kicks.png',
  'High Knees|bodyweight': '/exercise-images/bodyweight/high_knees.png',
  'Hollow-Body Hold|bodyweight': '/exercise-images/bodyweight/hollow_body_hold.png',
  'Leg Raise|bodyweight': '/exercise-images/bodyweight/leg_raise.png',
  'Plank Up-Down|bodyweight': '/exercise-images/bodyweight/plank_up_down.png',
  'Push-Up|bodyweight': '/exercise-images/bodyweight/push_up.png',
  'Squat Jump|bodyweight': '/exercise-images/bodyweight/squat_jump.png',
  // Batch 6 additions — the top-20 highest-visibility gap-fillers
  // (appear in Classic WODs / Level Challenges / Boss Battles):
  'Clean & Jerk|kettlebell': '/exercise-images/kettlebell/clean_and_jerk.png',
  'Push Press|kettlebell': '/exercise-images/kettlebell/push_press.png',
  'Sumo Deadlift High Pull|kettlebell': '/exercise-images/kettlebell/sumo_deadlift_high_pull.png',
  'Standing Shoulder Press|dumbbell': '/exercise-images/dumbbell/standing_shoulder_press.png',
  'Wall Ball|dumbbell': '/exercise-images/dumbbell/wall_ball.png',
  'Box Jump|bodyweight': '/exercise-images/bodyweight/box_jump.png',
  'Double Under|bodyweight': '/exercise-images/bodyweight/double_under.png',
  'Jumping Lunges|bodyweight': '/exercise-images/bodyweight/jumping_lunges.png',
  'Jumping Pull-Up|bodyweight': '/exercise-images/bodyweight/jumping_pull_up.png',
  'Knees-to-Elbows|bodyweight': '/exercise-images/bodyweight/knees_to_elbows.png',
  'Muscle-Up|bodyweight': '/exercise-images/bodyweight/muscle_up.png',
  'Pull-Up|bodyweight': '/exercise-images/bodyweight/pull_up.png',
  'Row (Machine)|bodyweight': '/exercise-images/bodyweight/row_machine.png',
  'Run|bodyweight': '/exercise-images/bodyweight/run.png',
  'Sit-Up|bodyweight': '/exercise-images/bodyweight/sit_up.png',
  'Step Jacks|bodyweight': '/exercise-images/bodyweight/step_jacks.png',
  'Superman Hold|bodyweight': '/exercise-images/bodyweight/superman_hold.png',
  'Tuck Jump|bodyweight': '/exercise-images/bodyweight/tuck_jump.png',
  'Walking Lunge|bodyweight': '/exercise-images/bodyweight/walking_lunge.png',
  'Wall Handstand Push-Up|bodyweight': '/exercise-images/bodyweight/wall_handstand_push_up.png',
  // Batch 7 additions (all 10 verified content-matched against filename
  // after the first batch 7 attempt had ~20/24 mismatched images):
  'Two-Hand Row|kettlebell': '/exercise-images/kettlebell/two_hand_row.png',
  'Goblet Box Squat|kettlebell': '/exercise-images/kettlebell/goblet_box_squat.png',
  'Two-Hand Floor Press|kettlebell': '/exercise-images/kettlebell/two_hand_floor_press.png',
  'Knee Push-Up|bodyweight': '/exercise-images/bodyweight/knee_push_up.png',
  'Incline Push-Up|bodyweight': '/exercise-images/bodyweight/incline_push_up.png',
  'Dumbbell Floor Press|dumbbell': '/exercise-images/dumbbell/dumbbell_floor_press.png',
  'Floor Press|dumbbell': '/exercise-images/dumbbell/floor_press.png',
  'Dumbbell Bent-Over Row|dumbbell': '/exercise-images/dumbbell/dumbbell_bent_over_row.png',
  'Dumbbell Seated Curl|dumbbell': '/exercise-images/dumbbell/dumbbell_seated_curl.png',
  // Batch 8 additions (all 10 verified content-matched):
  'Calf Raise|kettlebell': '/exercise-images/kettlebell/calf_raise__kettlebell.png',
  'Farmers Carry|kettlebell': '/exercise-images/kettlebell/farmers_carry.png',
  'Dead Bug|bodyweight': '/exercise-images/bodyweight/dead_bug.png',
  'Bird Dog|bodyweight': '/exercise-images/bodyweight/bird_dog.png',
  'Wall Squat|bodyweight': '/exercise-images/bodyweight/wall_squat.png',
  'Calf Raise|bodyweight': '/exercise-images/bodyweight/calf_raise__bodyweight.png',
  'Dumbbell Deadlift|dumbbell': '/exercise-images/dumbbell/dumbbell_deadlift.png',
  'Dumbbell Farmer Hold|dumbbell': '/exercise-images/dumbbell/dumbbell_farmer_hold.png',
  'Goblet Squat|dumbbell': '/exercise-images/dumbbell/goblet_squat__dumbbell.png',
  'Calf Raise|dumbbell': '/exercise-images/dumbbell/calf_raise__dumbbell.png',
  // Batch 9 additions (9 of 10 verified new; "Dead Bug" skipped as an
  // already-covered duplicate from Batch 8):
  'KB Goblet Hold|kettlebell': '/exercise-images/kettlebell/kb_goblet_hold.png',
  'Glute Bridge|kettlebell': '/exercise-images/kettlebell/glute_bridge__kettlebell.png',
  'KB Seated Hold|kettlebell': '/exercise-images/kettlebell/kb_seated_hold.png',
  'Dumbbell Glute Bridge|dumbbell': '/exercise-images/dumbbell/dumbbell_glute_bridge.png',
  'Ankle Rock|bodyweight': '/exercise-images/bodyweight/ankle_rock.png',
  'Arm Circles|bodyweight': '/exercise-images/bodyweight/arm_circles.png',
  'Cat-Cow Stretch|bodyweight': '/exercise-images/bodyweight/cat_cow_stretch.png',
  'Superman|bodyweight': '/exercise-images/bodyweight/superman.png',
  'Cat-Cow|bodyweight': '/exercise-images/bodyweight/cat_cow.png',
  // Batch 10 additions (all 10 verified content-matched; needed a re-export
  // after the first attempt had systematic mismatches, same as Batch 7):
  'Goblet Squat Hold|dumbbell': '/exercise-images/dumbbell/goblet_squat_hold__dumbbell.png',
  'Goblet Squat Hold|kettlebell': '/exercise-images/kettlebell/goblet_squat_hold__kettlebell.png',
  'KB Around the Body|kettlebell': '/exercise-images/kettlebell/kb_around_the_body.png',
  'Seated Hamstring Reach|bodyweight': '/exercise-images/bodyweight/seated_hamstring_reach.png',
  'Reverse Snow Angel|bodyweight': '/exercise-images/bodyweight/reverse_snow_angel.png',
  'Hip Hinge Drill|bodyweight': '/exercise-images/bodyweight/hip_hinge_drill.png',
  'Neck Side Stretch|bodyweight': '/exercise-images/bodyweight/neck_side_stretch.png',
  'Hip Flexor Stretch|bodyweight': '/exercise-images/bodyweight/hip_flexor_stretch.png',
  "Child's Pose|bodyweight": '/exercise-images/bodyweight/childs_pose.png',
  "Child's Pose + Side Reach|bodyweight": '/exercise-images/bodyweight/childs_pose_side_reach.png',
  // Batch 11 additions (7 new; Superman, Wall Squat, and Step Jacks
  // skipped as already-covered duplicates from earlier batches):
  'Standing Quad Stretch|bodyweight': '/exercise-images/bodyweight/standing_quad_stretch.png',
  'Standing Chest Opener|bodyweight': '/exercise-images/bodyweight/standing_chest_opener.png',
  'Standing Side Reach|bodyweight': '/exercise-images/bodyweight/standing_side_reach.png',
  'Shoulder Rolls|bodyweight': '/exercise-images/bodyweight/shoulder_rolls.png',
  'Standing Mountain Climber|bodyweight': '/exercise-images/bodyweight/standing_mountain_climber.png',
  "World's Greatest Stretch|bodyweight": '/exercise-images/bodyweight/worlds_greatest_stretch.png',
  'KB Farmer Hold|kettlebell': '/exercise-images/kettlebell/kb_farmer_hold.png',
  // Batch 12 additions (6 of 10 verified correct; Forearm Plank skipped as
  // an already-covered duplicate; Double KB Clean and Jerk, Double KB Floor
  // Press, and Bottom-Up Press still show mismatched content pending a
  // further-corrected re-export):
  'Chest Fly|dumbbell': '/exercise-images/dumbbell/chest_fly.png',
  'Close-Grip Floor Press|dumbbell': '/exercise-images/dumbbell/close_grip_floor_press.png',
  'Archer Push-Up|bodyweight': '/exercise-images/bodyweight/archer_push_up.png',
  'Dive-Bomber Push-Up|bodyweight': '/exercise-images/bodyweight/dive_bomber_push_up.png',
  'Double KB Clean and Press|kettlebell': '/exercise-images/kettlebell/double_kb_clean_and_press.png',
  'Bent Press|kettlebell': '/exercise-images/kettlebell/bent_press.png',
  // Batch 13-new15 additions (7 of 15 approved after logo correction; 3
  // still have issues — Broad Jump content regressed, Pike Push-Up logo
  // mirrored, Hand-Release Push-Up logo missing — and 5 exercises weren't
  // resent yet: Flutter Kicks, Man Maker, Curtsy Lunge, Zottman Curl,
  // Devil Press):
  'Good Morning|kettlebell': '/exercise-images/kettlebell/good_morning.png',
  'Single-Arm Row|dumbbell': '/exercise-images/dumbbell/single_arm_row.png',
  'Russian Twist|dumbbell': '/exercise-images/dumbbell/russian_twist.png',
  'Face Pull|dumbbell': '/exercise-images/dumbbell/face_pull.png',
  'Chin-Up|bodyweight': '/exercise-images/bodyweight/chin_up.png',
  'Dip|bodyweight': '/exercise-images/bodyweight/dip.png',
  'Inverted Row|bodyweight': '/exercise-images/bodyweight/inverted_row.png',
  // Batch 13A fixes (2 of 3 now approved — logo issues resolved; Broad
  // Jump still needs another pass, content doesn't show an actual jump
  // with distance yet):
  'Hand-Release Push-Up|bodyweight': '/exercise-images/bodyweight/hand_release_push_up.png',
  'Pike Push-Up|bodyweight': '/exercise-images/bodyweight/pike_push_up.png',
  // Batch 13B additions (final 5 from the original batch 13-new15 list,
  // all verified correct on first delivery):
  'Flutter Kicks|bodyweight': '/exercise-images/bodyweight/flutter_kicks.png',
  'Curtsy Lunge|bodyweight': '/exercise-images/bodyweight/curtsy_lunge__bodyweight.png',
  'Man Maker|dumbbell': '/exercise-images/dumbbell/man_maker.png',
  'Devil Press|dumbbell': '/exercise-images/dumbbell/devil_press.png',
  'Zottman Curl|dumbbell': '/exercise-images/dumbbell/zottman_curl.png',
  // Batch 14 additions (first 10 of 15; 8 fully confirmed, 2 weak but
  // included — Plank Jack and Spiderman Push-Up show the correct base
  // position but not the exercise's defining motion detail clearly):
  'Incline Dumbbell Curl|dumbbell': '/exercise-images/dumbbell/incline_dumbbell_curl.png',
  'Burpee with Push-Up|bodyweight': '/exercise-images/bodyweight/burpee_with_push_up.png',
  'Lunge to Knee Drive|bodyweight': '/exercise-images/bodyweight/lunge_to_knee_drive.png',
  'Pistol Squat|bodyweight': '/exercise-images/bodyweight/pistol_squat.png',
  'Plank Jack|bodyweight': '/exercise-images/bodyweight/plank_jack.png',
  'Reverse Plank|bodyweight': '/exercise-images/bodyweight/reverse_plank.png',
  'Spiderman Push-Up|bodyweight': '/exercise-images/bodyweight/spiderman_push_up.png',
  'Cossack Squat|kettlebell': '/exercise-images/kettlebell/cossack_squat.png',
  'Kettlebell Front Squat|kettlebell': '/exercise-images/kettlebell/kettlebell_front_squat.png',
  'Kettlebell Woodchop|kettlebell': '/exercise-images/kettlebell/kettlebell_woodchop.png',
  // Batch 14B additions (final 5 from the batch 14 list, all verified
  // correct on first delivery):
  'Single-Leg Romanian Deadlift|dumbbell': '/exercise-images/dumbbell/single_leg_romanian_deadlift.png',
  'Suitcase Carry|dumbbell': '/exercise-images/dumbbell/suitcase_carry.png',
  'Box Step-Down|bodyweight': '/exercise-images/bodyweight/box_step_down.png',
  'Reverse Crunch|bodyweight': '/exercise-images/bodyweight/reverse_crunch.png',
  'Toe Touches|bodyweight': '/exercise-images/bodyweight/toe_touches.png',
  // Batch 15 additions (6 of 8 confirmed correct; Skater Hops and Skater
  // Jump both showed a generic running pose instead of the distinctive
  // lateral skating bound — held back pending a correction):
  'Overhead Carry|kettlebell': '/exercise-images/kettlebell/overhead_carry__kettlebell.png',
  'Overhead Carry|dumbbell': '/exercise-images/dumbbell/overhead_carry__dumbbell.png',
  '90/90 Hip Switch|bodyweight': '/exercise-images/bodyweight/90_90_hip_switch.png',
  'Bulgarian Split Squat|bodyweight': '/exercise-images/bodyweight/bulgarian_split_squat__bodyweight.png',
  'Bulgarian Split Squat|dumbbell': '/exercise-images/dumbbell/bulgarian_split_squat__dumbbell.png',
  'Sumo Squat|dumbbell': '/exercise-images/dumbbell/sumo_squat.png',
  // Batch 16 additions (first 10 of 15, all verified content-matched;
  // built from a direct database export, not guessed names, so no
  // mismatches this round):
  'KB Goblet March|kettlebell': '/exercise-images/kettlebell/kb_goblet_march.png',
  'Kettlebell Single-Arm Row|kettlebell': '/exercise-images/kettlebell/kettlebell_single_arm_row.png',
  'One-Arm Row|kettlebell': '/exercise-images/kettlebell/one_arm_row.png',
  'Tall-Kneeling Press|kettlebell': '/exercise-images/kettlebell/tall_kneeling_press.png',
  'March in Place|bodyweight': '/exercise-images/bodyweight/march_in_place.png',
  'Side Steps|bodyweight': '/exercise-images/bodyweight/side_steps.png',
  'Dumbbell Farmer Carry|dumbbell': '/exercise-images/dumbbell/dumbbell_farmer_carry.png',
  'Dumbbell Front Hold|dumbbell': '/exercise-images/dumbbell/dumbbell_front_hold.png',
  'Hip Hinge Drill|dumbbell': '/exercise-images/dumbbell/hip_hinge_drill__dumbbell.png',
  'Squeeze Press|dumbbell': '/exercise-images/dumbbell/squeeze_press.png',
  // Batch 17A additions (10 of 15, all verified content-matched against the
  // database-driven gap list; direct carry-over from Batch 16 plus the next
  // items in the sorted waitlist):
  'Pullover|dumbbell': '/exercise-images/dumbbell/pullover__dumbbell.png',
  'Static Split Squat|bodyweight': '/exercise-images/bodyweight/static_split_squat__bodyweight.png',
  'Double Kettlebell Deadlift|kettlebell': '/exercise-images/kettlebell/double_kettlebell_deadlift.png',
  'Staggered-Stance Deadlift|kettlebell': '/exercise-images/kettlebell/staggered_stance_deadlift.png',
  'Dumbbell Crunch|dumbbell': '/exercise-images/dumbbell/dumbbell_crunch.png',
  'Fast March|bodyweight': '/exercise-images/bodyweight/fast_march.png',
  'Low Step Touch|bodyweight': '/exercise-images/bodyweight/low_step_touch.png',
  'Standing Knee Drives|bodyweight': '/exercise-images/bodyweight/standing_knee_drives.png',
  'Floor Press|kettlebell': '/exercise-images/kettlebell/floor_press__kettlebell.png',
  'Triceps Extension|kettlebell': '/exercise-images/kettlebell/triceps_extension__kettlebell.png',
  // Batch 17B additions (final 5 of 15, completing Batch 17; all verified
  // content-matched — Biceps Curl and Forward Lunge show two kettlebells
  // rather than one, but neither exercise name specifies "Double"/"Single"
  // and the equipment type/color coding is correct, so kept):
  'Biceps Curl|kettlebell': '/exercise-images/kettlebell/biceps_curl__kettlebell.png',
  'Pullover|kettlebell': '/exercise-images/kettlebell/pullover__kettlebell.png',
  'Upright Row|kettlebell': '/exercise-images/kettlebell/upright_row__kettlebell.png',
  'Dumbbell Box Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_box_squat.png',
  'Forward Lunge|kettlebell': '/exercise-images/kettlebell/forward_lunge__kettlebell.png',
  // Batch 18A additions (8 of 10; "Child's Pose + Side Reach" held back —
  // showed a raised-hip all-fours reach rather than sitting back onto the
  // heels with a side reach, and didn't show a side component at all —
  // and "Child's Pose" dropped as an already-covered duplicate (Batch 10).
  // Note: this batch introduced a new circular WODXP badge logo instead of
  // the flat wordmark used in batches 1-17 — approved as the new standard,
  // see updated MASTER_STYLE_PROMPT):
  'Dumbbell Shoulder Press|dumbbell': '/exercise-images/dumbbell/dumbbell_shoulder_press.png',
  'Around the World|kettlebell': '/exercise-images/kettlebell/around_the_world.png',
  'Dead-Stop Swing|kettlebell': '/exercise-images/kettlebell/dead_stop_swing.png',
  'Deep Squat Hold|bodyweight': '/exercise-images/bodyweight/deep_squat_hold.png',
  'Downward Dog|bodyweight': '/exercise-images/bodyweight/downward_dog.png',
  'Downward Dog to Cobra|bodyweight': '/exercise-images/bodyweight/downward_dog_to_cobra.png',
  'Dumbbell Goblet Hold|dumbbell': '/exercise-images/dumbbell/dumbbell_goblet_hold.png',
  'Dumbbell High-Knee March|dumbbell': '/exercise-images/dumbbell/dumbbell_high_knee_march.png',
  // Batch 18B additions (4 of 5; "Fire Hydrant" held back — shows a
  // straight-leg rear kick rather than a bent-knee lift out to the side,
  // so it reads as a donkey kick / kickback rather than a fire hydrant.
  // One-Arm Row is the missing dumbbell variant (kettlebell variant already
  // covered since Batch 16), tagged __dumbbell to disambiguate. Logo in
  // this batch is inconsistent (missing or a generic mark, not the new
  // circular WODXP badge) — accepted for now per instruction, should be
  // correct in the next batch per the updated MASTER_STYLE_PROMPT):
  'One-Arm Row|dumbbell': '/exercise-images/dumbbell/one_arm_row__dumbbell.png',
  'Dumbbell Hip Thrust|dumbbell': '/exercise-images/dumbbell/dumbbell_hip_thrust.png',
  'Farmer Carry March|dumbbell': '/exercise-images/dumbbell/farmer_carry_march.png',
  'Front Raise|dumbbell': '/exercise-images/dumbbell/front_raise.png',
  // Batch 19A additions (10 of 15, all verified content-matched; new
  // circular WODXP badge logo now correctly and consistently applied.
  // Forward Lunge tagged __bodyweight since dumbbell/kettlebell variants
  // already exist):
  'Fast Feet|bodyweight': '/exercise-images/bodyweight/fast_feet.png',
  'Fast Goblet Squats|dumbbell': '/exercise-images/dumbbell/fast_goblet_squats.png',
  'Figure Four Stretch|bodyweight': '/exercise-images/bodyweight/figure_four_stretch.png',
  'Forward Lunge|bodyweight': '/exercise-images/bodyweight/forward_lunge__bodyweight.png',
  'Goblet Reverse Lunge|kettlebell': '/exercise-images/kettlebell/goblet_reverse_lunge.png',
  'Goblet Squat Pry|kettlebell': '/exercise-images/kettlebell/goblet_squat_pry.png',
  'Half-Kneeling Halo|kettlebell': '/exercise-images/kettlebell/half_kneeling_halo.png',
  'Half-Kneeling Overhead Reach|dumbbell': '/exercise-images/dumbbell/half_kneeling_overhead_reach.png',
  'Halo|kettlebell': '/exercise-images/kettlebell/halo.png',
  'Heel Touches|bodyweight': '/exercise-images/bodyweight/heel_touches.png',
  // Batch 19B additions (5 of 5, completing Batch 19; all verified
  // content-matched, new circular WODXP badge logo consistent throughout.
  // Hip Thrust tagged __kettlebell since the bodyweight variant already
  // exists):
  'High Plank|bodyweight': '/exercise-images/bodyweight/high_plank.png',
  'Hip Thrust|kettlebell': '/exercise-images/kettlebell/hip_thrust__kettlebell.png',
  'KB Front Hold|kettlebell': '/exercise-images/kettlebell/kb_front_hold.png',
  'KB Glute Bridge Hold|kettlebell': '/exercise-images/kettlebell/kb_glute_bridge_hold.png',
  'Knee Side Plank|bodyweight': '/exercise-images/bodyweight/knee_side_plank.png',
  // Batch 20 additions (10 of 10, all verified content-matched, logo
  // consistent. Reverse Lunge tagged __dumbbell/__kettlebell since the
  // bodyweight variant already exists; Romanian Deadlift tagged __dumbbell
  // since the kettlebell variant already exists):
  'Lateral Lunge Stretch|dumbbell': '/exercise-images/dumbbell/lateral_lunge_stretch.png',
  'Lateral Shuffle|bodyweight': '/exercise-images/bodyweight/lateral_shuffle.png',
  'Lunge with Side Reach|bodyweight': '/exercise-images/bodyweight/lunge_with_side_reach.png',
  'Open Book Rotation|bodyweight': '/exercise-images/bodyweight/open_book_rotation.png',
  'Reverse Lunge|dumbbell': '/exercise-images/dumbbell/reverse_lunge__dumbbell.png',
  'Reverse Lunge|kettlebell': '/exercise-images/kettlebell/reverse_lunge__kettlebell.png',
  'Romanian Deadlift|dumbbell': '/exercise-images/dumbbell/romanian_deadlift__dumbbell.png',
  'Romanian Deadlift Stretch|dumbbell': '/exercise-images/dumbbell/romanian_deadlift_stretch.png',
  'Russian Swing|kettlebell': '/exercise-images/kettlebell/russian_swing.png',
  'Scorpion|bodyweight': '/exercise-images/bodyweight/scorpion.png',
  // Batch 21 additions (10 of 10, all verified content-matched, single
  // athlete per image, logo consistent. Filenames follow manifest.csv:
  // Static Split Squat, Step-Up, Suitcase Carry and Suitcase Deadlift are
  // tagged with a double-underscore equipment suffix because other
  // equipment variants exist):
  'Single-Leg Calf Raise|bodyweight': '/exercise-images/bodyweight/single_leg_calf_raise.png',
  'Skater Steps|bodyweight': '/exercise-images/bodyweight/skater_steps.png',
  'Squat + Knee Drive|bodyweight': '/exercise-images/bodyweight/squat_knee_drive.png',
  'Squat to Press|dumbbell': '/exercise-images/dumbbell/squat_to_press.png',
  'Static Split Squat|dumbbell': '/exercise-images/dumbbell/static_split_squat__dumbbell.png',
  'Static Split Squat|kettlebell': '/exercise-images/kettlebell/static_split_squat__kettlebell.png',
  'Step-Up|kettlebell': '/exercise-images/kettlebell/step_up__kettlebell.png',
  'Suitcase Carry|kettlebell': '/exercise-images/kettlebell/suitcase_carry__kettlebell.png',
  'Suitcase Deadlift|dumbbell': '/exercise-images/dumbbell/suitcase_deadlift__dumbbell.png',
  'Suitcase Deadlift|kettlebell': '/exercise-images/kettlebell/suitcase_deadlift__kettlebell.png',
  // Batch 22 additions (10 of 10, all verified content-matched, single
  // athlete per image. Wall Shoulder Reach is shown from behind, so the chest
  // logo is not visible. Filenames follow manifest.csv; Turkish Get-Up to
  // Elbow carries a double-underscore kettlebell suffix because a dumbbell
  // variant exists in the manifest):
  'Thread the Needle|bodyweight': '/exercise-images/bodyweight/thread_the_needle.png',
  'Wall Sit|bodyweight': '/exercise-images/bodyweight/wall_sit.png',
  'Wall Shoulder Reach|bodyweight': '/exercise-images/bodyweight/wall_shoulder_reach.png',
  'Squat to Reach|bodyweight': '/exercise-images/bodyweight/squat_to_reach.png',
  'Hip Circles|bodyweight': '/exercise-images/bodyweight/hip_circles.png',
  'Weighted Deep Squat Pry|dumbbell': '/exercise-images/dumbbell/weighted_deep_squat_pry.png',
  'Dumbbell Goblet Reverse Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_goblet_reverse_lunge.png',
  'Weighted Sit-Up|dumbbell': '/exercise-images/dumbbell/weighted_sit_up.png',
  'Turkish Get-Up to Elbow|kettlebell': '/exercise-images/kettlebell/turkish_get_up_to_elbow__kettlebell.png',
  'KB Seated Press|kettlebell': '/exercise-images/kettlebell/kb_seated_press.png',
  // Batch 23 additions (10 of 10, all verified content-matched, single
  // athlete per image, logo consistent. KB Tall-Kneeling Hold shows the same
  // pose twice since it is a static hold. Filenames follow manifest.csv):
  'Dumbbell Goblet Forward Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_goblet_forward_lunge.png',
  'Dumbbell Overhead Hold|dumbbell': '/exercise-images/dumbbell/dumbbell_overhead_hold.png',
  'Dumbbell Goblet March|dumbbell': '/exercise-images/dumbbell/dumbbell_goblet_march.png',
  'Fast Side Steps|bodyweight': '/exercise-images/bodyweight/fast_side_steps.png',
  'High Knee March|bodyweight': '/exercise-images/bodyweight/high_knee_march.png',
  'KB Bent-Over Row|kettlebell': '/exercise-images/kettlebell/kb_bent_over_row.png',
  'KB Deadlift to Goblet Hold|kettlebell': '/exercise-images/kettlebell/kb_deadlift_to_goblet_hold.png',
  'KB Goblet Forward Lunge|kettlebell': '/exercise-images/kettlebell/kb_goblet_forward_lunge.png',
  'KB Tall-Kneeling Hold|kettlebell': '/exercise-images/kettlebell/kb_tall_kneeling_hold.png',
  'KB Seated Halo|kettlebell': '/exercise-images/kettlebell/kb_seated_halo.png',
  // Batch 24 additions (13 verified content-matched, single athlete per image,
  // circular logo. Broad Jump, Skater Jump and Skater Hops still missing.
  // Filenames follow manifest.csv):
  'Dumbbell Split Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_split_squat.png',
  'Dumbbell Front Rack Hold|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_hold.png',
  'Clean & Jerk|dumbbell': '/exercise-images/dumbbell/clean_and_jerk__dumbbell.png',
  'Cossack Squat|bodyweight': '/exercise-images/bodyweight/cossack_squat__bodyweight.png',
  'Deep Squat + Rotation|bodyweight': '/exercise-images/bodyweight/deep_squat_rotation.png',
  'KB Front Rack Hold|kettlebell': '/exercise-images/kettlebell/kb_front_rack_hold.png',
  'KB Goblet Split Squat|kettlebell': '/exercise-images/kettlebell/kb_goblet_split_squat.png',
  'KB Goblet Lateral Lunge|kettlebell': '/exercise-images/kettlebell/kb_goblet_lateral_lunge.png',
  'KB Deadlift March|kettlebell': '/exercise-images/kettlebell/kb_deadlift_march.png',
  'Fire Hydrant|bodyweight': '/exercise-images/bodyweight/fire_hydrant.png',
  'Bottom-Up Press|kettlebell': '/exercise-images/kettlebell/bottom_up_press.png',
  'Double KB Floor Press|kettlebell': '/exercise-images/kettlebell/double_kb_floor_press.png',
  'Double KB Clean and Jerk|kettlebell': '/exercise-images/kettlebell/double_kb_clean_and_jerk.png',
  // Batch 24b: Skater Jump and Skater Hops added (lateral bound with double arrow).
  // Push-Up and Bodyweight Squat keep their entries, the image files are replaced.
  'Skater Jump|bodyweight': '/exercise-images/bodyweight/skater_jump.png',
  'Skater Hops|bodyweight': '/exercise-images/bodyweight/skater_hops.png',
  // Batch 25: Sit-Up, Double Under, Jumping Jacks and Goblet Box Squat keep their
  // entries (image files replaced). New entries below. Curtsy Lunge dumbbell and
  // Crab Walk rejected, still missing.
  'Alternating Clean|kettlebell': '/exercise-images/kettlebell/alternating_clean.png',
  'Bent-Over Double Row|kettlebell': '/exercise-images/kettlebell/bent_over_double_row.png',
  'Bottom-Up Hold|kettlebell': '/exercise-images/kettlebell/bottom_up_hold.png',
  'Burpee without Push-Up|bodyweight': '/exercise-images/bodyweight/burpee_without_push_up.png',
  // Batch 26 additions (8 verified content-matched, single athlete per image,
  // circular logo. Dumbbell Swing (orange kettlebell shown) and Curtsy Lunge
  // dumbbell (reads as reverse lunge) rejected, still missing):
  'Crab Walk|bodyweight': '/exercise-images/bodyweight/crab_walk.png',
  'Deadlift + High Pull|dumbbell': '/exercise-images/dumbbell/deadlift_high_pull.png',
  'Fast Bodyweight Squats|bodyweight': '/exercise-images/bodyweight/fast_bodyweight_squats.png',
  'Double Kettlebell RDL|kettlebell': '/exercise-images/kettlebell/double_kettlebell_rdl.png',
  'Double Kettlebell Squat|kettlebell': '/exercise-images/kettlebell/double_kettlebell_squat.png',
  'Arm Bar|kettlebell': '/exercise-images/kettlebell/arm_bar.png',
  'Dumbbell Skater Lunge|dumbbell': '/exercise-images/dumbbell/dumbbell_skater_lunge.png',
  'Clean + Squat|kettlebell': '/exercise-images/kettlebell/clean_squat.png',
  // Batch 26b: Dumbbell Swing redone (single dumbbell). Curtsy Lunge dumbbell still missing.
  'Dumbbell Swing|dumbbell': '/exercise-images/dumbbell/dumbbell_swing.png',
  // Batch 28 additions (9 verified content-matched, single athlete per image,
  // circular logo. Fast Alternating Lunges rejected, both poses identical):
  'Crab Bridge|bodyweight': '/exercise-images/bodyweight/crab_bridge.png',
  'Crab Reach|bodyweight': '/exercise-images/bodyweight/crab_reach.png',
  'Frogger|bodyweight': '/exercise-images/bodyweight/frogger.png',
  'Front-Rack Squat|kettlebell': '/exercise-images/kettlebell/front_rack_squat.png',
  'Gorilla Row|kettlebell': '/exercise-images/kettlebell/gorilla_row.png',
  'Half-Kneeling Press|kettlebell': '/exercise-images/kettlebell/half_kneeling_press__kettlebell.png',
  'Hand-to-Hand Swing|kettlebell': '/exercise-images/kettlebell/hand_to_hand_swing.png',
  'Front-Foot Elevated Split Squat|dumbbell': '/exercise-images/dumbbell/front_foot_elevated_split_squat.png',
  'Goblet Squat + Rotation|dumbbell': '/exercise-images/dumbbell/goblet_squat_rotation__dumbbell.png',
  // Batch 27 addition (edited: right figure mirrored so the lead leg alternates)
  'Fast Alternating Lunges|bodyweight': '/exercise-images/bodyweight/fast_alternating_lunges.png',
  // Batch 29 additions (17 new keys from 22 verified content-matched, single athlete, circular logo).
  // Replacements of existing images keep their filenames and need no new keys.
  'Figure 8|kettlebell': '/exercise-images/kettlebell/figure_8.png',
  'Front-Rack Carry|kettlebell': '/exercise-images/kettlebell/front_rack_carry__kettlebell.png',
  'Front-Rack Carry|dumbbell': '/exercise-images/dumbbell/front_rack_carry__dumbbell.png',
  'Front-Rack Reverse Lunge|kettlebell': '/exercise-images/kettlebell/front_rack_reverse_lunge.png',
  'Front-Rack Step-Up|kettlebell': '/exercise-images/kettlebell/front_rack_step_up.png',
  'Half-Kneeling Press|dumbbell': '/exercise-images/dumbbell/half_kneeling_press__dumbbell.png',
  'Half-Kneeling Windmill|dumbbell': '/exercise-images/dumbbell/half_kneeling_windmill.png',
  'Hamstring Walkout|bodyweight': '/exercise-images/bodyweight/hamstring_walkout.png',
  'Heel-Elevated Goblet Squat|dumbbell': '/exercise-images/dumbbell/heel_elevated_goblet_squat.png',
  'Worlds Greatest Stretch|bodyweight': '/exercise-images/bodyweight/worlds_greatest_stretch.png',
  'Dumbbell Arm Bar|dumbbell': '/exercise-images/dumbbell/dumbbell_arm_bar.png',
  'Goblet Squat + Rotation|kettlebell': '/exercise-images/kettlebell/goblet_squat_rotation__kettlebell.png',
  'Inchworm to Cobra|bodyweight': '/exercise-images/bodyweight/inchworm_to_cobra.png',
  'KB Box Squat|kettlebell': '/exercise-images/kettlebell/kb_box_squat.png',
  'Lateral Lunge|bodyweight': '/exercise-images/bodyweight/lateral_lunge__bodyweight.png',
  'Lateral Lunge|kettlebell': '/exercise-images/kettlebell/lateral_lunge__kettlebell.png',
  'One-Arm Floor Press|kettlebell': '/exercise-images/kettlebell/one_arm_floor_press.png',
  // Batch 34 additions (10 verified content-matched, single athlete, circular logo).
  'Single-Leg Deadlift|kettlebell': '/exercise-images/kettlebell/single_leg_deadlift.png',
  'Single-Leg Glute Bridge|bodyweight': '/exercise-images/bodyweight/single_leg_glute_bridge.png',
  'Single-Leg Hip Thrust|dumbbell': '/exercise-images/dumbbell/single_leg_hip_thrust.png',
  'Single-Leg Squat to Chair|bodyweight': '/exercise-images/bodyweight/single_leg_squat_to_chair.png',
  'Spider Curl|dumbbell': '/exercise-images/dumbbell/spider_curl.png',
  'Sprawl|bodyweight': '/exercise-images/bodyweight/sprawl.png',
  'Squat + Alternating Punch|dumbbell': '/exercise-images/dumbbell/squat_alternating_punch.png',
  'Step-Up + Knee Drive|dumbbell': '/exercise-images/dumbbell/step_up_knee_drive.png',
  'Strict Press|kettlebell': '/exercise-images/kettlebell/strict_press.png',
  'Swing + Goblet Squat|kettlebell': '/exercise-images/kettlebell/swing_goblet_squat.png',
  // Batch 35 additions (10 verified content-matched, single athlete, circular logo).
  'Swing + High Pull|kettlebell': '/exercise-images/kettlebell/swing_high_pull.png',
  'Reverse Lunge + Press|dumbbell': '/exercise-images/dumbbell/reverse_lunge_press.png',
  'Shin Box Get-Up|bodyweight': '/exercise-images/bodyweight/shin_box_get_up.png',
  'Turkish Get-Up to Elbow|dumbbell': '/exercise-images/dumbbell/turkish_get_up_to_elbow__dumbbell.png',
  'Turkish Get-Up to Half-Kneeling|kettlebell': '/exercise-images/kettlebell/turkish_get_up_to_half_kneeling.png',
  'Burpee Step-Back|bodyweight': '/exercise-images/bodyweight/burpee_step_back.png',
  'Dumbbell Deadlift to Shrug|dumbbell': '/exercise-images/dumbbell/dumbbell_deadlift_to_shrug.png',
  'Dumbbell Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_squat.png',
  'KB Deadlift High Pull|kettlebell': '/exercise-images/kettlebell/kb_deadlift_high_pull.png',
  'KB Goblet Step-Up|kettlebell': '/exercise-images/kettlebell/kb_goblet_step_up.png',
  // Batch 37 additions (7 verified content-matched, single athlete, circular logo).
  'KB Overhead Hold|kettlebell': '/exercise-images/kettlebell/kb_overhead_hold.png',
  'Cossack Shift|bodyweight': '/exercise-images/bodyweight/cossack_shift.png',
  'Dumbbell Front Squat|dumbbell': '/exercise-images/dumbbell/dumbbell_front_squat.png',
  'Dumbbell Incline Press|dumbbell': '/exercise-images/dumbbell/dumbbell_incline_press.png',
  'KB Goblet Walking Lunge|kettlebell': '/exercise-images/kettlebell/kb_goblet_walking_lunge.png',
  'KB Single-Arm Deadlift|kettlebell': '/exercise-images/kettlebell/kb_single_arm_deadlift.png',
  'Jumping Jack to Squat|bodyweight': '/exercise-images/bodyweight/jumping_jack_to_squat.png',
  // Batch 38 additions (reworked lying single-arm presses from batch 37).
  'KB Floor Press Bridge|kettlebell': '/exercise-images/kettlebell/kb_floor_press_bridge.png',
  'Dumbbell Single-Arm Floor Press|dumbbell': '/exercise-images/dumbbell/dumbbell_single_arm_floor_press.png',
  // Batch 41 additions (8 verified: single athlete, correct equipment, readable logo).
  'Walking Lunge|dumbbell': '/exercise-images/dumbbell/walking_lunge__dumbbell.png',
  'Walking Lunge|kettlebell': '/exercise-images/kettlebell/walking_lunge__kettlebell.png',
  'Walking Lunge + Curl|dumbbell': '/exercise-images/dumbbell/walking_lunge_curl.png',
  'Curtsy Lunge|dumbbell': '/exercise-images/dumbbell/curtsy_lunge__dumbbell.png',
  'Dumbbell Front Rack March|dumbbell': '/exercise-images/dumbbell/dumbbell_front_rack_march.png',
  'KB Front Rack March|kettlebell': '/exercise-images/kettlebell/kb_front_rack_march.png',
  'KB Standing Side Bend|kettlebell': '/exercise-images/kettlebell/kb_standing_side_bend.png',
  'One-Arm Shoulder Press|dumbbell': '/exercise-images/dumbbell/one_arm_shoulder_press.png',
  // Batch 42 additions (7 verified: single athlete, correct equipment, readable logo).
  'Plank Dumbbell Drag|dumbbell': '/exercise-images/dumbbell/plank_dumbbell_drag.png',
  'Plank Kettlebell Drag|kettlebell': '/exercise-images/kettlebell/plank_kettlebell_drag.png',
  'Shoulder-Tap Push-Up|bodyweight': '/exercise-images/bodyweight/shoulder_tap_push_up.png',
  'Turkish Get-Up to Hand|kettlebell': '/exercise-images/kettlebell/turkish_get_up_to_hand__kettlebell.png',
  "Waiter's Carry|kettlebell": '/exercise-images/kettlebell/waiters_carry.png',
  'Broad Jump|bodyweight': '/exercise-images/bodyweight/broad_jump.png',
  'Wide Push-Up|bodyweight': '/exercise-images/bodyweight/wide_push_up.png',
  // Name-variant aliases (same image as the canonical key; names differ in the exercises table).
  'Mountain Climbers|bodyweight': '/exercise-images/bodyweight/mountain_climber.png',
  'Standing Mountain Climbers|bodyweight': '/exercise-images/bodyweight/standing_mountain_climber.png',
  'Burpees|bodyweight': '/exercise-images/bodyweight/burpee.png',
  '90/90 Hip Switches|bodyweight': '/exercise-images/bodyweight/90_90_hip_switch.png',
  'Farmers Carry|dumbbell': '/exercise-images/dumbbell/dumbbell_farmer_carry.png',
  "Farmer's Carry|dumbbell": '/exercise-images/dumbbell/dumbbell_farmer_carry.png',
};

/** The three fixed equipment-type logos — NOT exercise-specific, just one
 *  of three icons chosen by which equipment the exercise uses. */
const EQUIPMENT_ICON_IMAGES: Record<'kettlebell' | 'dumbbell' | 'bodyweight', string> = {
  kettlebell: '/equipment-icons/kettlebell.png',
  dumbbell: '/equipment-icons/dumbbell.png',
  bodyweight: '/equipment-icons/bodyweight.png',
};

/** Renders the real illustrated image for an exercise when one exists in the
 *  production batch, falling back to the programmatic pose SVG otherwise. */
function ExerciseVisual({ exercise, size = 90 }: { exercise: Exercise; size?: number }) {
  const equipment = pickPrimaryEquipment(exercise.equipment);
  const imageSrc = EXERCISE_ILLUSTRATION_IMAGES[`${exercise.name}|${equipment}`];
  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt={exercise.name}
        className="w-full max-w-xs"
        style={{ boxShadow: `0 0 24px ${EQUIPMENT_COLORS[equipment]}33` }}
      />
    );
  }
  return <ExerciseIllustration category={exercise.category} equipment={equipment} name={exercise.name} size={size} />;
}

/** Renders the exercise's equipment-type icon (kettlebell/dumbbell/
 *  bodyweight) — NOT a per-exercise illustration, just one of three fixed
 *  logos, shown next to each exercise in a generated workout. */
function ExerciseIcon({ exercise, size = 40 }: { exercise: Exercise; size?: number }) {
  const equipment = pickPrimaryEquipment(exercise.equipment);
  return (
    <img
      src={EQUIPMENT_ICON_IMAGES[equipment]}
      alt={equipment}
      decoding="async"
      style={{ width: size, height: size, objectFit: 'contain' }}
    />
  );
}

function AttributeRing({ label, level, xp, color }: { label: string; level: number; xp: number; color: string }) {
  const { progress } = progressToNext(xp, level);
  const size = 88; const stroke = 6;
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative" style={{ width: size, height: size, filter: `drop-shadow(0 0 6px ${color}66)` }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size/2} cy={size/2} r={radius} fill="none" stroke={C.raised} strokeWidth={stroke} />
          <motion.circle cx={size/2} cy={size/2} r={radius} fill="none" stroke={color} strokeWidth={stroke}
            strokeDasharray={circ} strokeLinecap="round"
            initial={false}
            animate={{ strokeDashoffset: circ * (1 - progress) }}
            transition={{ duration: 0.6, ease: 'easeOut' }} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <NumberRoll value={level} className="text-2xl font-bold" style={{ color: C.text, ...MO }} />
          <span className="text-[9px] uppercase tracking-wider" style={{ color: C.muted, ...MO }}>LV</span>
        </div>
      </div>
      <span className="text-xs font-medium uppercase tracking-wide" style={{ color: C.muted, ...SG }}>{label}</span>
    </div>
  );
}

function Stepper({ label, value, onChange, step = 1, unit, min = 0 }: { label: string; value: number; onChange: (v: number) => void; step?: number; unit?: string; min?: number }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1.5">
      <span className="truncate text-[10px] font-medium uppercase tracking-wider" style={{ color: C.muted, ...SG }}>{label}</span>
      <div className="flex items-center gap-1">
        <button onClick={() => onChange(Math.max(min, value - step))} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border" style={{ borderColor: C.border, color: C.text }}><Minus size={12} /></button>
        <div className="flex flex-col items-center" style={{ minWidth: 26 }}>
          <span className="text-lg font-bold leading-none" style={{ color: C.text, ...MO }}>{value}</span>
          {unit && <span className="mt-0.5 text-[9px] leading-none" style={{ color: C.muted, ...MO }}>{unit}</span>}
        </div>
        <button onClick={() => onChange(value + step)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border" style={{ borderColor: C.border, color: C.text }}><Plus size={12} /></button>
      </div>
    </div>
  );
}

// ─── Screens ─────────────────────────────────────────────────────────────────

interface TestNotice { kind: 'new' | 'retest'; title: string; body: string; }
function HomeScreen({ user, stats, onGenerate, onChallenge, onBoss, levelChallenges, bossBattles, unlockedCount, totalCount, testNotice, onTestNotice, onDismissTestNotice, onFriends, installCard }: {
  user: User; stats: UserStats; onGenerate: () => void; onChallenge: () => void; onBoss: () => void;
  levelChallenges: LevelChallenge[]; bossBattles: BossBattle[]; unlockedCount: number; totalCount: number;
  testNotice: TestNotice | null; onTestNotice: () => void; onDismissTestNotice: () => void; onFriends: () => void;
  installCard: { onOpen: () => void; onDismiss: () => void } | null;
}) {
  const progress = getLevelProgress(stats, levelChallenges, bossBattles);

  return (
    <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
      <header className="flex items-center justify-between px-5 pt-6 pb-2">
        <div>
          <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Welcome back</p>
          <h1 className="text-xl font-bold" style={SG}>{user.username}</h1>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-full border px-3 py-1.5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: C.xp }}>Quest Lv</span>
            <span className="text-sm font-semibold" style={MO}>{stats.level}</span>
          </div>
          <div className="flex items-center gap-1.5 rounded-full border px-3 py-1.5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <Flame size={16} color="#FF9D4D" fill="#FF9D4D" style={{ filter: 'drop-shadow(0 0 4px #FF9D4D)' }} />
            <span className="text-sm font-semibold" style={MO}>{stats.current_streak}</span>
          </div>
        </div>
      </header>

      <section className="px-5 pt-4">
        <div className="flex items-center justify-around rounded-2xl border px-4 py-5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <AttributeRing label="Strength" level={stats.level_strength} xp={stats.xp_strength} color={C.strength} />
          <AttributeRing label="Mobility" level={stats.level_mobility} xp={stats.xp_mobility} color={C.mobility} />
          <AttributeRing label="Conditioning" level={stats.level_conditioning} xp={stats.xp_conditioning} color={C.conditioning} />
        </div>
        <div className="mt-2 flex items-center justify-center gap-1.5 text-xs" style={{ color: C.muted }}>
          <Sparkles size={12} style={{ color: C.mobility }} />
          <span style={MO}>{unlockedCount}</span> of <span style={MO}>{totalCount}</span> movements unlocked
        </div>
      </section>

      <section className="px-5 pt-5">
        <LedBorderButton onClick={onGenerate} className="flex w-full items-center justify-between rounded-2xl px-5 py-4"
          style={{ backgroundColor: C.xp, color: '#04140A', boxShadow: `0 0 20px ${C.xp}55` }} radius={16}>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider opacity-70">Ready to train?</p>
            <p className="text-lg font-bold" style={SG}>Generate Workout</p>
          </div>
          <ChevronRight size={22} strokeWidth={2.5} />
        </LedBorderButton>
      </section>

      {installCard && (
        <section className="px-5 pt-4">
          <div className="flex items-center gap-3 rounded-2xl border px-4 py-3.5" style={{ borderColor: `${C.xp}66`, backgroundColor: `${C.xp}12` }}>
            <button onClick={installCard.onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl" style={{ backgroundColor: `${C.xp}22` }}>📲</div>
              <div className="min-w-0">
                <p className="text-sm font-bold" style={{ color: C.text, ...SG }}>Add WODXP to your Home Screen</p>
                <p className="text-[11px]" style={{ color: C.muted }}>Open it like an app — see how in 10 seconds.</p>
              </div>
            </button>
            <button onClick={installCard.onDismiss} aria-label="Dismiss" className="shrink-0 px-1 text-lg leading-none" style={{ color: C.muted }}>×</button>
          </div>
        </section>
      )}

      {testNotice && (
        <section className="px-5 pt-4">
          <div className="flex items-center gap-3 rounded-2xl border px-4 py-3.5" style={{ borderColor: `${C.mobility}66`, backgroundColor: `${C.mobility}12` }}>
            <button onClick={onTestNotice} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${C.mobility}22` }}>
                <Timer size={20} color={C.mobility} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold" style={{ color: C.text, ...SG }}>{testNotice.title}</p>
                <p className="text-[11px]" style={{ color: C.muted }}>{testNotice.body}</p>
              </div>
            </button>
            {testNotice.kind === 'retest' && (
              <button onClick={onDismissTestNotice} aria-label="Dismiss" className="shrink-0 px-1 text-lg leading-none" style={{ color: C.muted }}>×</button>
            )}
          </div>
        </section>
      )}

      <section className="px-5 pt-4">
        {progress.isComplete ? (
          <div className="rounded-2xl border px-4 py-3.5 text-center" style={{ borderColor: C.xp, backgroundColor: `${C.xp}15` }}>
            <p className="text-sm font-bold" style={{ color: C.xp, ...SG }}>🏆 WODXP Legend — Level 50 Complete!</p>
          </div>
        ) : !progress.isUnlocked ? (
          <div className="rounded-2xl border px-4 py-3.5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <p className="text-xs font-medium uppercase tracking-wider" style={{ color: C.muted }}>
              {progress.isBossPending ? `🔒 Boss Locked — Level ${progress.pendingLevel}` : `Next: Level ${progress.pendingLevel} Challenge`}
            </p>
            <p className="mt-1 text-sm" style={{ color: C.text }}>Keep training to unlock it.</p>
          </div>
        ) : progress.isBossPending && progress.boss ? (
          <button onClick={onBoss} className="flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-left" style={{ borderColor: `${C.boss}55`, backgroundColor: `${C.boss}0F` }}>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${C.boss}22` }}>
              <Swords size={22} color={C.boss} style={{ filter: `drop-shadow(0 0 5px ${C.boss})` }} />
            </div>
            <div className="flex-1">
              <p className="text-xs font-medium uppercase tracking-wider" style={{ color: C.boss }}>Boss Battle — {progress.boss.name}</p>
              <p className="text-sm" style={{ color: C.text }}>Defeat this to unlock Level {progress.pendingLevel}</p>
              {progress.isXpFrozen && <p className="mt-0.5 text-[11px]" style={{ color: C.boss }}>⏸ XP is paused until you defeat this boss</p>}
            </div>
            <ChevronRight size={18} style={{ color: C.muted }} />
          </button>
        ) : progress.challenge ? (
          <button onClick={onChallenge} className="flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-left" style={{ borderColor: `${C.xp}55`, backgroundColor: `${C.xp}0F` }}>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${C.xp}22` }}>
              <Trophy size={22} color={C.xp} style={{ filter: `drop-shadow(0 0 5px ${C.xp})` }} />
            </div>
            <div className="flex-1">
              <p className="text-xs font-medium uppercase tracking-wider" style={{ color: C.xp }}>Level Challenge — {progress.challenge.name}</p>
              <p className="text-sm" style={{ color: C.text }}>Complete this to unlock Level {progress.pendingLevel}</p>
            </div>
            <ChevronRight size={18} style={{ color: C.muted }} />
          </button>
        ) : null}
      </section>

      <section className="px-5 pt-6">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide" style={SG}>Your Progress</h2>
        <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <div className="flex items-center justify-between">
            <span className="text-sm" style={{ color: C.muted }}>Total XP</span>
            <span className="font-bold" style={{ color: C.xp, ...MO }}>{stats.xp_total.toLocaleString()}</span>
          </div>
          {!progress.isComplete && (
            <div className="mt-2">
              <div className="flex items-center justify-between">
                <span className="text-sm" style={{ color: C.muted }}>Left to next level</span>
                <span className="font-bold" style={{ color: progress.isUnlocked ? C.xp : C.text, ...MO }}>
                  {progress.isUnlocked ? `Lv ${progress.pendingLevel} unlocked` : `${Math.max(0, xpForLevel(progress.pendingLevel) - stats.xp_total).toLocaleString()} XP`}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: C.raised }}>
                <div className="h-full rounded-full" style={{
                  width: `${Math.round(Math.max(0, Math.min(1, (stats.xp_total - xpForLevel(stats.level)) / (xpForLevel(progress.pendingLevel) - xpForLevel(stats.level)))) * 100)}%`,
                  backgroundColor: C.xp,
                }} />
              </div>
            </div>
          )}
          <div className="mt-2 flex items-center justify-between">
            <span className="text-sm" style={{ color: C.muted }}>Longest streak</span>
            <span className="font-bold" style={{ color: C.text, ...MO }}>{stats.longest_streak} days</span>
          </div>
        </div>
      </section>

      <section className="px-5 pt-6">
        <button onClick={onFriends} className="flex w-full items-center justify-between rounded-2xl border px-5 py-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <span className="flex items-center gap-3">
            <Users size={20} color={C.xp} />
            <span className="text-sm font-bold" style={{ color: C.text, ...SG }}>Friends</span>
          </span>
          <ChevronRight size={18} style={{ color: C.muted }} />
        </button>
      </section>
    </div>
  );
}

/**
 * Weighted random order (Efraimidis–Spirakis): higher weight → likelier to come
 * first, but anything can still land anywhere, so generations keep varying.
 */
function weightedShuffle<T>(items: T[], weight: (item: T) => number): T[] {
  return items
    .map((item) => ({ item, key: -Math.log(1 - Math.random()) / Math.max(weight(item), 0.0001) }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.item);
}

/** How strongly to favour an exercise: never done = 1, done once ≈ 0.35, four times ≈ 0.09. */
function leastDoneWeight(ex: Exercise, records?: Record<string, ExerciseRecord>): number {
  const times = records?.[ex.id]?.times ?? 0;
  return Math.max(0.02, 1 / Math.pow(1 + times, 1.5));
}

/**
 * Picks a varied set of exercises for a generated workout, cycling through
 * distinct categories (squat, push, pull, hinge, carry, core, mobility,
 * conditioning) before ever repeating one — so a generated session doesn't
 * end up as e.g. three squat variants back to back just because they all
 * matched the equipment filter. Within that, exercises the user has done
 * least (per `records`) are favoured; `excludeIds` are never picked.
 */
function pickVariedExercises(pool: Exercise[], count: number, records?: Record<string, ExerciseRecord>, excludeIds?: Set<string>): Exercise[] {
  const candidates = excludeIds ? pool.filter((ex) => !excludeIds.has(ex.id)) : pool;
  if (candidates.length <= count) return weightedShuffle(candidates, (ex) => leastDoneWeight(ex, records));

  const byCategory = new Map<string, Exercise[]>();
  for (const ex of candidates) {
    if (!byCategory.has(ex.category)) byCategory.set(ex.category, []);
    byCategory.get(ex.category)!.push(ex);
  }
  // Weighted shuffle within each category: least-done first, still varied
  for (const [cat, group] of byCategory) {
    byCategory.set(cat, weightedShuffle(group, (ex) => leastDoneWeight(ex, records)));
  }

  // Category order is random too, leaning towards categories that still hold
  // an exercise the user has barely tried.
  const categories = weightedShuffle([...byCategory.keys()], (cat) => Math.max(...byCategory.get(cat)!.map((ex) => leastDoneWeight(ex, records))));

  const selected: Exercise[] = [];
  const usedIds = new Set<string>();
  let round = 0;

  // Round-robin across categories: take one from each category per round
  // before allowing any category to contribute a second exercise.
  while (selected.length < count && round < 10) {
    let addedThisRound = false;
    for (const cat of categories) {
      if (selected.length >= count) break;
      const group = byCategory.get(cat)!;
      const next = group[round];
      if (next && !usedIds.has(next.id)) {
        selected.push(next);
        usedIds.add(next.id);
        addedThisRound = true;
      }
    }
    if (!addedThisRound) break; // pool exhausted
    round++;
  }

  return selected;
}

// ─── Starred exercises (unlocked at Quest level 4) ───
const STAR_UNLOCK_LEVEL = 4;
const MAX_STARRED = 100;
// ─── Seasonal 'Special' exercises: unlocked by finishing a workout inside a date window ───
// One entry per exercises.unlock_key. The server re-checks the date and the workout (see db/special_exercises_*.sql).
const SPECIAL_UNLOCKS: Record<string, { rpc: string; inWindow: (month: number, day: number) => boolean; lockedText: string; unlockedText: string }> = {
  christmas: {
    rpc: 'claim_christmas_unlock',
    inWindow: (m, d) => m === 12 && d >= 24 && d <= 26,
    lockedText: 'Unlocks Dec 24–26: finish a workout',
    unlockedText: 'Santa Sack Toss is now in Exercises under Special. Merry Christmas!',
  },
  newyear: {
    rpc: 'claim_newyear_unlock',
    inWindow: (m, d) => (m === 12 && d === 31) || (m === 1 && d === 1),
    lockedText: 'Unlocks Dec 31–Jan 1: finish a workout',
    unlockedText: 'Midnight Press and Midnight Squat are now in Exercises under Special. Happy New Year!',
  },
};

// ─── Favorite workouts (unlocked at Quest level 9) ───
const FAVORITE_UNLOCK_LEVEL = 9;
const MAX_FAVORITES = 5;
interface FavoriteWorkout { id: string; name: string; exercise_ids: string[]; created_at: string }
const lastStarredKey = (userId: string) => `wodxp_last_starred_${userId}`;
function readLastStarred(userId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(lastStarredKey(userId));
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x: unknown) => typeof x === 'string') : []);
  } catch { return new Set(); }
}
function saveLastStarred(userId: string, ids: string[]) {
  try { window.localStorage.setItem(lastStarredKey(userId), JSON.stringify(ids)); } catch { /* storage unavailable */ }
}

/**
 * Generated workout with starred exercises mixed in: at most a third of the workout (1 for 10-30 min,
 * 2 for 45 min). Stars not done for the longest come first, and a starred exercise that was in the
 * previous generated workout sits this one out (unless too few other stars exist). The rest is
 * filled like before: varied, least-done first, without extra stars.
 */
function pickWithStars(pool: Exercise[], count: number, records: Record<string, ExerciseRecord>, starredIds: Set<string>, lastStarredIds: Set<string>): Exercise[] {
  const starredInPool = pool.filter((ex) => starredIds.has(ex.id));
  const maxStars = Math.max(1, Math.floor(count / 3));
  if (starredInPool.length === 0) return pickVariedExercises(pool, count, records);
  const longestAgo = (ex: Exercise) => records[ex.id]?.lastDate ?? ''; // '' = never done, sorts first
  const byOldest = (list: Exercise[]) => weightedShuffle(list, () => 1).sort((a, b) => longestAgo(a).localeCompare(longestAgo(b)));
  const rested = byOldest(starredInPool.filter((ex) => !lastStarredIds.has(ex.id)));
  const justDone = byOldest(starredInPool.filter((ex) => lastStarredIds.has(ex.id)));
  const stars = [...rested, ...justDone].slice(0, maxStars);
  const starIds = new Set(stars.map((s) => s.id));
  const rest = count - stars.length;
  let fill = pickVariedExercises(pool, rest, records, new Set(starredInPool.map((ex) => ex.id)));
  if (fill.length < rest) {
    const taken = new Set([...starIds, ...fill.map((f) => f.id)]);
    fill = [...fill, ...pickVariedExercises(pool, rest - fill.length, records, taken)];
  }
  return weightedShuffle([...stars, ...fill], () => 1);
}

/** Finds the full Exercise record matching a boss/challenge's exercise_name,
 *  so its illustration + step-by-step instructions can be shown on demand. */
function findExerciseByName(exercises: Exercise[], name: string | null | undefined): Exercise | null {
  if (!name) return null;
  return exercises.find((e) => e.name === name) ?? null;
}

function LevelChallengeScreen({ challenge, exercises, userId, onBack, onComplete, onFail }: {
  challenge: LevelChallenge; exercises: Exercise[]; userId: string; onBack: () => void;
  onComplete: (xpReward: number) => void; onFail: () => void;
}) {
  const [usedScaled, setUsedScaled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [viewing, setViewing] = useState<Exercise | null>(null);

  // Countdown timer: used for timed holds (target_duration_seconds, e.g. a
  // Plank) or as a "finish within" reference clock (time_cap_seconds) for
  // rep-based or combo challenges.
  const countdownFrom = challenge.target_duration_seconds ?? challenge.time_cap_seconds ?? null;
  const [timeLeft, setTimeLeft] = useState(countdownFrom ?? 0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerStarted, setTimerStarted] = useState(false);
  useWakeLock(timerRunning);

  React.useEffect(() => {
    if (!timerRunning || timeLeft <= 0) return;
    const id = setInterval(() => setTimeLeft((t) => Math.max(0, t - 1)), 1000);
    return () => clearInterval(id);
  }, [timerRunning, timeLeft]);
  React.useEffect(() => {
    if (timerRunning && countdownFrom && timeLeft === 0) holdSetDoneSignal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  const isCombo = challenge.structure != null && challenge.structure.length > 0;
  const linkedExercise = !isCombo ? findExerciseByName(exercises, challenge.exercise_name) : null;

  const handlePass = async () => {
    setSubmitting(true);
    const supabase = createClient();
    const { error } = await supabase.rpc('clear_level_challenge', {
      p_user_id: userId, p_level: challenge.level, p_used_scaled: usedScaled,
    });
    setSubmitting(false);
    if (!error) onComplete(challenge.xp_reward);
  };

  return (
    <div className="flex min-h-screen flex-col px-5 pb-8 pt-6" style={{ backgroundColor: C.bg }}>
      <button onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <ArrowLeft size={16} style={{ color: C.text }} />
      </button>

      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full" style={{ backgroundColor: `${C.xp}1A`, border: `2px solid ${C.xp}` }}>
          <Trophy size={28} style={{ color: C.xp }} />
        </div>
        <p className="mt-4 text-xs font-medium uppercase tracking-wider" style={{ color: C.xp }}>Level {challenge.level} Challenge</p>
        <h1 className="mt-1 text-2xl font-bold" style={SG}>{challenge.name}</h1>
        <p className="mt-3 max-w-sm text-base leading-relaxed" style={{ color: C.text }}>{challenge.description}</p>

        {isCombo && (
          <div className="mt-4 w-full max-w-sm rounded-2xl border p-4 text-left" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <ul className="flex flex-col gap-1.5">
              {challenge.structure!.map((ex, i) => {
                const linked = findExerciseByName(exercises, ex.exercise_name);
                return (
                  <li key={i}>
                    <button onClick={() => linked && setViewing(linked)} disabled={!linked}
                      className="flex w-full items-center justify-between text-left text-sm" style={{ color: C.text }}>
                      <span>{formatBossExercise(ex)}</span>
                      {linked && <ChevronRight size={14} style={{ color: C.mobility }} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {linkedExercise && (
          <button onClick={() => setViewing(linkedExercise)} className="mt-3 flex items-center gap-1.5 text-sm font-semibold" style={{ color: C.mobility }}>
            <ChevronRight size={14} /> How do I do this?
          </button>
        )}

        {countdownFrom != null && (
          <div className="mt-6 flex flex-col items-center">
            <p className="text-5xl font-bold" style={{ color: timeLeft === 0 && timerStarted ? C.boss : C.text, ...MO }}>{formatTimer(timeLeft)}</p>
            <p className="mt-1 text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>
              {challenge.target_duration_seconds != null ? 'Hold time' : 'Time cap'}
            </p>
            {!timerStarted ? (
              <button onClick={() => { setTimerStarted(true); setTimerRunning(true); }}
                className="mt-3 rounded-full px-6 py-2 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
                Start Exercise
              </button>
            ) : (
              <button onClick={() => setTimerRunning((r) => !r)} className="mt-3 rounded-full border px-6 py-2 text-sm font-bold" style={{ borderColor: C.border, color: C.text, ...SG }}>
                {timerRunning ? 'Pause' : 'Resume'}
              </button>
            )}
          </div>
        )}

        {challenge.scaled_description && (
          <label className="mt-6 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: C.border, backgroundColor: C.surface, color: C.text }}>
            <input type="checkbox" checked={usedScaled} onChange={(e) => setUsedScaled(e.target.checked)} className="h-4 w-4 rounded" style={{ accentColor: C.xp }} />
            Use scaled version: {challenge.scaled_description}
          </label>
        )}

        <p className="mt-4 text-xs" style={{ color: C.muted }}>Reward: <span style={{ color: C.xp, ...MO }}>+{challenge.xp_reward} XP</span></p>
      </div>

      <div className="flex flex-col gap-2">
        <LedBorderButton onClick={handlePass} disabled={submitting}
          className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold disabled:opacity-60"
          style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
          {submitting ? 'Saving…' : 'Pass'}
        </LedBorderButton>
        <button onClick={onFail} disabled={submitting} className="w-full rounded-2xl border py-3 text-sm font-bold disabled:opacity-60" style={{ borderColor: C.border, color: C.muted, ...SG }}>
          Fail — Try Again Later
        </button>
      </div>
      {viewing && <ExerciseDetailModal exercise={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function formatTimer(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Formats one line of a combo/boss structure, whichever unit it uses. */
function formatBossExercise(ex: BossExercise): string {
  if (ex.reps != null) return `${ex.reps} ${ex.exercise_name}`;
  if (ex.duration_seconds != null) return `${ex.duration_seconds} sec ${ex.exercise_name}`;
  return ex.exercise_name;
}

function BossBattleScreen({ boss, exercises, userId, onBack, onComplete }: {
  boss: BossBattle; exercises: Exercise[]; userId: string; onBack: () => void; onComplete: (result: { passed: boolean; medal: string | null; xpReward: number }) => void;
}) {
  const [phase, setPhase] = useState<'ready' | 'active' | 'submitting'>('ready');
  const [usedScaled, setUsedScaled] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [roundsDone, setRoundsDone] = useState(0);
  const [viewing, setViewing] = useState<Exercise | null>(null);
  useWakeLock(running);

  React.useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  const structure = usedScaled && boss.scaled_structure ? boss.scaled_structure : boss.structure;

  const submitAttempt = async (passed: boolean) => {
    setRunning(false);
    setPhase('submitting');
    const supabase = createClient();
    const { data: medal } = await supabase.rpc('attempt_boss_battle', {
      p_user_id: userId, p_level: boss.level, p_passed: passed,
      p_duration_seconds: passed ? elapsed : null, p_used_scaled: usedScaled,
    });
    onComplete({ passed, medal: medal ?? null, xpReward: passed ? boss.xp_reward : 0 });
  };

  if (phase === 'ready') {
    return (
      <div className="flex min-h-screen flex-col px-5 pb-8 pt-6" style={{ backgroundColor: C.bg }}>
        <button onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <ArrowLeft size={16} style={{ color: C.text }} />
        </button>
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <Swords size={40} color={C.boss} style={{ filter: `drop-shadow(0 0 8px ${C.boss})` }} />
          <p className="mt-3 text-xs font-medium uppercase tracking-wider" style={{ color: C.boss }}>Level {boss.level} Boss</p>
          <h1 className="mt-1 text-3xl font-bold" style={SG}>{boss.name}</h1>
          <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: C.text }}>{boss.description}</p>

          <div className="mt-6 w-full max-w-sm rounded-2xl border p-4 text-left" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: C.muted }}>{boss.rounds} Rounds</p>
            <ul className="mt-2 flex flex-col gap-1">
              {structure.map((ex, i) => {
                const linked = findExerciseByName(exercises, ex.exercise_name);
                return (
                  <li key={i}>
                    <button
                      onClick={() => linked && setViewing(linked)}
                      disabled={!linked}
                      className="flex w-full items-center justify-between text-left text-sm"
                      style={{ color: C.text }}
                    >
                      <span>{formatBossExercise(ex)}</span>
                      {linked && <ChevronRight size={14} style={{ color: C.mobility }} />}
                    </button>
                  </li>
                );
              })}
            </ul>
            {boss.time_cap_seconds && (
              <p className="mt-2 text-xs" style={{ color: C.muted }}>Recommended time cap: {formatTimer(boss.time_cap_seconds)}</p>
            )}
          </div>

          {boss.scaled_structure && (
            <label className="mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: C.border, backgroundColor: C.surface, color: C.text }}>
              <input type="checkbox" checked={usedScaled} onChange={(e) => setUsedScaled(e.target.checked)} className="h-4 w-4 rounded" style={{ accentColor: C.xp }} />
              Use scaled movements
            </label>
          )}

          <div className="mt-6 w-full max-w-sm rounded-2xl border p-4" style={{ borderColor: C.boss, backgroundColor: `${C.boss}0F` }}>
            <p className="text-sm font-bold" style={{ color: C.boss, ...SG }}>BOSS READY?</p>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: C.text }}>
              Train smart. Listen to your body and choose movements and weights that feel right for you. Good form beats speed.
            </p>
          </div>
        </div>
        <LedBorderButton onClick={() => { setPhase('active'); setRunning(true); }}
          className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold"
          style={{ backgroundColor: C.boss, color: '#1A0E0C', ...SG }}>
          <Swords size={20} /> Start Boss
        </LedBorderButton>
        {viewing && <ExerciseDetailModal exercise={viewing} onClose={() => setViewing(null)} />}
      </div>
    );
  }

  if (phase === 'submitting') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-5" style={{ backgroundColor: C.bg }}>
        <p className="text-sm" style={{ color: C.muted }}>Saving your result…</p>
      </div>
    );
  }

  // phase === 'active'
  return (
    <div className="flex min-h-screen flex-col px-5 pb-8 pt-6" style={{ backgroundColor: C.bg }}>
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <ArrowLeft size={16} style={{ color: C.text }} />
        </button>
        <p className="text-sm font-bold" style={{ color: C.boss, ...SG }}>{boss.name}</p>
        <div style={{ width: 36 }} />
      </div>

      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <p className="text-6xl font-bold" style={{ color: C.text, ...MO }}>{formatTimer(elapsed)}</p>
        <p className="mt-1 text-xs uppercase tracking-wider" style={{ color: C.muted }}>
          {running ? 'Running' : 'Paused'}{boss.time_cap_seconds ? ` · cap ${formatTimer(boss.time_cap_seconds)}` : ''}
        </p>

        <div className="mt-6 w-full max-w-sm rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <ul className="flex flex-col gap-1 text-left">
            {structure.map((ex, i) => {
              const linked = findExerciseByName(exercises, ex.exercise_name);
              return (
                <li key={i}>
                  <button
                    onClick={() => linked && setViewing(linked)}
                    disabled={!linked}
                    className="flex w-full items-center justify-between text-left text-sm"
                    style={{ color: C.text }}
                  >
                    <span>{formatBossExercise(ex)}</span>
                    {linked && <ChevronRight size={14} style={{ color: C.mobility }} />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="mt-6 flex items-center gap-4">
          <button onClick={() => setRoundsDone((r) => Math.max(0, r - 1))} className="flex h-10 w-10 items-center justify-center rounded-full border" style={{ borderColor: C.border, color: C.text }}><Minus size={16} /></button>
          <div className="text-center">
            <p className="text-3xl font-bold" style={{ color: C.xp, ...MO }}>{roundsDone} / {boss.rounds}</p>
            <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Rounds</p>
          </div>
          <button onClick={() => setRoundsDone((r) => Math.min(boss.rounds, r + 1))} className="flex h-10 w-10 items-center justify-center rounded-full border" style={{ borderColor: C.border, color: C.text }}><Plus size={16} /></button>
        </div>

        <button onClick={() => setRunning((r) => !r)} className="mt-4 rounded-full border px-6 py-2 text-sm font-bold" style={{ borderColor: C.border, color: C.text, ...SG }}>
          {running ? 'Pause' : 'Resume'}
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <button onClick={() => submitAttempt(true)} disabled={roundsDone < boss.rounds}
          className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold disabled:opacity-40"
          style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
          <Check size={20} strokeWidth={3} /> Boss Defeated
        </button>
        <button onClick={() => submitAttempt(false)} className="w-full rounded-2xl border py-3 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>
          Stop — Try Again Later
        </button>
      </div>
      {viewing && <ExerciseDetailModal exercise={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function ChallengeResultScreen({ xpEarned, onHome }: { xpEarned: number; onHome: () => void }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 text-center" style={{ backgroundColor: C.bg }}>
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full" style={{ backgroundColor: `${C.xp}1F`, border: `2px solid ${C.xp}`, boxShadow: `0 0 24px ${C.xp}66` }}>
        <Trophy size={44} style={{ color: C.xp }} />
      </div>
      <h1 className="text-3xl font-bold" style={SG}>Challenge Complete!</h1>
      <p className="mt-2" style={{ color: C.muted }}>Level unlocked.</p>
      <div className="mt-8 w-full rounded-2xl border p-5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <p className="text-sm" style={{ color: C.muted }}>XP earned</p>
        <p className="mt-1 text-4xl font-bold" style={{ color: C.xp, ...MO }}>+<NumberRoll value={xpEarned} duration={0.8} /></p>
      </div>
      <button onClick={onHome} className="mt-8 w-full rounded-2xl py-4 text-lg font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
        Back to Home
      </button>
    </div>
  );
}

/**
 * Wraps content that should reveal `delayMs` after the parent screen
 * mounts — the building block behind every staged reward sequence
 * (Boss Defeated, Level Up, etc.), per spec section 21's shared
 * "RewardReveal" architecture. Each stage fades + rises into place.
 */
function RevealStage({ children, delayMs, className }: { children: React.ReactNode; delayMs: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: delayMs / 1000, duration: 0.4, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
}

function BossResultScreen({ result, bossName, onHome }: {
  result: { passed: boolean; medal: string | null; xpReward: number }; bossName: string; onHome: () => void;
}) {
  const medalEmoji = result.medal === 'gold' ? '🥇' : result.medal === 'silver' ? '🥈' : result.medal === 'bronze' ? '🥉' : null;

  if (!result.passed) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-5 text-center" style={{ backgroundColor: C.bg }}>
        <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full" style={{ backgroundColor: `${C.border}66`, border: `2px solid ${C.border}` }}>
          <Swords size={44} style={{ color: C.muted }} />
        </div>
        <h1 className="text-3xl font-bold" style={SG}>Boss Survived</h1>
        <p className="mt-2" style={{ color: C.muted }}>{bossName}</p>
        <p className="mt-8 max-w-sm text-sm leading-relaxed" style={{ color: C.text }}>
          No XP lost, no progress removed. You'll get it next time — try again whenever you're ready.
        </p>
        <button onClick={onHome} className="mt-8 w-full rounded-2xl py-4 text-lg font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
          Back to Home
        </button>
      </div>
    );
  }

  // Boss Defeated — WODXP's flagship reward moment, staged per spec
  // section 23: icon -> "BOSS" -> "DEFEATED" scale-pop -> medal rotateY
  // reveal -> XP count-up -> CTA. ~1.5s total, darker backdrop throughout.
  return (
    <motion.div
      className="flex min-h-screen flex-col items-center justify-center px-5 text-center"
      initial={{ backgroundColor: '#0D0D0D' }}
      animate={{ backgroundColor: '#050505' }}
      transition={{ duration: 0.3 }}
    >
      <RevealStage delayMs={0}>
        <div className="flex h-24 w-24 items-center justify-center rounded-full" style={{ backgroundColor: `${C.boss}1F`, border: `2px solid ${C.boss}`, boxShadow: `0 0 24px ${C.boss}66` }}>
          <Swords size={44} style={{ color: C.boss }} />
        </div>
      </RevealStage>

      <RevealStage delayMs={150}>
        <p className="mt-6 text-sm font-bold uppercase tracking-[0.3em]" style={{ color: C.boss }}>{bossName}</p>
      </RevealStage>

      <motion.h1
        className="mt-1 text-4xl font-bold"
        style={{ ...SG, color: C.text }}
        initial={{ scale: 0.75, opacity: 0 }}
        animate={{ scale: [0.75, 1.06, 1], opacity: 1 }}
        transition={{ delay: 0.3, duration: 0.5, ease: 'easeOut' }}
      >
        DEFEATED
      </motion.h1>

      {medalEmoji && (
        <motion.div
          className="mt-6 text-6xl"
          initial={{ rotateY: -90, scale: 0.6, opacity: 0 }}
          animate={{ rotateY: 0, scale: 1, opacity: 1 }}
          transition={{ delay: 0.55, duration: 0.5, ease: 'easeOut' }}
          style={{ perspective: 400 }}
        >
          {medalEmoji}
        </motion.div>
      )}

      <RevealStage delayMs={800}>
        <div className="mt-6 w-full rounded-2xl border p-5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="text-sm" style={{ color: C.muted }}>XP earned</p>
          <p className="mt-1 text-4xl font-bold" style={{ color: C.xp, ...MO }}>+<NumberRoll value={result.xpReward} duration={0.8} /></p>
          <p className="mt-2 text-sm font-bold" style={{ color: C.xp, ...SG }}>LEVEL UNLOCKED</p>
        </div>
      </RevealStage>

      <RevealStage delayMs={1100} className="mt-8 w-full">
        <LedBorderButton onClick={onHome} className="w-full rounded-2xl py-4 text-lg font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
          Continue
        </LedBorderButton>
      </RevealStage>
    </motion.div>
  );
}

/**
 * WOD XP tab — 15 classic CrossFit benchmark WODs as an optional side
 * track, separate from the main Level/Boss progression. Locked slots
 * (overall level hasn't reached their unlock_level yet) render dimmed
 * with a dark overlay; unlocked ones render clearly and are tappable.
 */
function WodXpScreen({ stats, classicWods, summary, wodMedals, onOpenWod, premiumLocked, onLockedTap, onEnterCode }: {
  stats: UserStats; classicWods: ClassicWod[]; summary: { completed: number; gold: number; silver: number; bronze: number };
  wodMedals: Record<number, string>; onOpenWod: (wod: ClassicWod) => void;
  premiumLocked: boolean; onLockedTap: () => void; onEnterCode: () => void;
}) {
  // Title tiers by gold-medal count — "WOD Master" and "Legend of the Box"
  // are the two named tiers from the spec; the ones in between are a
  // reasonable interpolation to fill the gap.
  const title =
    summary.gold >= 15 ? 'Legend of the Box' :
    summary.gold >= 10 ? 'Elite Athlete' :
    summary.gold >= 5 ? 'WOD Master' :
    summary.gold >= 1 ? 'Challenger' : null;

  return (
    <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
      <header className="px-5 pt-6 pb-4">
        <p className="text-xs uppercase tracking-wider" style={{ color: C.conditioning }}>Side Track</p>
        <h1 className="text-2xl font-bold" style={SG}>WOD XP</h1>
        <p className="mt-1 text-sm" style={{ color: C.muted }}>
          15 classic benchmark workouts. Optional — clearing these never blocks your main progression.
        </p>
      </header>

      {premiumLocked && <PremiumLockBanner feature="WOD XP" onEnterCode={onEnterCode} />}
      <div className="px-5">
        <div className="rounded-2xl border p-4" style={{ borderColor: `${C.conditioning}55`, backgroundColor: `${C.conditioning}0F` }}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Completed</p>
              <p className="text-lg font-bold" style={{ color: C.text, ...MO }}>{summary.completed} / 15</p>
            </div>
            <div className="flex gap-3 text-center">
              <div><p className="text-lg font-bold" style={{ color: '#FFD700', ...MO }}>{summary.gold}</p><p className="text-[9px] uppercase" style={{ color: C.muted }}>Gold</p></div>
              <div><p className="text-lg font-bold" style={{ color: '#C0C0C0', ...MO }}>{summary.silver}</p><p className="text-[9px] uppercase" style={{ color: C.muted }}>Silver</p></div>
              <div><p className="text-lg font-bold" style={{ color: '#CD7F32', ...MO }}>{summary.bronze}</p><p className="text-[9px] uppercase" style={{ color: C.muted }}>Bronze</p></div>
            </div>
          </div>
          {title && (
            <p className="mt-3 border-t pt-3 text-center text-sm font-bold" style={{ borderColor: `${C.conditioning}33`, color: C.conditioning, ...SG }}>
              🏆 {title}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 px-5">
        {classicWods.map((wod) => {
          const isUnlocked = stats.level >= wod.unlock_level;
          const medal = wodMedals[wod.slot]; // 'gold' | 'silver' | 'bronze' | undefined
          const medalColor = medal === 'gold' ? '#FFD700' : medal === 'silver' ? '#C0C0C0' : medal === 'bronze' ? '#CD7F32' : null;
          const medalEmoji = medal === 'gold' ? '🥇' : medal === 'silver' ? '🥈' : medal === 'bronze' ? '🥉' : null;
          return (
            <motion.button
              key={wod.slot}
              onClick={() => { if (isUnlocked && wod.is_ready) { if (premiumLocked) onLockedTap(); else onOpenWod(wod); } }}
              disabled={!isUnlocked || !wod.is_ready}
              className="relative flex items-center gap-3 overflow-hidden rounded-2xl border p-4 text-left"
              style={{
                borderColor: medalColor ? `${medalColor}66` : isUnlocked ? `${C.conditioning}55` : C.border,
                backgroundColor: medalColor ? `${medalColor}12` : isUnlocked ? `${C.conditioning}0F` : C.surface,
              }}
              animate={{ y: isUnlocked ? 0 : 0, scale: 1 }}
              whileTap={isUnlocked && wod.is_ready ? { scale: 0.98 } : undefined}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            >
              <motion.div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: medalColor ? `${medalColor}22` : isUnlocked ? `${C.conditioning}22` : C.raised }}
                animate={{ rotate: isUnlocked ? 0 : 0 }}>
                {medalEmoji ? (
                  <motion.span key="medal" className="text-2xl" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}>
                    {medalEmoji}
                  </motion.span>
                ) : isUnlocked ? (
                  <motion.span key="unlocked" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}>
                    <Award size={22} color={C.conditioning} style={{ filter: `drop-shadow(0 0 5px ${C.conditioning})` }} />
                  </motion.span>
                ) : (
                  <Lock size={20} style={{ color: C.muted }} />
                )}
              </motion.div>
              <div className="flex-1">
                <p className="font-bold" style={{ color: isUnlocked ? C.text : C.muted, ...SG }}>
                  {isUnlocked ? wod.name : `Unlocks at Lv ${wod.unlock_level}`}
                </p>
                <p className="text-xs" style={{ color: C.muted }}>
                  {isUnlocked
                    ? (wod.is_ready
                        ? (medal ? `${medal.charAt(0).toUpperCase() + medal.slice(1)} medal earned` : (wod.format_label ?? 'Tap to view'))
                        : 'Coming soon')
                    : `Reach Quest Lv ${wod.unlock_level} to unlock`}
                </p>
              </div>
              {isUnlocked && wod.is_ready && (premiumLocked ? <Lock size={16} style={{ color: C.boss }} /> : <ChevronRight size={18} style={{ color: C.muted }} />)}

              {/* Dim overlay for locked slots — retracts/fades on unlock
                  instead of just disappearing, per spec section 26. */}
              <motion.div
                className="pointer-events-none absolute inset-0"
                initial={false}
                animate={{ opacity: isUnlocked ? (premiumLocked && wod.is_ready ? 0.45 : 0) : 1 }}
                transition={{ duration: 0.5 }}
                style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}
              />
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}

function formatScoreLabel(scoringType: 'time' | 'rounds' | 'points'): string {
  return scoringType === 'time' ? 'Time' : scoringType === 'rounds' ? 'Rounds' : 'Points';
}

function WodDetailScreen({ wod, exercises, userId, onBack, onComplete, onPremiumRequired }: {
  wod: ClassicWod; exercises: Exercise[]; userId: string; onBack: () => void;
  onComplete: (result: { medal: string | null; scoreValue: number }) => void;
  onPremiumRequired: () => void;
}) {
  const [phase, setPhase] = useState<'ready' | 'active' | 'submitting'>('ready');
  const [viewing, setViewing] = useState<Exercise | null>(null);

  // Time-scored: count UP (lower final time = better medal).
  // Rounds/points-scored: count DOWN from the fixed work window.
  const isCountUp = wod.scoring_type === 'time';
  const startValue = isCountUp ? 0 : (wod.amrap_duration_seconds ?? 0);
  const [elapsed, setElapsed] = useState(startValue);
  const [running, setRunning] = useState(false);
  const [scoreCount, setScoreCount] = useState(0); // rounds or points, manually tracked
  const [showAbortConfirm, setShowAbortConfirm] = useState(false);
  useWakeLock(running);

  // Backing out mid-WOD needs a courtesy check — unlike the regular workout
  // flow, there's no XP at stake here (WODs are medal-only), so the message
  // is about losing this attempt's chance at a medal, not XP.
  const handleWodBackPress = () => {
    if (phase === 'active') {
      setRunning(false);
      setShowAbortConfirm(true);
    } else {
      onBack();
    }
  };

  React.useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setElapsed((t) => (isCountUp ? t + 1 : Math.max(0, t - 1)));
    }, 1000);
    return () => clearInterval(id);
  }, [running, isCountUp]);

  const submitAttempt = async (finalScore: number) => {
    setRunning(false);
    setPhase('submitting');
    const supabase = createClient();
    const { data: medal, error: wodErr } = await supabase.rpc('attempt_classic_wod', {
      p_user_id: userId, p_slot: wod.slot, p_score_value: finalScore,
    });
    if (wodErr && String(wodErr.message).includes('premium_required')) { onPremiumRequired(); return; }
    onComplete({ medal: medal ?? null, scoreValue: finalScore });
  };

  const medalColor = { gold: '#FFD700', silver: '#C0C0C0', bronze: '#CD7F32' };
  const typeColor = wod.wod_type === 'Hero' ? C.boss : wod.wod_type === 'Benchmark' ? C.mobility : C.conditioning;

  if (phase === 'ready') {
    return (
      <div className="flex min-h-screen flex-col px-5 pb-8 pt-6" style={{ backgroundColor: C.bg }}>
        <button onClick={handleWodBackPress} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <ArrowLeft size={16} style={{ color: C.text }} />
        </button>
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <Award size={40} color={C.conditioning} style={{ filter: `drop-shadow(0 0 8px ${C.conditioning})` }} />
          <div className="mt-3 flex items-center gap-2">
            {wod.wod_type && <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ backgroundColor: `${typeColor}22`, color: typeColor }}>{wod.wod_type}</span>}
            {wod.difficulty_tier && <span className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>{wod.difficulty_tier}</span>}
          </div>
          <h1 className="mt-1 text-3xl font-bold" style={SG}>{wod.name}</h1>
          <p className="mt-1 text-sm font-semibold" style={{ color: C.conditioning }}>{wod.format_label}</p>
          <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: C.text }}>{wod.description}</p>

          <div className="mt-6 w-full max-w-sm rounded-2xl border p-4 text-left" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <ul className="flex flex-col gap-1.5">
              {(wod.structure ?? []).map((ex, i) => {
                const linked = findExerciseByName(exercises, ex.exercise_name);
                return (
                  <li key={i}>
                    <button onClick={() => linked && setViewing(linked)} disabled={!linked}
                      className="flex w-full items-center justify-between text-left text-sm" style={{ color: C.text }}>
                      <span>{formatBossExercise(ex)}</span>
                      {linked && <ChevronRight size={14} style={{ color: C.mobility }} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="mt-4 w-full max-w-sm rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: C.muted }}>Medals</p>
            <div className="mt-2 flex justify-around text-center text-xs">
              <div><p style={{ color: medalColor.gold }}>🥇 Gold</p><p style={{ color: C.muted, ...MO }}>{wod.scoring_type === 'time' ? `< ${formatTimer(wod.medal_gold_value ?? 0)}` : `${wod.medal_gold_value}+`}</p></div>
              <div><p style={{ color: medalColor.silver }}>🥈 Silver</p><p style={{ color: C.muted, ...MO }}>{wod.scoring_type === 'time' ? `< ${formatTimer(wod.medal_silver_value ?? 0)}` : `${wod.medal_silver_value}+`}</p></div>
              <div><p style={{ color: medalColor.bronze }}>🥉 Bronze</p><p style={{ color: C.muted, ...MO }}>{wod.scoring_type === 'time' ? `< ${formatTimer(wod.medal_bronze_value ?? 0)}` : `${wod.medal_bronze_value}+`}</p></div>
            </div>
          </div>

          <div className="mt-4 w-full max-w-sm rounded-2xl border p-4" style={{ borderColor: C.conditioning, backgroundColor: `${C.conditioning}0F` }}>
            <p className="text-sm font-bold" style={{ color: C.conditioning, ...SG }}>Optional & harder than Boss Challenges</p>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: C.text }}>Train smart. Scale movements or weight as needed — earning any medal is a real achievement.</p>
          </div>
        </div>
        <LedBorderButton onClick={() => { setPhase('active'); setRunning(true); }}
          className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold"
          style={{ backgroundColor: C.conditioning, color: '#1A0E0C', ...SG }}>
          <Award size={20} /> Start {wod.name}
        </LedBorderButton>
        {viewing && <ExerciseDetailModal exercise={viewing} onClose={() => setViewing(null)} />}
      </div>
    );
  }

  if (phase === 'submitting') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-5" style={{ backgroundColor: C.bg }}>
        <p className="text-sm" style={{ color: C.muted }}>Saving your result…</p>
      </div>
    );
  }

  // phase === 'active'
  return (
    <div className="flex min-h-screen flex-col px-5 pb-8 pt-6" style={{ backgroundColor: C.bg }}>
      <div className="flex items-center justify-between">
        <button onClick={handleWodBackPress} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <ArrowLeft size={16} style={{ color: C.text }} />
        </button>
        <p className="text-sm font-bold" style={{ color: C.conditioning, ...SG }}>{wod.name}</p>
        <div style={{ width: 36 }} />
      </div>

      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <p className="text-6xl font-bold" style={{ color: C.text, ...MO }}>{formatTimer(elapsed)}</p>
        <p className="mt-1 text-xs uppercase tracking-wider" style={{ color: C.muted }}>
          {isCountUp ? 'Elapsed' : 'Time remaining'}
        </p>

        {!isCountUp && (
          <div className="mt-6 flex items-center gap-4">
            <button onClick={() => setScoreCount((r) => Math.max(0, r - 1))} className="flex h-10 w-10 items-center justify-center rounded-full border" style={{ borderColor: C.border, color: C.text }}><Minus size={16} /></button>
            <div className="text-center">
              <p className="text-3xl font-bold" style={{ color: C.conditioning, ...MO }}>{scoreCount}</p>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>{formatScoreLabel(wod.scoring_type)}</p>
            </div>
            <button onClick={() => setScoreCount((r) => r + 1)} className="flex h-10 w-10 items-center justify-center rounded-full border" style={{ borderColor: C.border, color: C.text }}><Plus size={16} /></button>
          </div>
        )}

        <button onClick={() => setRunning((r) => !r)} className="mt-4 rounded-full border px-6 py-2 text-sm font-bold" style={{ borderColor: C.border, color: C.text, ...SG }}>
          {running ? 'Pause' : 'Resume'}
        </button>
      </div>

      <button onClick={() => submitAttempt(isCountUp ? elapsed : scoreCount)}
        className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold"
        style={{ backgroundColor: C.conditioning, color: '#1A0E0C', ...SG }}>
        <Check size={20} strokeWidth={3} /> Finish & Submit
      </button>
      {showAbortConfirm && (
        <SafeModalShell>
          <div className="w-full max-w-sm rounded-3xl border p-6 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <img src="/icon-512.png" alt="WODXP" className="mx-auto h-16 w-16 rounded-2xl" />
            <h2 className="mt-4 text-lg font-bold" style={SG}>Give up already?</h2>
            <p className="mt-1 text-sm" style={{ color: C.muted }}>
              You're mid-WOD — leaving now means no medal for this attempt. Your best time stays whatever you've already earned.
            </p>
            <div className="mt-6 flex flex-col gap-2">
              <LedBorderButton onClick={() => { setShowAbortConfirm(false); setRunning(true); }}
                className="rounded-2xl py-3.5 text-sm font-bold" style={{ backgroundColor: C.conditioning, color: '#1A0E0C', ...SG }}>
                Keep Going
              </LedBorderButton>
              <button onClick={onBack} className="rounded-2xl border py-3.5 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>
                I&apos;m tired, maybe next time
              </button>
            </div>
          </div>
        </SafeModalShell>
      )}
    </div>
  );
}

function WodResultScreen({ result, wod, onHome }: {
  result: { medal: string | null; scoreValue: number }; wod: ClassicWod; onHome: () => void;
}) {
  const medalEmoji = result.medal === 'gold' ? '🥇' : result.medal === 'silver' ? '🥈' : result.medal === 'bronze' ? '🥉' : null;
  const scoreDisplay = wod.scoring_type === 'time' ? formatTimer(result.scoreValue) : `${result.scoreValue} ${formatScoreLabel(wod.scoring_type).toLowerCase()}`;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 text-center" style={{ backgroundColor: C.bg }}>
      <motion.div
        className="mb-6 flex h-24 w-24 items-center justify-center rounded-full"
        style={{ backgroundColor: result.medal ? `${C.conditioning}1F` : `${C.border}66`, border: `2px solid ${result.medal ? C.conditioning : C.border}`, perspective: 400 }}
        initial={{ rotateY: medalEmoji ? -90 : 0, scale: medalEmoji ? 0.6 : 1, opacity: 0 }}
        animate={{ rotateY: 0, scale: 1, opacity: 1 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
      >
        {medalEmoji ? <span className="text-5xl">{medalEmoji}</span> : <Award size={44} style={{ color: C.muted }} />}
      </motion.div>
      <h1 className="text-3xl font-bold" style={SG}>{result.medal ? `${wod.name} Complete!` : `${wod.name} Logged`}</h1>
      <p className="mt-2" style={{ color: C.muted }}>Your score: <span style={MO}>{scoreDisplay}</span></p>

      {!result.medal && (
        <p className="mt-4 max-w-sm text-sm leading-relaxed" style={{ color: C.text }}>
          No medal this time — but your attempt is saved. Come back and try to beat it whenever you're ready.
        </p>
      )}

      <button onClick={onHome} className="mt-8 w-full rounded-2xl py-4 text-lg font-bold" style={{ backgroundColor: C.conditioning, color: '#1A0E0C', ...SG }}>
        Back to WOD XP
      </button>
    </div>
  );
}

function GeneratorScreen({ exercises, totalExerciseCount, records, userId, starredIds, favorites, favUnlocked, onStartFavorite, onDeleteFavorite, onBack, onStart }: { favorites: FavoriteWorkout[]; favUnlocked: boolean; onStartFavorite: (fav: FavoriteWorkout) => boolean; onDeleteFavorite: (id: string) => void; exercises: Exercise[]; totalExerciseCount: number; records: Record<string, ExerciseRecord>; userId: string; starredIds: Set<string>; onBack: () => void; onStart: (exs: Exercise[], durationMinutes: number, pool: Exercise[], mixed: boolean) => void }) {
  const [equipment, setEquipment] = useState<Set<'kettlebell' | 'dumbbell' | 'bodyweight'>>(
    new Set(['kettlebell', 'dumbbell', 'bodyweight'])
  );
  const [goal, setGoal] = useState<'strength' | 'conditioning' | 'mobility' | 'mixed'>('mixed');
  const [favNote, setFavNote] = useState<string | null>(null);
  const [confirmDeleteFav, setConfirmDeleteFav] = useState<string | null>(null);
  const [duration, setDuration] = useState<10 | 20 | 30 | 45>(20);
  const [focus, setFocus] = useState<'full' | 'upper' | 'lower'>('full');
  const [emptyMsg, setEmptyMsg] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);

  const toggleEquipment = (eq: 'kettlebell' | 'dumbbell' | 'bodyweight') => {
    setEquipment((prev) => {
      const next = new Set(prev);
      if (next.has(eq)) {
        if (next.size > 1) next.delete(eq); // always keep at least one selected
      } else {
        next.add(eq);
      }
      return next;
    });
  };

  const handleGenerate = () => {
    // Brief "BUILDING YOUR WOD..." beat per spec section 13 — the pool is
    // computed immediately, but onStart is deferred ~750ms so the pulse
    // sequence has time to play instead of instantly jumping to Safety.
    // Match on the equipment the exercise is SHOWN with (kettlebell wins for the two
    // exercises tagged for both), so a dumbbell-only session never contains a "KB" card.
    // Focus: Upper = upper + core, Lower = lower + core, Full = everything (no silent fallback to other regions).
    const equipmentPool = exercises
      .filter((ex) => equipment.has(pickPrimaryEquipment(ex.equipment)))
      .filter((ex) => focus === 'full' || ex.body_region === focus || ex.body_region === 'core');
    if (equipmentPool.length === 0) {
      setEmptyMsg(`No ${focus} body exercises unlocked for this equipment yet. Try another equipment, or Full body.`);
      return;
    }
    setEmptyMsg(null);
    setBuilding(true);
    const pool = goal === 'mixed' ? equipmentPool : equipmentPool.filter((ex) => ex.primary_attribute === goal);
    const count = duration <= 10 ? 3 : duration <= 20 ? 4 : duration <= 30 ? 5 : 6;
    const usedPool = pool.length > 0 ? pool : equipmentPool;
    const picked = starredIds.size > 0
      ? pickWithStars(usedPool, count, records, starredIds, readLastStarred(userId))
      : pickVariedExercises(usedPool, count, records);
    if (starredIds.size > 0) saveLastStarred(userId, picked.filter((ex) => starredIds.has(ex.id)).map((ex) => ex.id));
    setTimeout(() => onStart(picked, duration, pool.length > 0 ? pool : equipmentPool, goal === 'mixed'), 750);
  };

  const Opt = <T extends string | number>({ label, val, cur, set }: { label: string; val: T; cur: T; set: (v: T) => void }) => (
    <button onClick={() => set(val)} className="flex-1 rounded-xl border py-3 text-sm font-semibold"
      style={{ borderColor: cur === val ? C.xp : C.border, backgroundColor: cur === val ? `${C.xp}1A` : C.surface, color: cur === val ? C.xp : C.text, ...SG }}>
      {label}
    </button>
  );

  const ToggleOpt = ({ label, active, onClick, color }: { label: string; active: boolean; onClick: () => void; color: string }) => (
    <button onClick={onClick} className="flex-1 rounded-xl border py-3 text-sm font-semibold"
      style={{ borderColor: active ? color : C.border, backgroundColor: active ? `${color}1A` : C.surface, color: active ? color : C.text, ...SG }}>
      {label}
    </button>
  );

  return (
    <div className="min-h-screen px-5 pb-28 pt-6" style={{ backgroundColor: C.bg }}>
      <div className="mb-6 flex items-center gap-3">
        <button onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}><ArrowLeft size={16} style={{ color: C.text }} /></button>
        <div>
          <h1 className="text-2xl font-bold" style={SG}>Generate Workout</h1>
          <p className="flex items-center gap-1.5 text-xs" style={{ color: C.muted }}>
            <Sparkles size={11} style={{ color: C.mobility }} />
            <span style={MO}>{exercises.length}</span> of <span style={MO}>{totalExerciseCount}</span> movements unlocked
          </p>
          <p className="mt-0.5 text-[11px]" style={{ color: C.muted }}>Favours moves you&apos;ve done least — new ones come first.</p>
        </div>
      </div>
      <div className="flex flex-col gap-6">
        {!favUnlocked ? (
          <div className="flex items-center gap-2 rounded-xl border px-4 py-3" style={{ borderColor: C.border, backgroundColor: C.surface, color: C.muted }}>
            <Star size={14} /> <span className="text-xs font-semibold" style={SG}>Favorite workouts · Unlocks at level {FAVORITE_UNLOCK_LEVEL}</span>
          </div>
        ) : (
          <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wider" style={{ color: C.muted }}>
              <Star size={14} style={{ color: C.xp }} /> Favorite workouts <span style={MO}>({favorites.length}/{MAX_FAVORITES})</span>
            </p>
            {favorites.length === 0 ? (
              <p className="text-xs" style={{ color: C.muted }}>Finish a workout and tap Save as favorite to repeat it here.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {favorites.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2" style={{ borderColor: C.border }}>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold" style={SG}>{f.name}</p>
                      <p className="text-[11px]" style={{ color: C.muted }}>{f.exercise_ids.length} exercises</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button onClick={() => { setConfirmDeleteFav(confirmDeleteFav === f.id ? null : f.id); }} aria-label="Delete favorite" className="rounded-lg border p-1.5" style={{ borderColor: confirmDeleteFav === f.id ? C.conditioning : C.border, color: confirmDeleteFav === f.id ? C.conditioning : C.muted }}>
                        <Trash2 size={14} />
                      </button>
                      {confirmDeleteFav === f.id ? (
                        <button onClick={() => { onDeleteFavorite(f.id); setConfirmDeleteFav(null); }} className="rounded-lg px-3 py-1.5 text-xs font-bold" style={{ backgroundColor: C.conditioning, color: '#1A0A00', ...SG }}>Delete</button>
                      ) : (
                        <button onClick={() => { setFavNote(null); if (!onStartFavorite(f)) setFavNote('None of the exercises in that workout are available right now.'); }} className="rounded-lg px-3 py-1.5 text-xs font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Start</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {favNote && <p className="mt-2 text-xs" style={{ color: C.conditioning }}>{favNote}</p>}
          </div>
        )}
        <div>
          <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wider" style={{ color: C.muted }}>
            <span style={{ color: C.kettlebell }}>●</span> Equipment <span className="normal-case" style={{ color: C.muted }}>(tap to select any combination)</span>
          </p>
          <div className="flex gap-2">
            <ToggleOpt label="Kettlebell" color={EQUIPMENT_COLORS.kettlebell} active={equipment.has('kettlebell')} onClick={() => toggleEquipment('kettlebell')} />
            <ToggleOpt label="Dumbbell" color={EQUIPMENT_COLORS.dumbbell} active={equipment.has('dumbbell')} onClick={() => toggleEquipment('dumbbell')} />
            <ToggleOpt label="Bodyweight" color={EQUIPMENT_COLORS.bodyweight} active={equipment.has('bodyweight')} onClick={() => toggleEquipment('bodyweight')} />
          </div>
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wider" style={{ color: C.muted }}><Dumbbell size={14} /> Focus</p>
          <div className="flex gap-2">
            <Opt label="Full body" val="full" cur={focus} set={setFocus} />
            <Opt label="Upper body" val="upper" cur={focus} set={setFocus} />
            <Opt label="Lower body" val="lower" cur={focus} set={setFocus} />
          </div>
          {emptyMsg && <p className="mt-2 text-xs" style={{ color: C.conditioning }}>{emptyMsg}</p>}
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wider" style={{ color: C.muted }}><Target size={14} /> Goal</p>
          <div className="flex gap-2">
            <Opt label="Strength" val="strength" cur={goal} set={setGoal} />
            <Opt label="Endurance" val="conditioning" cur={goal} set={setGoal} />
            <Opt label="Mobility" val="mobility" cur={goal} set={setGoal} />
            <Opt label="Mixed" val="mixed" cur={goal} set={setGoal} />
          </div>
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wider" style={{ color: C.muted }}><Clock size={14} /> Duration</p>
          <div className="flex gap-2">
            <Opt label="10 min" val={10} cur={duration} set={setDuration} />
            <Opt label="20 min" val={20} cur={duration} set={setDuration} />
            <Opt label="30 min" val={30} cur={duration} set={setDuration} />
            <Opt label="45 min" val={45} cur={duration} set={setDuration} />
          </div>
        </div>
      </div>
      <div className="fixed bottom-0 left-0 right-0 border-t px-5 py-4" style={{ backgroundColor: C.bg, borderColor: C.border }}>
        <LedBorderButton onClick={handleGenerate} disabled={building} className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold"
          style={{ backgroundColor: C.xp, color: '#04140A', ...SG, boxShadow: `0 0 20px ${C.xp}55` }}>
          <Sparkles size={20} /> Generate
        </LedBorderButton>
      </div>
      {building && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center" style={{ backgroundColor: 'rgba(13,13,13,0.92)' }}>
          <motion.p className="text-sm font-bold uppercase tracking-[0.3em]" style={{ color: C.text, ...SG }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            Building your WOD...
          </motion.p>
          <div className="mt-6 flex gap-3">
            {[{ label: 'Strength', color: C.strength }, { label: 'Mobility', color: C.mobility }, { label: 'Conditioning', color: C.conditioning }].map((a, i) => (
              <motion.span
                key={a.label}
                className="rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider"
                style={{ backgroundColor: `${a.color}22`, color: a.color }}
                initial={{ opacity: 0.3, scale: 0.9 }}
                animate={{ opacity: [0.3, 1, 0.3], scale: [0.9, 1.06, 0.9] }}
                transition={{ duration: 0.75, delay: i * 0.2, repeat: Infinity, repeatDelay: 0.15 }}
              >
                {a.label}
              </motion.span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SafetyNoticeScreen({ onBack, onContinue }: { onBack: () => void; onContinue: () => void }) {
  const [dontShowAgain, setDontShowAgain] = useState(false);

  const handleContinue = () => {
    if (dontShowAgain && typeof window !== 'undefined') {
      window.localStorage.setItem('wodxp_skip_safety_notice', '1');
    }
    onContinue();
  };

  return (
    <div className="flex min-h-screen flex-col px-5 pb-8 pt-6" style={{ backgroundColor: C.bg }}>
      <button onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <ArrowLeft size={16} style={{ color: C.text }} />
      </button>

      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full" style={{ backgroundColor: `${C.xp}1A`, border: `2px solid ${C.xp}` }}>
          <span style={{ color: C.xp, fontSize: 28, fontWeight: 700 }}>!</span>
        </div>
        <h1 className="mt-6 text-2xl font-bold" style={SG}>Before you start</h1>
        <p className="mt-4 max-w-sm text-base leading-relaxed" style={{ color: C.text }}>
          Listen to your body. Choose weights and movements that feel right for you. Focus on good form,
          stay in control, and adjust or stop an exercise if you feel pain or discomfort.
        </p>
        <p className="mt-4 max-w-sm text-base leading-relaxed" style={{ color: C.text }}>
          <span className="font-bold" style={{ color: C.conditioning }}>Don&apos;t skip your warm-up.</span>{' '}
          A few minutes of easy movement gets your joints and muscles ready.
        </p>
        <p className="mt-4 text-lg font-bold" style={{ color: C.xp, ...SG }}>
          Your workout. Your pace.
        </p>
      </div>

      <label className="mb-4 flex items-center justify-center gap-2 text-sm" style={{ color: C.muted }}>
        <input
          type="checkbox"
          checked={dontShowAgain}
          onChange={(e) => setDontShowAgain(e.target.checked)}
          className="h-4 w-4 rounded"
          style={{ accentColor: C.xp }}
        />
        Don&apos;t show this again
      </label>

      <LedBorderButton
        onClick={handleContinue}
        className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold"
        style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}
      >
        Got it — Let&apos;s train
      </LedBorderButton>
    </div>
  );
}

/**
 * Per-exercise XP for a logged set of weight/reps/sets, compared against
 * the exercise's defaults. Lowering ANY of the three from default costs
 * -2 XP (once, not per-parameter, to discourage picking an easier version
 * for full credit). Raising ANY of them earns +1 XP (also once — raising
 * all three isn't +3). Unchanged from default = no adjustment. There is
 * no other scaling with reps/sets/weight — that uncapped bonus is exactly
 * what let XP be farmed by just cranking the sets stepper.
 */
function computeExerciseXp(ex: Exercise, log: { weight: number; reps: number; sets: number }): number {
  const loweredAny = log.weight < ex.default_weight_kg || log.reps < ex.default_reps || log.sets < ex.default_sets;
  const raisedAny = log.weight > ex.default_weight_kg || log.reps > ex.default_reps || log.sets > ex.default_sets;
  const adjustment = loweredAny ? -2 : raisedAny ? 1 : 0;
  return Math.max(0, ex.xp_value + adjustment);
}

/** Starting weight/reps for an exercise in a new workout. With 5 or more
 *  completed passes it is the average of the 5 most recent; with fewer, the
 *  most recent one; with none, the exercise's defaults. Sets always start at
 *  the default. XP is still compared against the defaults (computeExerciseXp),
 *  never against this prefill. Weight is rounded to 0.5 kg, reps to whole reps. */
const PREFILL_WINDOW = 5;
function startingLog(ex: Exercise, records: Record<string, ExerciseRecord>): { weight: number; reps: number; sets: number } {
  const base = { weight: ex.default_weight_kg, reps: ex.default_reps, sets: ex.default_sets };
  const recent = records[ex.id]?.recent;
  if (!recent || recent.length === 0) return base;
  const picked = recent.length >= PREFILL_WINDOW ? recent.slice(-PREFILL_WINDOW) : recent.slice(-1);
  const avg = (key: 'weight' | 'reps') => picked.reduce((sum, r) => sum + r[key], 0) / picked.length;
  return { weight: Math.round(avg('weight') * 2) / 2, reps: Math.max(1, Math.round(avg('reps'))), sets: base.sets };
}

/** Static holds (plank, wall sit, farmer hold…) get a timer in the workout.
 *  The database has no "hold" flag, so this is decided from the name: dynamic
 *  plank/hold variants (rows, drags, taps, sit-ups, dead bugs…) are excluded. */
/** "Run" is a run-in-place: it gets the same hands-free timer as the holds, labelled for running. */
function isRunExercise(ex: { name: string }): boolean {
  return /^run$/i.test(ex.name.trim());
}

function isHoldExercise(ex: { name: string; default_reps: number }): boolean {
  const n = ex.name;
  if (/\b(row|drag|pull-through|tap|up-down|complex|sit-up|deadlift|dead bug|carry|press|get-up|lean|bridge progression)\b/i.test(n)) return false;
  return /(plank|\bhold\b|wall sit|l-sit|hollow)/i.test(n) || (ex.default_reps === 1 && /stretch/i.test(n));
}

/** Audio + vibration cues for the hold timer. Silent where the browser blocks them. */
function holdBeep(freqs: number[], vibrate: number[]) {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (Ctx) {
      const ctx = new Ctx();
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = f;
        gain.gain.value = 0.15;
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.25); osc.stop(ctx.currentTime + i * 0.25 + 0.15);
      });
      setTimeout(() => ctx.close?.(), 400 + freqs.length * 250);
    }
  } catch { /* audio unavailable */ }
  try { navigator.vibrate?.(vibrate); } catch { /* vibration unavailable */ }
}
/** Timer-end sound (falls back to the old beep if audio is blocked). */
function timerEndSignal(vibrate: number[], fallbackFreqs: number[]) {
  void playSound('timerEnd').then((ok) => { if (!ok && soundEnabled()) holdBeep(fallbackFreqs, vibrate); else { try { navigator.vibrate?.(vibrate); } catch { /* vibration unavailable */ } } });
}
const holdRepDoneSignal = () => timerEndSignal([200], [780]);       // a hold ended, rest begins
const holdGoSignal = () => holdBeep([1100], [100]);                 // rest ended, next hold begins
const holdSetDoneSignal = () => timerEndSignal([200, 100, 200, 100, 300], [780, 780, 1100]); // whole set finished

const HOLD_REST_SECONDS = 3;

/**
 * Hands-free timer for a set of holds: counts down the hold time for each rep,
 * takes a 3 s rest between reps, and starts the next rep by itself — so you can
 * keep holding the weight for the whole set. After the last rep it resets, ready
 * for the next set.
 */
function HoldTimer({ accent, reps, kind = 'hold' }: { accent: string; reps: number; kind?: 'hold' | 'run' }) {
  const noun = kind === 'run' ? 'run' : 'hold';
  const initialSeconds = kind === 'run' ? 60 : 30;
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(initialSeconds);
  const [remaining, setRemaining] = useState(initialSeconds);
  const [running, setRunning] = useState(false);
  const [view, setView] = useState<{ phase: 'idle' | 'hold' | 'rest' | 'done'; rep: number }>({ phase: 'idle', rep: 0 });
  const phaseRef = React.useRef<'idle' | 'hold' | 'rest' | 'done'>('idle');
  const repRef = React.useRef(0);
  const endRef = React.useRef(0);
  const repsRef = React.useRef(reps);
  const targetRef = React.useRef(target);
  repsRef.current = reps;
  targetRef.current = target;
  useWakeLock(running);

  const sync = () => setView({ phase: phaseRef.current, rep: repRef.current });

  React.useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((endRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left > 0) return;
      if (phaseRef.current === 'hold') {
        if (repRef.current < repsRef.current) {
          phaseRef.current = 'rest';
          endRef.current = Date.now() + HOLD_REST_SECONDS * 1000;
          setRemaining(HOLD_REST_SECONDS);
          holdRepDoneSignal();
        } else {
          phaseRef.current = 'done';
          setRunning(false);
          setRemaining(targetRef.current); // ready for the next set
          holdSetDoneSignal();
        }
      } else if (phaseRef.current === 'rest') {
        phaseRef.current = 'hold';
        repRef.current += 1;
        endRef.current = Date.now() + targetRef.current * 1000;
        setRemaining(targetRef.current);
        holdGoSignal();
      }
      sync();
    }, 200);
    return () => clearInterval(id);
  }, [running]);

  const midSet = view.phase === 'hold' || view.phase === 'rest';
  const start = () => {
    if (!midSet) { // fresh start (also after a finished set)
      phaseRef.current = 'hold'; repRef.current = 1;
      endRef.current = Date.now() + target * 1000;
      setRemaining(target);
    } else { // resume after pause
      endRef.current = Date.now() + remaining * 1000;
    }
    sync(); setRunning(true);
  };
  const pause = () => setRunning(false);
  const reset = () => { setRunning(false); phaseRef.current = 'idle'; repRef.current = 0; setRemaining(target); sync(); };
  const adjust = (delta: number) => {
    const next = Math.min(300, Math.max(5, target + delta));
    setTarget(next); setRemaining(next); phaseRef.current = 'idle'; repRef.current = 0; sync();
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold"
        style={{ borderColor: `${accent}88`, color: accent, backgroundColor: `${accent}10`, ...SG }}>
        <Timer size={14} /> {kind === 'run' ? 'Run timer' : 'Hold timer'}
      </button>
    );
  }
  const resting = view.phase === 'rest';
  const statusText = view.phase === 'done' ? `All ${reps} ${noun}${reps > 1 ? 's' : ''} done! Tap Complete Set.`
    : resting ? `Rest — rep ${view.rep + 1} of ${reps} starts in ${remaining}…`
    : view.phase === 'hold' ? (reps > 1 ? `Rep ${view.rep} of ${reps} — ${kind === 'run' ? 'keep running…' : 'hold steady…'}` : (kind === 'run' ? 'Keep running…' : 'Hold steady…'))
    : `${reps} × ${target} sec ${noun}${reps > 1 ? `, ${HOLD_REST_SECONDS} sec rest between` : ''} — adjust with − / +`;
  return (
    <div className="mt-3 rounded-xl border px-3 py-3" style={{ borderColor: `${accent}88`, backgroundColor: `${accent}10` }}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium uppercase tracking-wider" style={{ color: C.muted, ...SG }}>{kind === 'run' ? 'Run timer' : 'Hold timer'}{reps > 1 ? ` · ${reps} reps` : ''}</span>
        <button onClick={() => { setRunning(false); setOpen(false); }} aria-label="Close timer" className="px-1 text-lg leading-none" style={{ color: C.muted }}>×</button>
      </div>
      <div className="mt-1 flex items-center justify-center gap-4">
        <button onClick={() => adjust(-5)} disabled={running || midSet} className="flex h-9 w-9 items-center justify-center rounded-full border disabled:opacity-40" style={{ borderColor: C.border, color: C.text }}><Minus size={14} /></button>
        <span className="text-4xl font-bold" style={{ color: view.phase === 'done' ? C.xp : resting ? C.muted : C.text, ...MO }}>{formatClock(remaining)}</span>
        <button onClick={() => adjust(5)} disabled={running || midSet} className="flex h-9 w-9 items-center justify-center rounded-full border disabled:opacity-40" style={{ borderColor: C.border, color: C.text }}><Plus size={14} /></button>
      </div>
      <p className="mt-1 text-center text-[11px]" style={{ color: view.phase === 'done' ? C.xp : C.muted }}>{statusText}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {running ? (
          <button onClick={pause} className="rounded-xl border py-2.5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, ...SG }}>Pause</button>
        ) : (
          <button onClick={start} className="rounded-xl py-2.5 text-sm font-bold" style={{ backgroundColor: accent, color: '#04140A', ...SG }}>
            {midSet ? 'Resume' : view.phase === 'done' ? 'Start next set' : 'Start'}
          </button>
        )}
        <button onClick={reset} className="rounded-xl border py-2.5 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Reset</button>
      </div>
    </div>
  );
}

function WorkoutScreen({ exercises: initialExercises, presetLogs, pool: fullPool, userId, durationMinutes, mixed, records, blockedIds, onToggleBlock, starredIds, onToggleStar, starLocked, onBack, onFinish }: { exercises: Exercise[]; presetLogs?: Record<string, { weight: number; reps: number; sets: number }>; pool: Exercise[]; userId: string; durationMinutes: number; mixed: boolean; records: Record<string, ExerciseRecord>; blockedIds: Set<string>; onToggleBlock: (ex: Exercise) => void; starredIds: Set<string>; onToggleStar: (ex: Exercise) => void; starLocked: boolean; onBack: () => void; onFinish: (requestedXp: number, grantedXp: number, doneLogs: { exerciseId: string; weight: number; reps: number }[], challenges: ChallengeClear[]) => void }) {
  // Captured once, when the workout screen first mounts — i.e. when the
  // user actually starts training. Without this, the session row would
  // only get a started_at/completed_at pair at save time (both ~identical),
  // making "time trained" always compute to ~0 seconds.
  const [startedAt] = useState(() => new Date().toISOString());
  // Keep the screen on for the whole workout, not only while a timer runs.
  useWakeLock(true);
  // The session's exercises live in state so a single one can be swapped
  // for another before its first set is logged.
  const [exercises, setExercises] = useState<Exercise[]>(initialExercises);
  const [logs, setLogs] = useState<Record<string, { weight: number; reps: number; sets: number }>>(
    Object.fromEntries(initialExercises.map((ex) => [ex.id, presetLogs?.[ex.id] ?? startingLog(ex, records)]))
  );
  const seenIds = React.useRef<Set<string>>(new Set(initialExercises.map((e) => e.id)));
  const [done, setDone] = useState<Set<string>>(new Set());
  // Sets completed so far per exercise; an exercise is marked done once all its sets are logged.
  const [setsDone, setSetsDone] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState<Exercise | null>(null);
  const allDone = done.size === exercises.length;
  const markExerciseDone = (id: string) => setDone((p) => new Set(p).add(id));
  // Replace one exercise with a fresh pick from the same pool: never one already
  // in the session, and preferring categories the rest of the session lacks
  // (so five similar squats can be turned into something different).
  // Exercises seen earlier this session are avoided until the pool runs dry.
  // Exercises the user blocked (also mid-session) are never swapped in.
  const pool = fullPool.filter((p) => !blockedIds.has(p.id));
  const canSwap = pool.some((p) => !exercises.some((e) => e.id === p.id));
  const swapExercise = (index: number) => {
    const current = exercises[index];
    const inSession = new Set(exercises.map((e) => e.id));
    const otherCategories = new Set(exercises.filter((_, i) => i !== index).map((e) => e.category));
    const fresh = pool.filter((p) => !inSession.has(p.id) && !seenIds.current.has(p.id));
    const available = fresh.length > 0 ? fresh : pool.filter((p) => !inSession.has(p.id));
    if (available.length === 0) return;
    const differentCategory = available.filter((p) => !otherCategories.has(p.category));
    const [replacement] = pickVariedExercises(differentCategory.length > 0 ? differentCategory : available, 1, records);
    if (!replacement) return;
    seenIds.current.add(replacement.id);
    setExercises((prev) => prev.map((e, i) => (i === index ? replacement : e)));
    setLogs((p) => ({ ...p, [replacement.id]: startingLog(replacement, records) }));
    setSetsDone((p) => { const n = { ...p }; delete n[current.id]; return n; });
  };
  const completeSet = (id: string, totalSets: number) => {
    const next = (setsDone[id] ?? 0) + 1;
    setSetsDone((p) => ({ ...p, [id]: next }));
    if (next >= totalSets) markExerciseDone(id);
  };

  // Live elapsed-time tracking, used only to detect an early quit (leaving
  // before 30% of the selected workout duration has passed) — separate
  // from `startedAt`, which is the fixed timestamp saved to the database.
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [quitConfirmIndex, setQuitConfirmIndex] = useState<number | null>(null);
  React.useEffect(() => {
    const id = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const earlyQuitThreshold = durationMinutes * 60 * 0.3;

  // The back arrow asks first — it's easy to hit by accident mid-session and
  // leaving throws the whole session away (nothing is saved). The separate
  // early-finish check below still guards the Finish & Save button.
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const handleBackPress = () => setLeaveConfirm(true);

  const handleFinish = async () => {
    setSaving(true);
    const supabase = createClient();

    const { data: session } = await supabase
      .from('workout_sessions')
      .insert({ user_id: userId, format: 'circuit', status: 'completed', started_at: startedAt, completed_at: new Date().toISOString(), duration_minutes: durationMinutes })
      .select()
      .single();

    if (session) {
      const rows = exercises.map((ex, i) => ({
        session_id: session.id,
        exercise_id: ex.id,
        order_index: i,
        weight: logs[ex.id].weight,
        reps: logs[ex.id].reps,
        sets: logs[ex.id].sets,
        completed: done.has(ex.id),
      }));
      await supabase.from('workout_exercises').insert(rows);

      // Per-exercise XP adjustment: see computeExerciseXp() above.
      const totalXP = exercises.reduce((sum, ex) => {
        if (!done.has(ex.id)) return sum;
        return sum + computeExerciseXp(ex, logs[ex.id]);
      }, 0);

      const { data: grantedXp } = await supabase.rpc('award_xp', { p_user_id: userId, p_xp: totalXP, p_mixed: mixed });

      // Friends challenges: the server decides whether this saved workout clears one.
      // Best effort - a failure here must never block the workout from being saved.
      let cleared: ChallengeClear[] = [];
      try {
        const { data: ev } = await supabase.rpc('challenge_evaluate', { p_session: session.id });
        if (Array.isArray(ev)) cleared = ev as ChallengeClear[];
      } catch { /* ignore */ }

      onFinish(totalXP, grantedXp ?? totalXP, exercises.filter((ex) => done.has(ex.id)).map((ex) => ({ exerciseId: ex.id, weight: logs[ex.id].weight, reps: logs[ex.id].reps })), cleared);
    }
    setSaving(false);
  };

  // Pressing Finish & Save with less than 30% of the selected duration
  // elapsed shows the confirmation instead of saving immediately — this is
  // the moment someone is actually claiming the XP reward, so it's the
  // right place to check, not the back button.
  const handleFinishClick = () => {
    if (elapsedSeconds < earlyQuitThreshold) {
      setQuitConfirmIndex(Math.floor(Math.random() * QUIT_CONFIRM_PAIRS.length));
    } else {
      handleFinish();
    }
  };

  return (
    <div className="min-h-screen px-5 pb-28 pt-6" style={{ backgroundColor: C.bg }}>
      <div className="mb-4 flex items-center gap-3">
        <button onClick={handleBackPress} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}><ArrowLeft size={16} style={{ color: C.text }} /></button>
        <div>
          <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Workout</p>
          <h1 className="text-2xl font-bold" style={SG}><NumberRoll value={done.size} duration={0.3} /> / {exercises.length}</h1>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        {exercises.map((ex, exIndex) => {
          const log = logs[ex.id];
          const isDone = done.has(ex.id);
          const equipment = pickPrimaryEquipment(ex.equipment);
          return (
            <motion.div key={ex.id} className="rounded-2xl border p-4" style={{ backgroundColor: C.surface, borderColor: isDone ? `${C.xp}66` : C.border }}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0, scale: isDone ? [1, 1.015, 1] : 1 }}
              transition={{ delay: exIndex * 0.06, duration: 0.3, ease: 'easeOut' }}
            >
              <div className="flex items-center gap-3 mb-4">
                <button onClick={() => setViewing(ex)} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border transition-transform active:scale-95" style={{ backgroundColor: C.raised, borderColor: `${EQUIPMENT_COLORS[equipment]}CC`, boxShadow: `0 0 10px ${EQUIPMENT_COLORS[equipment]}44` }}>
                  <ExerciseIcon exercise={ex} size={40} />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="font-bold" style={{ color: C.text, ...SG }}>{ex.name}</p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-xs capitalize" style={{ color: C.muted }}>{CATEGORY_LABELS[ex.category]}</span>
                    <span className="text-xs" style={{ color: C.muted }}>·</span>
                    <span className="text-xs font-medium" style={{ color: EQUIPMENT_COLORS[equipment] }}>{EQUIPMENT_LABELS[equipment]}</span>
                    <span className="text-xs" style={{ color: C.muted }}>· +{computeExerciseXp(ex, log)} XP</span>
                  </div>
                  <p className="mt-0.5 text-[11px] font-medium" style={{ color: records[ex.id] ? C.xp : C.muted, ...MO }}>
                    {records[ex.id]
                      ? `Done ${records[ex.id].times}× · Best ${recordBestLabel(records[ex.id])}`
                      : 'First time — set your mark'}
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-xs font-bold" style={{ color: '#FFFFFF' }}>
                    <Search size={12} strokeWidth={3} style={{ color: EQUIPMENT_COLORS[equipment] }} /> Tap the icon to see how it&apos;s done
                  </p>
                </div>
                {!isDone && (setsDone[ex.id] ?? 0) === 0 && canSwap && (
                  <button onClick={() => swapExercise(exIndex)} aria-label={`Swap ${ex.name} for another exercise`}
                    className="flex h-14 w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border transition-transform active:scale-95"
                    style={{ borderColor: C.border, color: C.muted, backgroundColor: C.raised }}>
                    <RefreshCw size={16} />
                    <span className="text-[9px] font-bold uppercase tracking-wider" style={SG}>Swap</span>
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1 rounded-xl border px-1 py-3" style={{ borderColor: C.border }}>
                <Stepper label="Weight" value={log.weight} onChange={(v) => setLogs((p) => ({ ...p, [ex.id]: { ...p[ex.id], weight: v } }))} step={1} unit="kg" />
                <Stepper label="Reps" value={log.reps} onChange={(v) => setLogs((p) => ({ ...p, [ex.id]: { ...p[ex.id], reps: v } }))} step={1} unit="reps" min={1} />
                <Stepper label="Sets" value={log.sets} onChange={(v) => { setLogs((p) => ({ ...p, [ex.id]: { ...p[ex.id], sets: v } })); if (!isDone && (setsDone[ex.id] ?? 0) >= v) markExerciseDone(ex.id); }} step={1} unit="sets" min={1} />
              </div>
              {pickPrimaryEquipment(ex.equipment) !== 'bodyweight' && (
                <p className="mt-1.5 text-center text-[10px]" style={{ color: C.muted }}>Weight = total kg you lift. Two bells or dumbbells? Add them together.</p>
              )}
              {!isDone && (setsDone[ex.id] ?? 0) === 0 && (log.weight !== ex.default_weight_kg || log.reps !== ex.default_reps || log.sets !== ex.default_sets) && (
                <button
                  onClick={() => setLogs((p) => ({ ...p, [ex.id]: { weight: ex.default_weight_kg, reps: ex.default_reps, sets: ex.default_sets } }))}
                  className="mt-2 w-full text-center text-[11px] font-medium underline"
                  style={{ color: C.muted }}
                >
                  Reset to default ({ex.default_weight_kg > 0 ? `${ex.default_weight_kg} kg × ` : ''}{ex.default_reps} reps × {ex.default_sets} sets)
                </button>
              )}
              {!isDone && (isHoldExercise(ex) || isRunExercise(ex)) && <HoldTimer key={ex.id} accent={EQUIPMENT_COLORS[equipment]} reps={log.reps} kind={isRunExercise(ex) ? 'run' : 'hold'} />}
              <LedBorderButton onClick={() => completeSet(ex.id, log.sets)} disabled={isDone} radius={12}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl py-3 font-bold"
                style={{ backgroundColor: isDone ? C.raised : C.xp, color: isDone ? C.xp : '#04140A', ...SG }}>
                {isDone ? (<><Check size={18} strokeWidth={3} /> Done</>) : `Complete Set ${(setsDone[ex.id] ?? 0) + 1} of ${log.sets}`}
              </LedBorderButton>
            </motion.div>
          );
        })}
      </div>

      <div className="fixed bottom-0 left-0 right-0 border-t px-5 py-4" style={{ backgroundColor: C.bg, borderColor: C.border }}>
        <LedBorderButton onClick={handleFinishClick} disabled={!allDone || saving}
          className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold disabled:opacity-50"
          style={{ backgroundColor: allDone ? C.xp : C.raised, color: allDone ? '#04140A' : C.muted, ...SG }}>
          {saving ? 'Saving…' : allDone ? 'Finish & Save' : (
            <>Complete all (<NumberRoll value={done.size} duration={0.3} />/{exercises.length})</>
          )}
        </LedBorderButton>
      </div>
      {viewing && (
        <ExerciseDetailModal exercise={viewing} onClose={() => setViewing(null)} blocked={blockedIds.has(viewing.id)}
          starred={starredIds.has(viewing.id)} onToggleStar={() => onToggleStar(viewing)} starLocked={starLocked}
          onToggleBlock={() => {
            const wasBlocked = blockedIds.has(viewing.id);
            onToggleBlock(viewing);
            // Blocking an exercise you haven't started swaps it out right away.
            const idx = exercises.findIndex((e) => e.id === viewing.id);
            if (!wasBlocked && idx >= 0 && (setsDone[viewing.id] ?? 0) === 0 && !done.has(viewing.id)) {
              setViewing(null);
              swapExercise(idx);
            }
          }} />
      )}
      {leaveConfirm && (
        <QuitConfirmModal
          title="End this workout?"
          body="Your session won't be saved and you won't get any XP for it."
          pair={{ keepTraining: 'Keep training', quit: 'End workout' }}
          onKeepTraining={() => setLeaveConfirm(false)}
          onQuit={onBack}
        />
      )}
      {quitConfirmIndex !== null && (
        <QuitConfirmModal
          pair={QUIT_CONFIRM_PAIRS[quitConfirmIndex]}
          onKeepTraining={() => setQuitConfirmIndex(null)}
          onQuit={onBack}
        />
      )}
    </div>
  );
}

/** Shown when the user tries to leave a workout before 30% of the selected
 *  duration has passed. Quitting from here abandons the session entirely —
 *  nothing is saved, matching "End Workout, No XP". */
/**
 * Plain-CSS modal shell (no Motion dependency) for functionally-critical
 * dialogs like the quit-workout confirmation — this MUST reliably appear
 * and be dismissible even if the Motion library has a runtime issue, since
 * its job (stopping an accidental early quit) matters more than how it
 * looks. Uses a mount-triggered class toggle for a simple fade + scale-in.
 */
function SafeModalShell({ children, onBackdropClick }: { children: React.ReactNode; onBackdropClick?: () => void }) {
  const [visible, setVisible] = useState(false);
  React.useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-5 transition-colors duration-200"
      style={{ backgroundColor: visible ? 'rgba(0,0,0,0.65)' : 'rgba(0,0,0,0)' }}
      onClick={onBackdropClick}
    >
      <div
        className="w-full max-w-sm transition-all duration-200 ease-out"
        style={{ opacity: visible ? 1 : 0, transform: visible ? 'scale(1) translateY(0)' : 'scale(0.94) translateY(12px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

function QuitConfirmModal({ pair, onKeepTraining, onQuit, title = 'Leaving already?', body = "You're not far into this one yet — quitting now means no XP for the session." }: {
  pair: { keepTraining: string; quit: string }; onKeepTraining: () => void; onQuit: () => void; title?: string; body?: string;
}) {
  return (
    <SafeModalShell>
      <div className="w-full max-w-sm rounded-3xl border p-6 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <img src="/icon-512.png" alt="WODXP" className="mx-auto h-16 w-16 rounded-2xl" />
        <h2 className="mt-4 text-lg font-bold" style={SG}>{title}</h2>
        <p className="mt-1 text-sm" style={{ color: C.muted }}>
          {body}
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <button onClick={onKeepTraining} className="rounded-2xl py-3.5 text-sm font-bold transition-transform active:scale-[0.96]" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
            {pair.keepTraining}
          </button>
          {/* Deliberately plain per spec: "The End Workout button must not use attention-seeking animation." */}
          <button onClick={onQuit} className="rounded-2xl border py-3.5 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>
            {pair.quit}
          </button>
        </div>
      </div>
    </SafeModalShell>
  );
}

/** "Welcome back" after a rest day that followed a 5+ day streak. */
function RestBonusModal({ xp, streak, onClose }: { xp: number; streak: number; onClose: () => void }) {
  return (
    <SafeModalShell onBackdropClick={onClose}>
      <div className="w-full max-w-sm rounded-3xl border p-6 text-center" style={{ borderColor: C.xp, backgroundColor: C.surface, boxShadow: `0 0 24px ${C.xp}33` }}>
        <img src="/icon-512.png" alt="WODXP" className="mx-auto h-16 w-16 rounded-2xl" />
        <h2 className="mt-4 text-lg font-bold" style={SG}>Welcome back!</h2>
        <p className="mt-1 text-sm" style={{ color: C.muted }}>
          A rest day after a {streak}-day streak is part of training. Here's a bonus for recovering well.
        </p>
        <p className="mt-4 text-3xl font-bold" style={{ color: C.xp, ...MO }}>+{xp} XP</p>
        <button onClick={onClose} className="mt-6 w-full rounded-2xl py-3.5 text-sm font-bold transition-transform active:scale-[0.96]" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
          Let's go
        </button>
      </div>
    </SafeModalShell>
  );
}

// ─── Monthly recap (backlog 13) ───────────────────────────────────────────────
// Shown once per month at app start, for the previous month, via
// get_monthly_summary (month counted in the user's own time zone). Closing it
// calls mark_monthly_summary_seen, which also stores the current level so next
// month's recap can show "level from → to".
interface MonthlySummary {
  month: string; timezone: string;
  workouts: number; workouts_prev_month: number; training_days: number; minutes: number;
  longest_streak: number; favourite_weekday: number | null; volume_kg: number;
  top_exercises: { name: string; equipment: string | null; sessions: number; volume_kg: number }[];
  new_exercises: number;
  personal_bests: { name: string; equipment: string | null; kind: 'weight' | 'reps'; value: number; previous: number }[];
  attributes: Record<string, { month: number; avg: number | null }>;
  fitness_tests: { test_id: string; name: string; metric: 'reps' | 'time'; best: number; previous_best: number | null; is_record: boolean }[];
  wods: { slot: number; name: string; scoring_type: 'time' | 'rounds' | 'points'; attempts: number; medal: 'gold' | 'silver' | 'bronze' | null; best_seconds: number | null; best_score: number | null }[];
  bosses_defeated: string[]; challenges_cleared: string[];
  level_now: number | null; level_from: number | null;
  already_seen: boolean; is_complete: boolean; has_data: boolean;
}

type RecapTile = { label: string; value: string; delta?: string; note?: string; color?: string; tint?: string };
type RecapBlock =
  | { kind: 'tiles'; tiles: RecapTile[] }
  | { kind: 'list'; title: string; rows: { rank: number; color: string; name: string; right: string }[] }
  | { kind: 'bars'; title: string; items: { label: string; color: string; month: number; avg: number | null }[] }
  | { kind: 'lines'; items: { icon: string; text: string; color: string }[] }
  | { kind: 'goal'; label: string; text: string };
interface RecapPage { key: string; title: string; blocks: RecapBlock[] }

const RECAP_MEDAL_COLORS: Record<string, string> = { gold: '#FFD700', silver: '#C0C0C0', bronze: '#CD7F32' };
const RECAP_WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const RECAP_ATTRS: { key: string; label: string; color: string }[] = [
  { key: 'strength', label: 'Strength', color: C.strength },
  { key: 'mobility', label: 'Mobility', color: C.mobility },
  { key: 'conditioning', label: 'Conditioning', color: C.conditioning },
];

function recapMonthName(month: string, offset = 0): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + offset, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
}
function recapNum(n: number): string {
  return Math.round(n).toLocaleString('en-US').replace(/,/g, ' ');
}
function recapEquipColor(eq: string | null): string {
  return eq && eq in EQUIPMENT_COLORS ? EQUIPMENT_COLORS[eq as Equipment] : C.muted;
}
function recapEquipShort(eq: string | null): string {
  return eq === 'kettlebell' ? 'KB' : eq === 'dumbbell' ? 'DB' : eq === 'bodyweight' ? 'BW' : '';
}
function recapDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h > 0 ? (m > 0 ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}
/** Playful weight comparison, e.g. 12 400 kg → "≈ two elephants". */
function recapVolumeComparison(kg: number): string | null {
  const refs = [
    { kg: 150000, one: 'blue whale', many: 'blue whales' },
    { kg: 6000, one: 'elephant', many: 'elephants' },
    { kg: 1500, one: 'car', many: 'cars' },
    { kg: 400, one: 'grand piano', many: 'grand pianos' },
    { kg: 16, one: 'kettlebell (16 kg)', many: 'kettlebells (16 kg)' },
  ];
  const ref = refs.find((r) => kg >= r.kg);
  if (!ref) return null;
  const n = kg / ref.kg;
  const rounded = n < 10 ? Math.round(n * 2) / 2 : Math.round(n);
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const count = Number.isInteger(rounded) && rounded <= 10 ? words[rounded] : String(rounded);
  return `≈ ${count} ${rounded === 1 ? ref.one : ref.many}`;
}
function recapSubtitle(s: MonthlySummary): string {
  if (s.workouts >= 12) return 'Strong month';
  if (s.workouts >= 6) return 'Solid month';
  if (s.workouts >= 3) return 'Good momentum';
  if (s.workouts >= 1) return 'Every session counts';
  return 'You showed up';
}

/** Builds the carousel pages. Pages and tiles without data are left out, so
 *  the recap never looks half empty. Premium content (tests, WODXP) only for
 *  users who have Premium. */
function buildRecapPages(s: MonthlySummary, premiumLocked: boolean): RecapPage[] {
  const pages: RecapPage[] = [];
  const num = (v: unknown) => Number(v ?? 0) || 0;

  // 1. Overview
  const workouts = num(s.workouts);
  if (workouts > 0) {
    const tiles: RecapTile[] = [];
    const diff = workouts - num(s.workouts_prev_month);
    tiles.push({ label: 'Workouts', value: String(workouts), delta: diff > 0 ? `+${diff}` : undefined });
    if (num(s.minutes) > 0) tiles.push({ label: 'Time trained', value: recapDuration(num(s.minutes)) });
    if (num(s.longest_streak) > 0) tiles.push({ label: 'Longest streak', value: `${num(s.longest_streak)} ${num(s.longest_streak) === 1 ? 'day' : 'days'}`, color: C.boss });
    if (s.level_now != null) {
      const from = s.level_from;
      tiles.push({ label: 'Level', value: from != null && from !== s.level_now ? `${from} → ${s.level_now}` : String(s.level_now), color: C.xp });
    }
    const blocks: RecapBlock[] = [{ kind: 'tiles', tiles }];
    const top = (s.top_exercises ?? []).slice(0, 3);
    if (top.length > 0) {
      blocks.push({
        kind: 'list', title: 'Top exercises',
        rows: top.map((t, i) => ({ rank: i + 1, color: recapEquipColor(t.equipment), name: t.name, right: `${num(t.sessions)}×` })),
      });
    }
    pages.push({ key: 'overview', title: 'Overview', blocks });
  }

  // 2. Attributes and volume
  {
    const attrs = s.attributes ?? {};
    const items = RECAP_ATTRS.map((a) => ({
      label: a.label, color: a.color,
      month: num(attrs[a.key]?.month),
      avg: attrs[a.key]?.avg != null ? num(attrs[a.key]?.avg) : null,
    }));
    const blocks: RecapBlock[] = [];
    if (items.some((i) => i.month > 0)) blocks.push({ kind: 'bars', title: 'Your attributes vs your average', items });
    const tiles: RecapTile[] = [];
    if (num(s.volume_kg) > 0) tiles.push({ label: 'Weight moved', value: `${recapNum(num(s.volume_kg))} kg`, note: recapVolumeComparison(num(s.volume_kg)) ?? undefined });
    if (num(s.training_days) > 0) tiles.push({ label: 'Training days', value: String(num(s.training_days)) });
    if (tiles.length > 0) blocks.push({ kind: 'tiles', tiles });
    if (blocks.length > 0) pages.push({ key: 'attributes', title: 'Attributes and volume', blocks });
  }

  // 3. Tests and challenges
  {
    const tiles: RecapTile[] = [];
    if (!premiumLocked) {
      const tests = [...(s.fitness_tests ?? [])].sort((a, b) => Number(b.is_record) - Number(a.is_record));
      for (const t of tests) {
        const fmt = (v: number) => (t.metric === 'time' ? formatClock(v) : `${v} reps`);
        const prev = t.previous_best;
        const gain = prev != null ? num(t.best) - num(prev) : 0;
        const gainText = gain > 0 ? (t.metric === 'time' ? ` +${Math.round(gain)} s` : ` +${gain} reps`) : '';
        tiles.push({
          label: t.name, value: fmt(num(t.best)),
          note: prev == null ? 'First result' : t.is_record ? `New record,${gainText}` : 'Tested',
          color: C.mobility, tint: `${C.mobility}1F`,
        });
      }
      for (const w of s.wods ?? []) {
        const score = w.scoring_type === 'time' && w.best_seconds != null ? formatTimer(num(w.best_seconds))
          : w.best_score != null ? `${num(w.best_score)} ${formatScoreLabel(w.scoring_type).toLowerCase()}` : 'Completed';
        tiles.push({
          label: 'WODXP', value: w.name,
          note: w.medal ? `${w.medal[0].toUpperCase()}${w.medal.slice(1)} medal` : score,
          color: w.medal ? RECAP_MEDAL_COLORS[w.medal] : C.conditioning, tint: `${C.conditioning}1F`,
        });
      }
    }
    const lines: { icon: string; text: string; color: string }[] = [];
    for (const b of s.bosses_defeated ?? []) lines.push({ icon: '⚔️', text: `Boss defeated: ${b}`, color: C.boss });
    for (const c of s.challenges_cleared ?? []) lines.push({ icon: '🎯', text: `Challenge cleared: ${c}`, color: C.xp });
    const pbs = s.personal_bests ?? [];
    if (pbs.length > 0) {
      const best = pbs.find((p) => p.kind === 'weight') ?? pbs[0];
      const eq = recapEquipShort(best.equipment);
      const val = best.kind === 'weight' ? `${num(best.value)} kg` : `${num(best.value)} reps`;
      lines.push({ icon: '🏆', text: `${pbs.length} new ${pbs.length === 1 ? 'PB' : 'PBs'}, best: ${best.name}${eq ? ` (${eq})` : ''} ${val}`, color: C.xp });
    }
    const blocks: RecapBlock[] = [];
    if (tiles.length > 0) blocks.push({ kind: 'tiles', tiles: tiles.slice(0, 4) });
    if (lines.length > 0) blocks.push({ kind: 'lines', items: lines.slice(0, 4) });
    if (blocks.length > 0) pages.push({ key: 'tests', title: 'Tests and challenges', blocks });
  }

  // 4. Next month
  if (workouts > 0) {
    const attrs = s.attributes ?? {};
    let goal = `Aim for ${workouts + 1} workouts`;
    const gaps = RECAP_ATTRS
      .map((a) => ({ label: a.label.toLowerCase(), month: num(attrs[a.key]?.month), avg: num(attrs[a.key]?.avg) }))
      .filter((a) => a.avg > 0 && a.month < a.avg)
      .sort((a, b) => (a.month / a.avg) - (b.month / b.avg));
    const missing = RECAP_ATTRS.find((a) => num(attrs[a.key]?.month) === 0);
    if (gaps.length > 0) goal = `Add 2 ${gaps[0].label} sessions to close the gap`;
    else if (missing) goal = `Add 2 ${missing.label.toLowerCase()} sessions`;
    const blocks: RecapBlock[] = [{ kind: 'goal', label: `${recapMonthName(s.month, 1)} goal`, text: goal }];
    const tiles: RecapTile[] = [];
    if (s.favourite_weekday) tiles.push({ label: 'Favourite training day', value: RECAP_WEEKDAYS[num(s.favourite_weekday)] ?? '' });
    if (num(s.new_exercises) > 0) tiles.push({ label: 'New exercises tried', value: String(num(s.new_exercises)) });
    if (tiles.length > 0) blocks.push({ kind: 'tiles', tiles });
    pages.push({ key: 'next', title: 'Next month', blocks });
  }

  return pages;
}

// ─── Recap share image (canvas, 9:16 story format) ───────────────────────────
const RECAP_W = 1080;
const RECAP_H = 1920;
interface RecapImageOptions { showName: boolean; showAvg: boolean }

function recapRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function recapFit(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}
function recapWrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > maxW && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = recapFit(ctx, `${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, maxW);
    return kept;
  }
  return lines;
}
const RF = (weight: number, size: number, family: 'oswald' | 'inter') =>
  `${weight} ${size}px ${family === 'oswald' ? "'Oswald'" : "'Inter'"}, sans-serif`;

function recapBlockHeight(b: RecapBlock): number {
  if (b.kind === 'tiles') return Math.ceil(b.tiles.length / 2) * 210 + (Math.ceil(b.tiles.length / 2) - 1) * 24;
  if (b.kind === 'list') return 110 + b.rows.length * 80;
  if (b.kind === 'bars') return 70 + b.items.length * 110;
  if (b.kind === 'lines') return b.items.length * 110 + (b.items.length - 1) * 20;
  return 210;
}

/** Draws one recap page as a standalone 1080×1920 image (logo, month and
 *  www.wodxp.com on every image, so each one works on its own). */
function drawRecapPage(ctx: CanvasRenderingContext2D, page: RecapPage, s: MonthlySummary, username: string, opts: RecapImageOptions, logo: HTMLImageElement | null) {
  const X = 90;
  const CW = RECAP_W - X * 2;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Background and glowing frame
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, RECAP_W, RECAP_H);
  ctx.save();
  ctx.shadowColor = C.xp;
  ctx.shadowBlur = 40;
  ctx.strokeStyle = C.xp;
  ctx.lineWidth = 4;
  recapRoundRect(ctx, 30, 30, RECAP_W - 60, RECAP_H - 60, 56);
  ctx.stroke();
  ctx.restore();

  // Header: logo + "My October"
  if (logo) {
    ctx.save();
    recapRoundRect(ctx, X, 100, 200, 200, 44);
    ctx.clip();
    ctx.drawImage(logo, X, 100, 200, 200);
    ctx.restore();
  }
  const hx = logo ? X + 230 : X;
  ctx.fillStyle = C.text;
  ctx.font = RF(700, 80, 'oswald');
  ctx.fillText(recapFit(ctx, `My ${recapMonthName(s.month)}`, RECAP_W - hx - X), hx, 210);
  ctx.fillStyle = C.muted;
  ctx.font = RF(400, 36, 'inter');
  const sub = opts.showName && username ? `${recapSubtitle(s)}, ${username}` : recapSubtitle(s);
  ctx.fillText(recapFit(ctx, sub, RECAP_W - hx - X), hx, 262);


  // Content
  const bottom = 1620;
  // Sit the content a little above centre so short pages don't look empty.
  const fitting = page.blocks.map(recapBlockHeight).reduce((acc, h) => (acc + h + 32 <= bottom - 400 + 32 ? acc + h + 32 : acc), 0);
  let y = 400 + Math.max(0, (bottom - 400 - fitting) / 3);
  ctx.fillStyle = C.muted;
  ctx.font = RF(500, 34, 'inter');
  ctx.fillText(page.title, X, y - 40);
  for (const b of page.blocks) {
    const h = recapBlockHeight(b);
    if (y + h > bottom) continue;
    if (b.kind === 'tiles') {
      const tw = (CW - 24) / 2;
      b.tiles.forEach((t, i) => {
        const tx = X + (i % 2) * (tw + 24);
        const ty = y + Math.floor(i / 2) * 234;
        ctx.fillStyle = t.tint ?? C.surface;
        recapRoundRect(ctx, tx, ty, tw, 210, 28);
        ctx.fill();
        ctx.fillStyle = t.tint ? (t.color ?? C.muted) : C.muted;
        ctx.font = RF(400, 30, 'inter');
        ctx.fillText(recapFit(ctx, t.label, tw - 60), tx + 30, ty + 56);
        ctx.fillStyle = t.color && !t.tint ? t.color : C.text;
        ctx.font = RF(700, 62, 'oswald');
        const value = recapFit(ctx, t.value, tw - 60 - (t.delta ? 90 : 0));
        ctx.fillText(value, tx + 30, ty + 132);
        if (t.delta) {
          const vw = ctx.measureText(value).width;
          ctx.fillStyle = C.xp;
          ctx.font = RF(700, 40, 'oswald');
          ctx.fillText(t.delta, tx + 30 + vw + 16, ty + 132);
        }
        if (t.note) {
          ctx.fillStyle = t.color ?? C.muted;
          ctx.font = RF(500, 28, 'inter');
          ctx.fillText(recapFit(ctx, t.note, tw - 60), tx + 30, ty + 180);
        }
      });
    } else if (b.kind === 'list') {
      ctx.fillStyle = C.surface;
      recapRoundRect(ctx, X, y, CW, h, 28);
      ctx.fill();
      ctx.fillStyle = C.muted;
      ctx.font = RF(400, 30, 'inter');
      ctx.fillText(b.title, X + 36, y + 60);
      b.rows.forEach((r, i) => {
        const ry = y + 90 + i * 80 + 52;
        ctx.textAlign = 'left';
        ctx.fillStyle = r.color;
        ctx.font = RF(700, 46, 'oswald');
        ctx.fillText(String(r.rank), X + 36, ry);
        ctx.fillStyle = C.text;
        ctx.font = RF(600, 38, 'inter');
        ctx.fillText(recapFit(ctx, r.name, CW - 260), X + 100, ry);
        ctx.fillStyle = C.muted;
        ctx.font = RF(400, 32, 'inter');
        ctx.textAlign = 'right';
        ctx.fillText(r.right, X + CW - 36, ry);
        ctx.textAlign = 'left';
      });
    } else if (b.kind === 'bars') {
      ctx.fillStyle = C.muted;
      ctx.font = RF(400, 30, 'inter');
      ctx.fillText(opts.showAvg ? b.title : 'Your attributes', X, y + 36);
      const scale = Math.max(1, ...b.items.map((i) => Math.max(i.month, opts.showAvg ? i.avg ?? 0 : 0))) * 1.1;
      b.items.forEach((it, i) => {
        const iy = y + 70 + i * 110;
        ctx.fillStyle = C.text;
        ctx.font = RF(600, 36, 'inter');
        ctx.fillText(it.label, X, iy + 36);
        ctx.textAlign = 'right';
        ctx.fillStyle = C.muted;
        ctx.font = RF(400, 32, 'inter');
        let right = `${it.month}`;
        if (opts.showAvg && it.avg && it.avg > 0) {
          const pct = Math.round(((it.month - it.avg) / it.avg) * 100);
          right = `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`;
        }
        ctx.fillText(right, X + CW, iy + 36);
        ctx.textAlign = 'left';
        ctx.fillStyle = C.surface;
        recapRoundRect(ctx, X, iy + 56, CW, 26, 13);
        ctx.fill();
        if (it.month > 0) {
          ctx.fillStyle = it.color;
          recapRoundRect(ctx, X, iy + 56, Math.max(26, (CW * it.month) / scale), 26, 13);
          ctx.fill();
        }
        if (opts.showAvg && it.avg && it.avg > 0) {
          ctx.fillStyle = C.text;
          ctx.fillRect(X + (CW * it.avg) / scale - 2, iy + 48, 4, 42);
        }
      });
    } else if (b.kind === 'lines') {
      b.items.forEach((l, i) => {
        const ly = y + i * 130;
        ctx.fillStyle = C.surface;
        recapRoundRect(ctx, X, ly, CW, 110, 28);
        ctx.fill();
        ctx.fillStyle = l.color;
        recapRoundRect(ctx, X, ly, 10, 110, 5);
        ctx.fill();
        ctx.fillStyle = C.text;
        ctx.font = RF(600, 34, 'inter');
        ctx.fillText(recapFit(ctx, `${l.icon}  ${l.text}`, CW - 80), X + 40, ly + 68);
      });
    } else if (b.kind === 'goal') {
      ctx.fillStyle = `${C.mobility}26`;
      recapRoundRect(ctx, X, y, CW, h, 28);
      ctx.fill();
      ctx.fillStyle = C.mobility;
      ctx.font = RF(500, 30, 'inter');
      ctx.fillText(b.label, X + 36, y + 62);
      ctx.fillStyle = C.text;
      ctx.font = RF(600, 50, 'oswald');
      recapWrap(ctx, b.text, CW - 72, 2).forEach((line, i) => ctx.fillText(line, X + 36, y + 132 + i * 60));
    }
    y += h + 32;
  }

  // Footer
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X, 1670);
  ctx.lineTo(X + CW, 1670);
  ctx.stroke();
  ctx.fillStyle = C.text;
  ctx.font = RF(600, 40, 'oswald');
  ctx.fillText('Train. Level Up. Challenge.', X, 1752);
  ctx.fillStyle = C.mobility;
  ctx.font = RF(700, 54, 'oswald');
  ctx.fillText('www.wodxp.com', X, 1826);
}

async function renderRecapImages(pages: RecapPage[], s: MonthlySummary, username: string, opts: RecapImageOptions): Promise<File[]> {
  try {
    await Promise.all([
      document.fonts?.load(RF(700, 80, 'oswald')),
      document.fonts?.load(RF(600, 40, 'oswald')),
      document.fonts?.load(RF(400, 30, 'inter')),
      document.fonts?.load(RF(600, 36, 'inter')),
    ]);
  } catch { /* fall back to system fonts */ }
  let logo: HTMLImageElement | null = null;
  try {
    const img = new Image();
    img.src = '/icon-512.png';
    await img.decode();
    logo = img;
  } catch { logo = null; }
  const monthSlug = `${recapMonthName(s.month).toLowerCase()}-${s.month.slice(0, 4)}`;
  const files: File[] = [];
  for (let i = 0; i < pages.length; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = RECAP_W;
    canvas.height = RECAP_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    drawRecapPage(ctx, pages[i], s, username, opts, logo);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) files.push(new File([blob], `wodxp-${monthSlug}-${pages[i].key}.png`, { type: 'image/png' }));
  }
  return files;
}

function RecapBlockView({ block }: { block: RecapBlock }) {
  if (block.kind === 'tiles') {
    return (
      <div className="grid grid-cols-2 gap-2">
        {block.tiles.map((t, i) => (
          <div key={i} className="rounded-xl px-3 py-2.5" style={{ backgroundColor: t.tint ?? C.surface }}>
            <p className="truncate text-[11px]" style={{ color: t.tint ? t.color : C.muted }}>{t.label}</p>
            <p className="truncate text-xl font-bold" style={{ ...SG, color: t.color && !t.tint ? t.color : C.text }}>
              {t.value}
              {t.delta && <span className="ml-1.5 text-sm" style={{ color: C.xp }}>{t.delta}</span>}
            </p>
            {t.note && <p className="truncate text-[11px] font-medium" style={{ color: t.color ?? C.muted }}>{t.note}</p>}
          </div>
        ))}
      </div>
    );
  }
  if (block.kind === 'list') {
    return (
      <div className="rounded-xl px-3 py-2.5" style={{ backgroundColor: C.surface }}>
        <p className="mb-1 text-[11px]" style={{ color: C.muted }}>{block.title}</p>
        {block.rows.map((r) => (
          <div key={r.rank} className="flex items-center gap-2 py-1 text-sm">
            <span className="w-4 font-bold" style={{ ...SG, color: r.color }}>{r.rank}</span>
            <span className="truncate">{r.name}</span>
            <span className="ml-auto shrink-0 text-xs" style={{ color: C.muted }}>{r.right}</span>
          </div>
        ))}
      </div>
    );
  }
  if (block.kind === 'bars') {
    const scale = Math.max(1, ...block.items.map((i) => Math.max(i.month, i.avg ?? 0))) * 1.1;
    return (
      <div>
        <p className="mb-1 text-[11px]" style={{ color: C.muted }}>{block.title}</p>
        {block.items.map((it) => {
          const pct = it.avg && it.avg > 0 ? Math.round(((it.month - it.avg) / it.avg) * 100) : null;
          return (
            <div key={it.label} className="mb-2.5">
              <div className="flex justify-between text-xs">
                <span>{it.label}</span>
                <span style={{ color: C.muted, ...MO }}>{pct == null ? it.month : `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`}</span>
              </div>
              <div className="relative mt-1 h-2 rounded-full" style={{ backgroundColor: C.surface }}>
                {it.month > 0 && <div className="h-2 rounded-full" style={{ width: `${Math.max(4, (it.month / scale) * 100)}%`, backgroundColor: it.color, boxShadow: `0 0 6px ${it.color}66` }} />}
                {it.avg != null && it.avg > 0 && <div className="absolute -top-1 h-4 w-0.5" style={{ left: `${(it.avg / scale) * 100}%`, backgroundColor: C.text }} />}
              </div>
            </div>
          );
        })}
        <p className="text-[11px]" style={{ color: C.muted }}>Line = your monthly average (last 6 months)</p>
      </div>
    );
  }
  if (block.kind === 'lines') {
    return (
      <div className="flex flex-col gap-2">
        {block.items.map((l, i) => (
          <div key={i} className="truncate rounded-xl border-l-4 px-3 py-2.5 text-sm" style={{ backgroundColor: C.surface, borderColor: l.color }}>
            {l.icon} {l.text}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="rounded-xl px-3 py-3" style={{ backgroundColor: `${C.mobility}26` }}>
      <p className="text-[11px]" style={{ color: C.mobility }}>{block.label}</p>
      <p className="mt-1 text-base font-semibold" style={SG}>{block.text}</p>
    </div>
  );
}

function MonthlyRecapModal({ summary, username, premiumLocked, onClose }: {
  summary: MonthlySummary; username: string; premiumLocked: boolean; onClose: () => void;
}) {
  const pages = React.useMemo(() => buildRecapPages(summary, premiumLocked), [summary, premiumLocked]);
  const trackRef = React.useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [canHover, setCanHover] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [scope, setScope] = useState<'page' | 'all'>('page');
  const [showName, setShowName] = useState(false);
  const [showAvg, setShowAvg] = useState(false);
  const [files, setFiles] = useState<File[] | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);

  React.useEffect(() => {
    try {
      setCanHover(window.matchMedia('(hover: hover) and (pointer: fine)').matches);
      setReduceMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch { /* older browsers */ }
  }, []);

  // Premium content can disappear once premium status loads; nothing left → just close.
  React.useEffect(() => {
    if (pages.length === 0) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages.length]);

  const go = (i: number) => {
    const el = trackRef.current;
    if (!el) return;
    const idx = Math.max(0, Math.min(pages.length - 1, i));
    el.scrollTo({ left: idx * el.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
  };
  const onScroll = () => {
    const el = trackRef.current;
    if (!el || el.clientWidth === 0) return;
    setCurrent(Math.round(el.scrollLeft / el.clientWidth));
  };

  // Coming back from the share panel remounts the track; restore the page.
  React.useEffect(() => {
    if (sharing) return;
    const el = trackRef.current;
    if (el) el.scrollLeft = current * el.clientWidth;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing]);

  const hasBars = pages.some((p) => p.blocks.some((b) => b.kind === 'bars'));
  const pageIndex = Math.min(current, pages.length - 1);

  // Images are rendered ahead of the tap, so navigator.share() runs directly
  // inside the click (Safari rejects a share started after async work).
  React.useEffect(() => {
    if (!sharing || pages.length === 0) return;
    let cancelled = false;
    setFiles(null);
    const chosen = scope === 'all' ? pages : [pages[pageIndex]];
    renderRecapImages(chosen, summary, username, { showName, showAvg }).then((f) => {
      if (cancelled) return;
      setFiles(f);
      setPreviewUrl(f[0] ? URL.createObjectURL(f[0]) : null);
    });
    return () => { cancelled = true; };
  }, [sharing, scope, showName, showAvg, pageIndex, pages, summary, username]);
  React.useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const canShareFiles = !!files && files.length > 0 && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files });

  const saveImages = () => {
    if (!files) return;
    files.forEach((f, i) => {
      window.setTimeout(() => {
        const url = URL.createObjectURL(f);
        const a = document.createElement('a');
        a.href = url;
        a.download = f.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, i * 400);
    });
    setShareNote(files.length > 1 ? 'Images saved' : 'Image saved');
  };
  const shareImages = () => {
    if (!files || !canShareFiles) { saveImages(); return; }
    navigator.share({ files }).then(() => setShareNote('Shared!')).catch((e: { name?: string }) => {
      if (e?.name === 'AbortError') return;
      saveImages();
    });
  };

  if (pages.length === 0) return null;
  const month = recapMonthName(summary.month);

  return (
    <SafeModalShell>
      <style>{'.wodxp-recap-track{scrollbar-width:none}.wodxp-recap-track::-webkit-scrollbar{display:none}'}</style>
      <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-3xl border" style={{ borderColor: C.xp, backgroundColor: C.bg, boxShadow: `0 0 24px ${C.xp}33` }}>
        <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-10 rounded-full p-1.5" style={{ color: C.muted }}>
          <X size={20} />
        </button>

        {/* Fixed top: logo and month */}
        <div className="flex items-center gap-3 px-5 pb-2 pt-5">
          <img src="/icon-512.png" alt="WODXP" className="h-16 w-16 rounded-2xl" />
          <div className="min-w-0">
            <h2 className="text-xl font-bold leading-tight" style={SG}>My {month}</h2>
            <p className="truncate text-xs" style={{ color: C.muted }}>{recapSubtitle(summary)}{username ? `, ${username}` : ''}</p>
          </div>
        </div>

        {!sharing ? (
          <>
            {/* Swipeable middle */}
            <div ref={trackRef} onScroll={onScroll} className="wodxp-recap-track flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto">
              {pages.map((p) => (
                <section key={p.key} className="flex w-full shrink-0 snap-start flex-col gap-2 overflow-y-auto px-5 py-2" style={{ minHeight: 340 }}>
                  <p className="text-xs" style={{ color: C.muted }}>{p.title}</p>
                  {p.blocks.map((b, i) => <RecapBlockView key={i} block={b} />)}
                </section>
              ))}
            </div>

            {pages.length > 1 && (
              <div className="flex items-center justify-center gap-3 px-5 pt-2">
                {canHover && (
                  <button onClick={() => go(pageIndex - 1)} aria-label="Previous" disabled={pageIndex === 0} className="rounded-lg border p-1 disabled:opacity-30" style={{ borderColor: C.border, color: C.muted }}>
                    <ChevronLeft size={16} />
                  </button>
                )}
                <div className="flex items-center gap-1.5">
                  {pages.map((p, i) => (
                    <button key={p.key} onClick={() => go(i)} aria-label={`Page ${i + 1}`} className="h-2 rounded-full transition-all"
                      style={{ width: i === pageIndex ? 18 : 8, backgroundColor: i === pageIndex ? C.xp : C.border }}></button>
                  ))}
                </div>
                {canHover && (
                  <button onClick={() => go(pageIndex + 1)} aria-label="Next" disabled={pageIndex === pages.length - 1} className="rounded-lg border p-1 disabled:opacity-30" style={{ borderColor: C.border, color: C.muted }}>
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-2">
            <div className="flex justify-center">
              {previewUrl
                ? <img src={previewUrl} alt="Share preview" className="h-56 rounded-xl border" style={{ borderColor: C.border }} />
                : <div className="flex h-56 w-[126px] items-center justify-center rounded-xl border text-xs" style={{ borderColor: C.border, color: C.muted }}>Preparing…</div>}
            </div>
            {pages.length > 1 && (
              <div className="grid grid-cols-2 gap-2">
                {(['page', 'all'] as const).map((v) => (
                  <button key={v} onClick={() => setScope(v)} className="rounded-xl border py-2 text-xs font-semibold"
                    style={{ borderColor: scope === v ? C.xp : C.border, color: scope === v ? C.xp : C.muted }}>
                    {v === 'page' ? 'This page' : `All pages (${pages.length})`}
                  </button>
                ))}
              </div>
            )}
            {scope === 'all' && <p className="text-[11px]" style={{ color: C.muted }}>Some apps only accept one image at a time.</p>}
            <label className="flex items-center justify-between text-sm">
              <span>Show my username</span>
              <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} className="h-4 w-4" style={{ accentColor: C.xp }} />
            </label>
            {hasBars && (
              <label className="flex items-center justify-between text-sm">
                <span>Compare with my average</span>
                <input type="checkbox" checked={showAvg} onChange={(e) => setShowAvg(e.target.checked)} className="h-4 w-4" style={{ accentColor: C.xp }} />
              </label>
            )}
            <div className="mt-1 flex flex-col gap-2">
              {canShareFiles && (
                <button onClick={shareImages} disabled={!files} className="flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold disabled:opacity-40" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
                  <Share2 size={16} /> Share
                </button>
              )}
              <button onClick={saveImages} disabled={!files} className="flex items-center justify-center gap-2 rounded-2xl border py-3 text-sm font-bold disabled:opacity-40"
                style={canShareFiles ? { borderColor: C.border, color: C.text, ...SG } : { backgroundColor: C.xp, borderColor: C.xp, color: '#04140A', ...SG }}>
                <Download size={16} /> {files && files.length > 1 ? 'Save images' : 'Save image'}
              </button>
              {shareNote && <p className="text-center text-xs" style={{ color: C.xp }}>{shareNote}</p>}
              <button onClick={() => { setSharing(false); setShareNote(null); }} className="py-1 text-xs" style={{ color: C.muted }}>Back to recap</button>
            </div>
          </div>
        )}

        {/* Fixed bottom: tagline, url and Share */}
        <div className="mt-2 flex items-center justify-between border-t px-5 pb-4 pt-3" style={{ borderColor: C.border }}>
          <div>
            <p className="text-[11px] font-semibold" style={SG}>Train. Level Up. Challenge.</p>
            <p className="text-sm font-bold" style={{ ...SG, color: C.mobility }}>www.wodxp.com</p>
          </div>
          {!sharing && (
            <LedBorderButton onClick={() => { setShareNote(null); setSharing(true); }} radius={12}
              className="flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
              <Share2 size={15} /> Share
            </LedBorderButton>
          )}
        </div>
      </div>
    </SafeModalShell>
  );
}

// ─── Onboarding carousel (backlog 14) ─────────────────────────────────────────
// Shown once per account (user_stats.onboarding_seen_at, set by mark_onboarding_seen) and
// reopenable from Profile → "How WODXP works". Each page can also be shared as a story image.
// image: a picture drawn in the app's style (public/onboarding). 'square' = rounded square, 'card' = tall rounded card.
interface OnboardingPage { key: string; emoji: string; title: string; text: string; color: string; premium?: boolean; image?: string; imageShape?: 'square' | 'card' }
const ONBOARDING_PAGES: OnboardingPage[] = [
  { key: 'xp', emoji: '⚡', title: 'Train. Earn XP. Level up.', color: C.xp,
    text: 'Every workout gives you XP. Collect it, level up and unlock new movements. Train on back-to-back days to build a streak.' },
  { key: 'workouts', emoji: '🏋️', title: 'Workouts built for you', color: C.xp, image: '/onboarding/workouts.png', imageShape: 'square',
    text: 'Pick kettlebell, dumbbell or bodyweight, your goal and how much time you have. WODXP builds the workout and favours moves you have done least. Go easy on a body part with Upper or Lower body.' },
  { key: 'attributes', emoji: '📊', title: 'Three attributes', color: C.mobility, image: '/onboarding/attributes.png', imageShape: 'square',
    text: 'Strength, Mobility and Endurance level up separately. Higher attribute levels unlock harder movements.' },
  { key: 'bosses', emoji: '⚔️', title: 'Bosses and Level Challenges', color: C.conditioning,
    text: 'Every level has a goal to beat. Defeat bosses like Gym Goblin to earn big XP rewards.' },
  { key: 'tests', emoji: '🎯', title: 'Fitness Tests', color: C.mobility, premium: true, image: '/onboarding/tests.png', imageShape: 'square',
    text: 'Test your endurance or strength and follow your progress over time.' },
  { key: 'classic', emoji: '🏆', title: 'Classic Challenges', color: C.conditioning, premium: true,
    text: 'Take on 15 classic challenges and go for bronze, silver and gold.' },
  { key: 'friends', emoji: '👥', title: 'Train with friends', color: C.xp,
    text: 'Challenge a friend to a duel or a shared challenge.' },
  { key: 'start', emoji: '🚀', title: "Let's go!", color: C.xp, image: '/onboarding/start.png', imageShape: 'card',
    text: 'Adjust weight, reps and sets for every exercise, and watch your progress grow over time.' },
];

function drawOnboardingPage(ctx: CanvasRenderingContext2D, page: OnboardingPage, logo: HTMLImageElement | null, pic: HTMLImageElement | null) {
  const X = 90;
  const CW = RECAP_W - X * 2;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, RECAP_W, RECAP_H);
  ctx.save();
  ctx.shadowColor = C.xp;
  ctx.shadowBlur = 40;
  ctx.strokeStyle = C.xp;
  ctx.lineWidth = 4;
  recapRoundRect(ctx, 30, 30, RECAP_W - 60, RECAP_H - 60, 56);
  ctx.stroke();
  ctx.restore();

  if (logo) {
    ctx.save();
    recapRoundRect(ctx, X, 100, 200, 200, 44);
    ctx.clip();
    ctx.drawImage(logo, X, 100, 200, 200);
    ctx.restore();
  }
  const hx = logo ? X + 230 : X;
  ctx.fillStyle = C.text;
  ctx.font = RF(700, 80, 'oswald');
  ctx.fillText('WODXP', hx, 210);
  ctx.fillStyle = C.muted;
  ctx.font = RF(400, 36, 'inter');
  ctx.fillText('Gamified kettlebell, dumbbell & bodyweight training', hx, 262, RECAP_W - hx - X);

  // Badge: a picture from the app (round or card) or an emoji
  let y = 960;
  if (pic && page.imageShape) {
    const ch = pic.width / pic.height > 0.9 ? 600 : 700, cw = Math.round(ch * pic.width / pic.height), cx = (RECAP_W - cw) / 2, cy = 340;
    ctx.save();
    recapRoundRect(ctx, cx, cy, cw, ch, 40);
    ctx.clip();
    ctx.drawImage(pic, cx, cy, cw, ch);
    ctx.restore();
    ctx.strokeStyle = page.color;
    ctx.lineWidth = 5;
    recapRoundRect(ctx, cx, cy, cw, ch, 40);
    ctx.stroke();
    y = cy + ch + 110;
  } else {
    const R = 180, cy = 640;
    ctx.fillStyle = `${page.color}26`;
    ctx.beginPath();
    ctx.arc(RECAP_W / 2, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = page.color;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = "200px 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif";
    ctx.fillStyle = C.text;
    ctx.fillText(page.emoji, RECAP_W / 2, 710);
    y = 960;
  }
  ctx.textAlign = 'center';

  // Title and text
  ctx.fillStyle = C.text;
  ctx.font = RF(700, 96, 'oswald');
  recapWrap(ctx, page.title, CW, 3).forEach((line) => { ctx.fillText(line, RECAP_W / 2, y); y += 112; });
  if (page.premium) {
    y += 4;
    ctx.fillStyle = page.color;
    ctx.font = RF(700, 40, 'inter');
    ctx.fillText('PREMIUM', RECAP_W / 2, y);
    y += 40;
  }
  y += 36;
  ctx.fillStyle = C.muted;
  ctx.font = RF(400, 46, 'inter');
  recapWrap(ctx, page.text, CW - 40, 6).forEach((line) => { ctx.fillText(line, RECAP_W / 2, y); y += 66; });

  // Footer
  ctx.textAlign = 'left';
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X, 1670);
  ctx.lineTo(X + CW, 1670);
  ctx.stroke();
  ctx.fillStyle = C.text;
  ctx.font = RF(600, 40, 'oswald');
  ctx.fillText('Train. Level Up. Challenge.', X, 1752);
  ctx.fillStyle = C.mobility;
  ctx.font = RF(700, 54, 'oswald');
  ctx.fillText('www.wodxp.com', X, 1826);
}

async function renderOnboardingImages(pages: OnboardingPage[]): Promise<File[]> {
  try {
    await Promise.all([
      document.fonts?.load(RF(700, 80, 'oswald')),
      document.fonts?.load(RF(600, 40, 'oswald')),
      document.fonts?.load(RF(400, 30, 'inter')),
      document.fonts?.load(RF(700, 40, 'inter')),
    ]);
  } catch { /* fall back to system fonts */ }
  let logo: HTMLImageElement | null = null;
  try {
    const img = new Image();
    img.src = '/icon-512.png';
    await img.decode();
    logo = img;
  } catch { logo = null; }
  const files: File[] = [];
  for (const page of pages) {
    const canvas = document.createElement('canvas');
    canvas.width = RECAP_W;
    canvas.height = RECAP_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    let pic: HTMLImageElement | null = null;
    if (page.image) {
      try { const im = new Image(); im.src = page.image; await im.decode(); pic = im; } catch { pic = null; }
    }
    drawOnboardingPage(ctx, page, logo, pic);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) files.push(new File([blob], `wodxp-${page.key}.png`, { type: 'image/png' }));
  }
  return files;
}

function OnboardingModal({ onClose }: { onClose: () => void }) {
  const pages = ONBOARDING_PAGES;
  const trackRef = React.useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [canHover, setCanHover] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [scope, setScope] = useState<'page' | 'all'>('page');
  const [files, setFiles] = useState<File[] | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);

  React.useEffect(() => {
    try {
      setCanHover(window.matchMedia('(hover: hover) and (pointer: fine)').matches);
      setReduceMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch { /* older browsers */ }
  }, []);

  const go = (i: number) => {
    const el = trackRef.current;
    if (!el) return;
    const idx = Math.max(0, Math.min(pages.length - 1, i));
    el.scrollTo({ left: idx * el.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
  };
  const onScroll = () => {
    const el = trackRef.current;
    if (!el || el.clientWidth === 0) return;
    setCurrent(Math.round(el.scrollLeft / el.clientWidth));
  };
  React.useEffect(() => {
    if (sharing) return;
    const el = trackRef.current;
    if (el) el.scrollLeft = current * el.clientWidth;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing]);

  const pageIndex = Math.min(current, pages.length - 1);
  const last = pageIndex === pages.length - 1;

  // Images are rendered ahead of the tap so navigator.share() runs directly inside the click.
  React.useEffect(() => {
    if (!sharing) return;
    let cancelled = false;
    setFiles(null);
    renderOnboardingImages(scope === 'all' ? pages : [pages[pageIndex]]).then((f) => {
      if (cancelled) return;
      setFiles(f);
      setPreviewUrl(f[0] ? URL.createObjectURL(f[0]) : null);
    });
    return () => { cancelled = true; };
  }, [sharing, scope, pageIndex, pages]);
  React.useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const canShareFiles = !!files && files.length > 0 && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files });
  const saveImages = () => {
    if (!files) return;
    files.forEach((f, i) => {
      window.setTimeout(() => {
        const url = URL.createObjectURL(f);
        const a = document.createElement('a');
        a.href = url;
        a.download = f.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, i * 400);
    });
    setShareNote(files.length > 1 ? 'Images saved' : 'Image saved');
  };
  const shareImages = () => {
    if (!files || !canShareFiles) { saveImages(); return; }
    navigator.share({ files }).then(() => setShareNote('Shared!')).catch((e: { name?: string }) => {
      if (e?.name === 'AbortError') return;
      saveImages();
    });
  };

  return (
    <SafeModalShell>
      <style>{'.wodxp-recap-track{scrollbar-width:none}.wodxp-recap-track::-webkit-scrollbar{display:none}'}</style>
      <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-3xl border" style={{ borderColor: C.xp, backgroundColor: C.bg, boxShadow: `0 0 24px ${C.xp}33` }}>
        <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-10 rounded-full p-1.5" style={{ color: C.muted }}>
          <X size={20} />
        </button>
        <div className="flex items-center gap-3 px-5 pb-2 pt-5">
          <img src="/icon-512.png" alt="WODXP" className="h-16 w-16 rounded-2xl" />
          <div className="min-w-0">
            <h2 className="text-xl font-bold leading-tight" style={SG}>Welcome to WODXP</h2>
            <p className="truncate text-xs" style={{ color: C.muted }}>How it works</p>
          </div>
        </div>

        {!sharing ? (
          <>
            <div ref={trackRef} onScroll={onScroll} className="wodxp-recap-track flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto">
              {pages.map((p) => (
                <section key={p.key} className="flex w-full shrink-0 snap-start flex-col items-center justify-center gap-3 overflow-y-auto px-6 py-4 text-center" style={{ minHeight: 340 }}>
                  {p.image ? (
                    <img src={p.image} alt="" className={`${p.imageShape === 'card' ? 'h-44' : 'h-48 w-48'} rounded-2xl border-2`} style={{ borderColor: p.color }} />
                  ) : (
                    <div className="flex h-24 w-24 items-center justify-center rounded-full text-5xl" style={{ backgroundColor: `${p.color}26`, border: `2px solid ${p.color}` }}>{p.emoji}</div>
                  )}
                  <h3 className="text-2xl font-bold" style={SG}>{p.title}</h3>
                  {p.premium && <span className="rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider" style={{ backgroundColor: `${p.color}26`, color: p.color }}>Premium</span>}
                  <p className="text-sm leading-relaxed" style={{ color: C.muted }}>{p.text}</p>
                </section>
              ))}
            </div>
            <div className="flex items-center justify-center gap-3 px-5 pt-2">
              {canHover && (
                <button onClick={() => go(pageIndex - 1)} aria-label="Previous" disabled={pageIndex === 0} className="rounded-lg border p-1 disabled:opacity-30" style={{ borderColor: C.border, color: C.muted }}>
                  <ChevronLeft size={16} />
                </button>
              )}
              <div className="flex items-center gap-1.5">
                {pages.map((p, i) => (
                  <button key={p.key} onClick={() => go(i)} aria-label={`Page ${i + 1}`} className="h-2 rounded-full transition-all"
                    style={{ width: i === pageIndex ? 18 : 8, backgroundColor: i === pageIndex ? C.xp : C.border }}></button>
                ))}
              </div>
              {canHover && (
                <button onClick={() => go(pageIndex + 1)} aria-label="Next" disabled={last} className="rounded-lg border p-1 disabled:opacity-30" style={{ borderColor: C.border, color: C.muted }}>
                  <ChevronRight size={16} />
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-2">
            <div className="flex justify-center">
              {previewUrl
                ? <img src={previewUrl} alt="Share preview" className="h-56 rounded-xl border" style={{ borderColor: C.border }} />
                : <div className="flex h-56 w-[126px] items-center justify-center rounded-xl border text-xs" style={{ borderColor: C.border, color: C.muted }}>Preparing…</div>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['page', 'all'] as const).map((v) => (
                <button key={v} onClick={() => setScope(v)} className="rounded-xl border py-2 text-xs font-semibold"
                  style={{ borderColor: scope === v ? C.xp : C.border, color: scope === v ? C.xp : C.muted }}>
                  {v === 'page' ? 'This page' : `All pages (${pages.length})`}
                </button>
              ))}
            </div>
            {scope === 'all' && <p className="text-[11px]" style={{ color: C.muted }}>Some apps only accept one image at a time.</p>}
            <div className="mt-1 flex flex-col gap-2">
              {canShareFiles && (
                <button onClick={shareImages} disabled={!files} className="flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold disabled:opacity-40" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
                  <Share2 size={16} /> Share
                </button>
              )}
              <button onClick={saveImages} disabled={!files} className="flex items-center justify-center gap-2 rounded-2xl border py-3 text-sm font-bold disabled:opacity-40"
                style={canShareFiles ? { borderColor: C.border, color: C.text, ...SG } : { backgroundColor: C.xp, borderColor: C.xp, color: '#04140A', ...SG }}>
                <Download size={16} /> {files && files.length > 1 ? 'Save images' : 'Save image'}
              </button>
              {shareNote && <p className="text-center text-xs" style={{ color: C.xp }}>{shareNote}</p>}
              <button onClick={() => { setSharing(false); setShareNote(null); }} className="py-1 text-xs" style={{ color: C.muted }}>Back</button>
            </div>
          </div>
        )}

        <div className="mt-2 flex items-center justify-between gap-3 border-t px-5 pb-4 pt-3" style={{ borderColor: C.border }}>
          {!sharing ? (
            <>
              {last ? (
                <button onClick={() => { setShareNote(null); setSharing(true); }} className="flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold" style={{ borderColor: C.border, color: C.muted, ...SG }}>
                  <Share2 size={14} /> Share
                </button>
              ) : (
                <button onClick={onClose} className="px-1 py-2.5 text-xs font-semibold" style={{ color: C.muted, ...SG }}>Skip</button>
              )}
              <div className="flex items-center gap-2">
                {!last && (
                  <button onClick={() => { setShareNote(null); setSharing(true); }} aria-label="Share this page" className="rounded-xl border p-2.5" style={{ borderColor: C.border, color: C.muted }}>
                    <Share2 size={14} />
                  </button>
                )}
                <LedBorderButton onClick={() => (last ? onClose() : go(pageIndex + 1))} radius={12}
                  className="flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
                  {last ? "Let's go" : 'Next'}
                </LedBorderButton>
              </div>
            </>
          ) : (
            <div>
              <p className="text-[11px] font-semibold" style={SG}>Train. Level Up. Challenge.</p>
              <p className="text-sm font-bold" style={{ ...SG, color: C.mobility }}>www.wodxp.com</p>
            </div>
          )}
        </div>
      </div>
    </SafeModalShell>
  );
}

// ─── Streak & Level-up messages ────────────────────────────────────────────────
const STREAK_MESSAGES: Record<3 | 5 | 7, string[]> = {
  3: [
    'Great streak! Remember to fuel your body well.',
    'Stay strong. Eat well, sleep well, train smart.',
    'Keep moving — but listen to your body.',
  ],
  5: [
    'Five days strong! Recovery is part of training.',
    "Don't forget to rest. That's when you get stronger.",
    'Train hard. Recover harder.',
  ],
  7: [
    "7-day streak! You've earned a recovery day.",
    'Take a break. Come back stronger.',
    "Rest isn't quitting. It's part of the plan.",
    'Great work! Hydrate, refuel and recharge.',
  ],
};

const LEVEL_UP_MESSAGES: string[] = [
  'LEVEL UP! Great work — you earned it!',
  'New level unlocked! Keep it going!',
  "You did it! Another level conquered.",
  'Stronger. Better. Level up!',
  'Great job! Your hard work is paying off.',
  'Boom! New level reached!',
  "Nice work! You're getting stronger.",
  'Progress unlocked! Keep pushing!',
  'Another level down. Great job!',
  'You showed up. You trained. You leveled up!',
  "Well earned! Welcome to the next level.",
  'That effort paid off. LEVEL UP!',
  "You're on fire! New level unlocked.",
  'Hard work = progress. Great job!',
  "Level complete. You're stronger than yesterday!",
];

// Paired continue/quit button texts for the early-quit confirmation dialog —
// kept as matched pairs (not independently randomized) so the joke/tone in
// each row lands correctly (e.g. "The family is watching" <-> "Family, forgive me").
const QUIT_CONFIRM_PAIRS: { keepTraining: string; quit: string }[] = [
  { keepTraining: 'No way, José — keep going!', quit: 'Not my day — end workout.' },
  { keepTraining: 'Back in the box — keep training!', quit: "I need more rest — I'm done." },
  { keepTraining: "The XP is waiting — continue!", quit: 'No XP today — end workout.' },
  { keepTraining: 'Not finished yet — keep going!', quit: "I'm calling it — finish now." },
  { keepTraining: "One more round — let's go!", quit: "Save it for tomorrow — I'm done." },
  { keepTraining: 'Back to work — continue workout!', quit: 'My battery is empty — end workout.' },
  { keepTraining: 'You almost escaped — get back in!', quit: "I'm out — no XP for me." },
  { keepTraining: 'The family is watching — keep going!', quit: 'Family, forgive me — I\'m done!' },
  { keepTraining: "XP isn't free — earn it!", quit: 'Rest mode activated — finish workout.' },
  { keepTraining: 'Get back in there — finish strong!', quit: 'Okay body, you win — end workout.' },
];

function randomFrom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Compares stats before/after a workout and returns any popups earned this session. */
function detectSessionPopups(prev: UserStats, next: UserStats): { levelUps: { attribute: string; level: number }[]; streakMessage: string | null } {
  const levelUps: { attribute: string; level: number }[] = [];
  const attrs: { key: keyof UserStats; label: string }[] = [
    { key: 'level_strength', label: 'Strength' },
    { key: 'level_mobility', label: 'Mobility' },
    { key: 'level_conditioning', label: 'Conditioning' },
  ];
  for (const { key, label } of attrs) {
    if ((next[key] as number) > (prev[key] as number)) {
      levelUps.push({ attribute: label, level: next[key] as number });
    }
  }

  let streakMessage: string | null = null;
  if ([3, 5, 7].includes(next.current_streak) && next.current_streak !== prev.current_streak) {
    streakMessage = randomFrom(STREAK_MESSAGES[next.current_streak as 3 | 5 | 7]);
  }

  return { levelUps, streakMessage };
}

function SaveFavoriteCard({ favorite }: { favorite: { unlocked: boolean; count: number; canSave: boolean; onSave: (name: string) => Promise<string | null> } }) {
  const [name, setName] = useState(() => `Workout ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!favorite.canSave) return null;
  if (!favorite.unlocked) {
    return (
      <div className="mt-6 flex items-center justify-center gap-2 rounded-xl border px-4 py-3" style={{ borderColor: C.border, backgroundColor: C.surface, color: C.muted }}>
        <Star size={14} /> <span className="text-xs font-semibold" style={SG}>Save as favorite · Unlocks at level {FAVORITE_UNLOCK_LEVEL}</span>
      </div>
    );
  }
  if (saved) {
    return <p className="mt-6 flex items-center justify-center gap-2 text-sm font-semibold" style={{ color: C.xp, ...SG }}><Star size={14} fill={C.xp} /> Saved. Find it under Generate Workout.</p>;
  }
  if (favorite.count >= MAX_FAVORITES) {
    return <p className="mt-6 text-center text-xs" style={{ color: C.muted }}>You have {MAX_FAVORITES} favorite workouts. Delete one under Generate Workout to save another.</p>;
  }
  return (
    <div className="mt-6">
      {!open ? (
        <button onClick={() => setOpen(true)} className="flex w-full items-center justify-center gap-2 rounded-2xl border py-3 text-sm font-bold" style={{ borderColor: C.xp, color: C.xp, ...SG }}>
          <Star size={14} /> Save as favorite
        </button>
      ) : (
        <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider" style={{ color: C.muted }}>Name your favorite</p>
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" style={{ borderColor: C.border, backgroundColor: C.bg, color: C.text }} />
          {error && <p className="mt-2 text-xs" style={{ color: C.conditioning }}>{error}</p>}
          <div className="mt-3 flex gap-2">
            <button onClick={() => setOpen(false)} className="flex-1 rounded-xl border py-2 text-xs font-semibold" style={{ borderColor: C.border, color: C.muted }}>Cancel</button>
            <button disabled={saving || name.trim().length === 0} onClick={async () => { setSaving(true); setError(null); const err = await favorite.onSave(name.trim()); setSaving(false); if (err) setError(err); else setSaved(true); }}
              className="flex-1 rounded-xl py-2 text-xs font-bold disabled:opacity-40" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Save</button>
          </div>
        </div>
      )}
    </div>
  );
}

function CompleteScreen({ xpEarned, exerciseSummary, levelUps, streakMessage, newlyUnlocked, specialUnlocked, unlockedChallenge, xpCapped, clearedChallenges, favorite, onHome }: {
  specialUnlocked: string[];
  favorite: { unlocked: boolean; count: number; canSave: boolean; onSave: (name: string) => Promise<string | null> };
  xpEarned: number;
  exerciseSummary: SessionExerciseSummary[];
  clearedChallenges: ChallengeClear[];
  levelUps: { attribute: string; level: number }[];
  streakMessage: string | null;
  newlyUnlocked: number;
  unlockedChallenge: { name: string; isBoss: boolean } | null;
  xpCapped: boolean;
  onHome: () => void;
}) {
  const levelUpMessage = levelUps.length > 0 ? randomFrom(LEVEL_UP_MESSAGES) : null;
  React.useEffect(() => {
    if (levelUps.length > 0 || newlyUnlocked > 0 || unlockedChallenge) void playSound('levelUp');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 text-center" style={{ backgroundColor: C.bg }}>
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full" style={{ backgroundColor: `${C.xp}1F`, border: `2px solid ${C.xp}`, boxShadow: `0 0 24px ${C.xp}66` }}>
        <Check size={48} strokeWidth={3} style={{ color: C.xp }} />
      </div>
      <h1 className="text-3xl font-bold" style={SG}>Workout Saved!</h1>
      <p className="mt-2" style={{ color: C.muted }}>Your progress has been recorded.</p>

      {clearedChallenges.map((c) => (
        <div key={c.invite_id} className="mt-4 w-full rounded-2xl border p-5" style={{ borderColor: C.mobility, backgroundColor: `${C.mobility}15` }}>
          <p className="text-lg font-bold" style={{ color: C.mobility, ...SG }}>{FRIENDS_TEXT.clearedTogether}</p>
          <p className="mt-1 text-sm" style={{ color: C.text }}>{c.name}: <span style={MO}>{c.result} / {c.target}</span></p>
          <p className="mt-1 text-xs" style={{ color: C.muted }}>
            {c.recipient_bonus ? `+${c.recipient_bonus.points} bonus XP` : 'Completed without bonus XP'}
            {c.friends_xp ? ` · +${c.friends_xp.points} Friends XP` : ''}
          </p>
        </div>
      ))}

      {levelUpMessage && (
        <motion.div
          className="mt-6 w-full rounded-2xl border p-5"
          style={{ borderColor: C.xp, backgroundColor: `${C.xp}15`, boxShadow: `0 0 20px ${C.xp}33` }}
          initial={{ scale: 0.85, opacity: 0 }}
          animate={{ scale: [0.85, 1.04, 1], opacity: 1 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        >
          <p className="text-lg font-bold" style={{ color: C.xp, ...SG }}>{levelUpMessage}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {levelUps.map((lu, i) => (
              <motion.span key={lu.attribute} className="rounded-full px-3 py-1 text-xs font-bold" style={{ backgroundColor: `${C.xp}22`, color: C.xp, ...MO }}
                initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.08 }}>
                {lu.attribute} → Lv <NumberRoll value={lu.level} duration={0.5} />
              </motion.span>
            ))}
          </div>
        </motion.div>
      )}

      {newlyUnlocked > 0 && (
        <div className="mt-4 w-full rounded-2xl border p-5" style={{ borderColor: C.mobility, backgroundColor: `${C.mobility}15`, boxShadow: `0 0 20px ${C.mobility}33` }}>
          <p className="flex items-center justify-center gap-2 text-lg font-bold" style={{ color: C.mobility, ...SG }}>
            <Sparkles size={20} /> You unlocked new movements!
          </p>
          <p className="mt-1 text-sm" style={{ color: C.text }}>
            {newlyUnlocked} new {newlyUnlocked === 1 ? 'exercise is' : 'exercises are'} now available to train.
          </p>
        </div>
      )}

      {specialUnlocked.map((key) => (
        <div key={key} className="mt-4 w-full rounded-2xl border p-5" style={{ borderColor: C.xp, backgroundColor: `${C.xp}15`, boxShadow: `0 0 20px ${C.xp}33` }}>
          <p className="flex items-center justify-center gap-2 text-lg font-bold" style={{ color: C.xp, ...SG }}>
            <Sparkles size={20} /> Special exercise unlocked!
          </p>
          <p className="mt-1 text-sm" style={{ color: C.text }}>{SPECIAL_UNLOCKS[key]?.unlockedText ?? 'It is now in Exercises under Special.'}</p>
        </div>
      ))}

      {unlockedChallenge && (
        <div className="mt-4 w-full rounded-2xl border p-5" style={{ borderColor: unlockedChallenge.isBoss ? C.boss : C.xp, backgroundColor: `${unlockedChallenge.isBoss ? C.boss : C.xp}15`, boxShadow: `0 0 20px ${unlockedChallenge.isBoss ? C.boss : C.xp}33` }}>
          <p className="flex items-center justify-center gap-2 text-lg font-bold" style={{ color: unlockedChallenge.isBoss ? C.boss : C.xp, ...SG }}>
            {unlockedChallenge.isBoss ? <Swords size={20} /> : <Trophy size={20} />}
            {unlockedChallenge.isBoss ? 'Boss Battle unlocked!' : 'Level Challenge unlocked!'}
          </p>
          <p className="mt-1 text-sm" style={{ color: C.text }}>{unlockedChallenge.name} is now available on Home.</p>
        </div>
      )}

      {streakMessage && (
        <div className="mt-4 w-full rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="flex items-center justify-center gap-2 text-sm font-medium" style={{ color: C.text }}>
            <Flame size={16} color="#FF9D4D" fill="#FF9D4D" /> {streakMessage}
          </p>
        </div>
      )}

      <div className="mt-6 w-full rounded-2xl border p-5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <p className="text-sm" style={{ color: C.muted }}>XP earned this session</p>
        <p className="mt-1 text-4xl font-bold" style={{ color: C.xp, ...MO }}>+<NumberRoll value={xpEarned} duration={0.8} /></p>
      </div>
      {exerciseSummary.length > 0 && (
        <div className="mt-4 w-full rounded-2xl border p-4 text-left" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider" style={{ color: C.muted }}>Your exercises</p>
          <div className="flex flex-col gap-2.5">
            {exerciseSummary.map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold" style={{ color: C.text, ...SG }}>{e.name}</p>
                  <p className="text-[11px]" style={{ color: C.muted, ...MO }}>
                    Done {e.times}× · Best {e.best}
                  </p>
                </div>
                {e.flag && (
                  <span className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider"
                    style={{ backgroundColor: `${e.flag === 'pb' ? C.xp : C.mobility}22`, color: e.flag === 'pb' ? C.xp : C.mobility, ...MO }}>
                    {e.flag === 'pb' ? '▲ New best' : 'First time'}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {xpCapped && (
        <p className="mt-3 text-xs leading-relaxed" style={{ color: C.muted }}>
          You've hit today's XP limit (2 workouts/day) — this session was still saved, but XP resumes tomorrow.
        </p>
      )}
      <SaveFavoriteCard favorite={favorite} />
      <button onClick={onHome} className="mt-8 w-full rounded-2xl py-4 text-lg font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
        Back to Home
      </button>
    </div>
  );
}

/** Full-screen overlay showing the two-pose illustration + movement info for one exercise. */
/** Splits a flowing instruction paragraph into beginner-friendly numbered steps. */
function splitIntoSteps(text?: string): string[] {
  if (!text) return [];
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function ExerciseDetailModal({ exercise, onClose, blocked, onToggleBlock, starred, onToggleStar, starLocked }: { exercise: Exercise; onClose: () => void; blocked?: boolean; onToggleBlock?: () => void; starred?: boolean; onToggleStar?: () => void; starLocked?: boolean }) {
  const equipment = pickPrimaryEquipment(exercise.equipment);
  const steps = splitIntoSteps(exercise.instructions);

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-auto" style={{ backgroundColor: C.bg }}>
      <div className="flex items-center justify-between px-5 pt-6 pb-2">
        <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <ArrowLeft size={16} style={{ color: C.text }} />
        </button>
        {onToggleStar && (
          <button onClick={starLocked ? undefined : onToggleStar} disabled={starLocked} aria-label={starred ? 'Remove star' : 'Star this exercise'}
            className="flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold"
            style={{ borderColor: starred ? C.xp : C.border, backgroundColor: starred ? `${C.xp}1A` : C.surface, color: starred ? C.xp : C.muted, opacity: starLocked ? 0.5 : 1, ...SG }}>
            <Star size={14} fill={starred ? C.xp : 'none'} /> {starLocked ? `Unlocks at level ${STAR_UNLOCK_LEVEL}` : starred ? 'Starred' : 'Star'}
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col items-center px-5 py-4">
        <div className="flex items-center justify-center" style={{ minHeight: 200 }}>
          <ExerciseVisual exercise={exercise} size={90} />
        </div>

        <div className="mt-6 w-full max-w-sm">
          <h1 className="text-2xl font-bold text-center" style={SG}>{exercise.name}</h1>
          <div className="mt-2 flex items-center justify-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wider rounded-full px-2.5 py-1" style={{ border: `1px solid ${C.border}`, color: C.muted }}>
              {CATEGORY_LABELS[exercise.category]}
            </span>
            <span className="text-xs font-medium uppercase tracking-wider" style={{ color: EQUIPMENT_COLORS[equipment] }}>
              {EQUIPMENT_LABELS[equipment]}
            </span>
            <span className="text-xs font-medium uppercase tracking-wider capitalize" style={{ color: C.muted }}>
              {exercise.difficulty}
            </span>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-2">
            <div className="rounded-xl border p-3 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Unlocks at</p>
              <p className="mt-1 font-bold" style={{ color: C.text, ...MO }}>Lv {exercise.unlock_level}</p>
            </div>
            <div className="rounded-xl border p-3 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Base XP</p>
              <p className="mt-1 font-bold" style={{ color: C.xp, ...MO }}>+{exercise.xp_value}</p>
            </div>
            <div className="rounded-xl border p-3 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Default</p>
              <p className="mt-1 font-bold" style={{ color: C.text, ...MO }}>{exercise.default_sets}×{exercise.default_reps}</p>
            </div>
          </div>

          {steps.length > 0 && (
            <div className="mt-6">
              <h2 className="text-sm font-bold uppercase tracking-wide" style={SG}>How to do it</h2>
              <ol className="mt-3 flex flex-col gap-3">
                {steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                      style={{ backgroundColor: `${C.xp}22`, color: C.xp, ...MO }}
                    >
                      {i + 1}
                    </span>
                    <span className="text-sm leading-relaxed pt-0.5" style={{ color: C.text }}>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {onToggleStar && !starLocked && (
            <p className="mt-4 text-center text-[11px]" style={{ color: C.muted }}>
              {starred ? 'Starred exercises show up more often in your generated workouts.' : 'Star exercises you like and they show up more often in your workouts.'}
            </p>
          )}
          {onToggleBlock && (
            <div className="mt-8 border-t pt-5" style={{ borderColor: C.border }}>
              <button onClick={onToggleBlock} className="flex w-full items-center justify-center gap-2 rounded-2xl border py-3.5 text-sm font-bold"
                style={{ borderColor: blocked ? C.xp : C.border, color: blocked ? C.xp : C.muted, ...SG }}>
                <Ban size={16} /> {blocked ? 'Unblock this exercise' : "Don't show this exercise again"}
              </button>
              <p className="mt-2 text-center text-[11px]" style={{ color: C.muted }}>
                {blocked ? 'It can appear in your workouts again.' : "It won't be picked for your workouts. You can unblock it here anytime."}
              </p>
            </div>
          )}
          </div>
        </div>
      </div>
  );
}

function ExercisesScreen({ exercises, lockedSpecial, blockedIds, onToggleBlock, starredIds, onToggleStar, starLocked }: { lockedSpecial: Exercise[]; exercises: Exercise[]; blockedIds: Set<string>; onToggleBlock: (ex: Exercise) => void; starredIds: Set<string>; onToggleStar: (ex: Exercise) => void; starLocked: boolean }) {
  const [showBlocked, setShowBlocked] = useState(false);
  const [showStarred, setShowStarred] = useState(false);
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('all');
  const [equipFilter, setEquipFilter] = useState<'all' | Equipment>('all');
  const [selected, setSelected] = useState<Exercise | null>(null);
  const cats = ['all', ...Array.from(new Set([...exercises.map((e) => e.category), ...(lockedSpecial.length > 0 ? ['special' as ExerciseCategory] : [])]))];
  const filtered = exercises.filter((e) => {
    const matchesCat = cat === 'all' || e.category === cat;
    const matchesEquip = equipFilter === 'all' || e.equipment.includes(equipFilter);
    const matchesSearch = e.name.toLowerCase().includes(search.toLowerCase());
    const matchesBlocked = !showBlocked || blockedIds.has(e.id);
    const matchesStarred = !showStarred || starredIds.has(e.id);
    return matchesCat && matchesEquip && matchesSearch && matchesBlocked && matchesStarred;
  });
  const blockedCount = exercises.filter((e) => blockedIds.has(e.id)).length;
  const starredCount = exercises.filter((e) => starredIds.has(e.id)).length;
  // Locked seasonal exercises show greyed under the Special filter only.
  const lockedShown = cat === 'special' && !showBlocked && !showStarred && equipFilter === 'all'
    ? lockedSpecial.filter((e) => e.name.toLowerCase().includes(search.toLowerCase()))
    : [];

  return (
    <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
      <header className="px-5 pt-6 pb-3">
        <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Exercise Library</p>
        <h1 className="text-2xl font-bold" style={SG}>{exercises.length} Movements</h1>
        <div className="mt-2 flex items-center gap-4">
          {(['kettlebell', 'dumbbell', 'bodyweight'] as Equipment[]).map((eq) => (
            <button key={eq} onClick={() => setEquipFilter(equipFilter === eq ? 'all' : eq)}
              className="flex items-center gap-1.5 text-xs font-medium"
              style={{ color: equipFilter === eq ? EQUIPMENT_COLORS[eq] : C.muted }}>
              <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: EQUIPMENT_COLORS[eq], boxShadow: equipFilter === eq ? `0 0 6px ${EQUIPMENT_COLORS[eq]}` : 'none' }} />
              {EQUIPMENT_LABELS[eq]}
            </button>
          ))}
        </div>
      </header>

      <div className="px-5">
        <div className="flex items-center gap-2 rounded-xl border px-3 py-2.5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <Search size={16} style={{ color: C.muted }} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search exercises"
            className="w-full bg-transparent text-sm outline-none" style={{ color: C.text }} />
        </div>
      </div>
      {(blockedCount > 0 || showBlocked || starredCount > 0 || showStarred) && (
        <div className="mt-3 flex items-center gap-2 px-5">
          {(starredCount > 0 || showStarred) && (
            <button onClick={() => setShowStarred((v) => !v)} className="flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold"
              style={{ borderColor: showStarred ? C.xp : C.border, backgroundColor: showStarred ? `${C.xp}1A` : 'transparent', color: showStarred ? C.xp : C.muted, ...SG }}>
              <Star size={13} /> Starred ({starredCount})
            </button>
          )}
          {(blockedCount > 0 || showBlocked) && (
            <button onClick={() => setShowBlocked((v) => !v)} className="flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold"
              style={{ borderColor: showBlocked ? C.xp : C.border, backgroundColor: showBlocked ? `${C.xp}1A` : 'transparent', color: showBlocked ? C.xp : C.muted, ...SG }}>
              <Ban size={13} /> Blocked ({blockedCount})
            </button>
          )}
        </div>
      )}
      <div className="mt-3 flex gap-2 overflow-x-auto px-5 pb-1" style={{ scrollbarWidth: 'none' }}>
        {cats.map((c) => (
          <button key={c} onClick={() => setCat(c)} className="shrink-0 rounded-full border px-4 py-2 text-xs font-semibold capitalize"
            style={{ borderColor: cat === c ? C.xp : C.border, backgroundColor: cat === c ? `${C.xp}1A` : 'transparent', color: cat === c ? C.xp : C.muted, ...SG }}>
            {c === 'all' ? 'All' : CATEGORY_LABELS[c as ExerciseCategory]}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-2 px-5">
        {lockedShown.map((ex) => (
          <div key={ex.id} className="flex items-center gap-3 rounded-2xl border p-3" style={{ borderColor: C.border, backgroundColor: C.surface, opacity: 0.55 }}>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 font-bold" style={{ color: C.text, ...SG }}><Lock size={13} className="shrink-0" style={{ color: C.muted }} /><span className="truncate">{ex.name}</span></p>
              <p className="mt-1 text-[11px] font-medium" style={{ color: C.muted }}>{SPECIAL_UNLOCKS[ex.unlock_key ?? '']?.lockedText ?? 'Special: unlock by finishing a workout'}</p>
              <div className="mt-1.5 flex items-center gap-1.5">
                {ex.equipment.map((eq) => (
                  <span key={eq} className="flex items-center gap-1 text-[11px] font-medium capitalize" style={{ color: EQUIPMENT_COLORS[eq as Equipment] }}>
                    <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: EQUIPMENT_COLORS[eq as Equipment] }} />{eq}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
        {filtered.length === 0 && lockedShown.length === 0 ? (
          <p className="py-8 text-center text-sm" style={{ color: C.muted }}>{showBlocked ? 'No blocked exercises.' : showStarred ? 'No starred exercises.' : 'No exercises found.'}</p>
        ) : (
          filtered.map((ex) => {
            return (
              <button key={ex.id} onClick={() => setSelected(ex)}
                className="flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors active:bg-white/5"
                style={{ borderColor: C.border, backgroundColor: C.surface, opacity: blockedIds.has(ex.id) ? 0.55 : 1 }}>
                <div className="flex-1 min-w-0">
                  <p className="flex items-center gap-1.5 font-bold" style={{ color: C.text, ...SG }}>
                    <span className="truncate">{ex.name}</span>
                    {blockedIds.has(ex.id) && <Ban size={13} style={{ color: C.muted }} className="shrink-0" />}
                    {starredIds.has(ex.id) && <Star size={13} fill={C.xp} style={{ color: C.xp }} className="shrink-0" />}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-[10px] font-medium uppercase tracking-wider rounded-full px-2 py-0.5" style={{ color: C.muted, border: `1px solid ${C.border}` }}>
                      {CATEGORY_LABELS[ex.category]}
                    </span>
                    <span className="text-[10px] font-medium uppercase tracking-wider capitalize" style={{ color: C.muted }}>{ex.difficulty}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    {ex.equipment.map((eq) => (
                      <span key={eq} className="flex items-center gap-1 text-[11px] font-medium capitalize" style={{ color: EQUIPMENT_COLORS[eq as Equipment] }}>
                        <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: EQUIPMENT_COLORS[eq as Equipment] }} />
                        {eq}
                      </span>
                    ))}
                  </div>
                </div>
                <span className="font-mono text-xs shrink-0" style={{ color: C.xp }}>+{ex.xp_value}</span>
              </button>
            );
          })
        )}
      </div>
      {selected && <ExerciseDetailModal exercise={selected} onClose={() => setSelected(null)} blocked={blockedIds.has(selected.id)} onToggleBlock={() => onToggleBlock(selected)}
        starred={starredIds.has(selected.id)} onToggleStar={() => onToggleStar(selected)} starLocked={starLocked} />}
    </div>
  );
}

/** Bars per exercise: best weight × reps (or best reps for bodyweight), recent trend, and a nudge to progress. */
function ExerciseProgress({ records, exercises, starredIds, premiumLocked, onLocked }: { records: Record<string, ExerciseRecord>; exercises: Exercise[]; starredIds: Set<string>; premiumLocked: boolean; onLocked: () => void }) {
  const [filter, setFilter] = useState<'all' | 'kettlebell' | 'dumbbell' | 'bodyweight'>('all');
  const [chart, setChart] = useState<{ ex: Exercise; rec: ExerciseRecord; color: string } | null>(null);
  const [showAll, setShowAll] = useState(false);

  const rows = exercises
    .filter((ex) => records[ex.id])
    .filter((ex) => filter === 'all' || pickPrimaryEquipment(ex.equipment) === filter)
    .map((ex) => ({ ex, rec: records[ex.id], eq: pickPrimaryEquipment(ex.equipment) }))
    // Starred exercises first, then the ones done most often.
    .sort((a, b) => Number(starredIds.has(b.ex.id)) - Number(starredIds.has(a.ex.id)) || b.rec.times - a.rec.times || a.ex.name.localeCompare(b.ex.name));
  const visible = showAll ? rows : rows.slice(0, 8);
  const maxWeight = Math.max(1, ...rows.map((r) => r.rec.maxWeight));
  const maxRepsBw = Math.max(1, ...rows.filter((r) => r.rec.maxWeight === 0).map((r) => r.rec.maxReps));

  const nudge = (ex: Exercise, rec: ExerciseRecord): string | null => {
    if (rec.recent.length < 2) return null;
    const [a, b] = rec.recent.slice(-2);
    if (rec.maxWeight > 0) {
      if (a.weight === rec.maxWeight && b.weight === rec.maxWeight && a.reps >= ex.default_reps && b.reps >= ex.default_reps) return '💪 Try heavier';
    } else if (a.reps === rec.maxReps && b.reps === rec.maxReps) return '💪 Push more reps';
    const last = rec.recent[rec.recent.length - 1], prev = rec.recent[rec.recent.length - 2];
    const lastIsBest = rec.maxWeight > 0 ? last.weight === rec.maxWeight && last.weight > prev.weight : last.reps === rec.maxReps && last.reps > prev.reps;
    return lastIsBest ? '▲ New best' : null;
  };

  return (
    <div className="mt-5 px-5">
      <h2 className="mb-1 text-sm font-bold uppercase tracking-wide" style={SG}>Exercise Progress</h2>
      <p className="mb-3 text-xs" style={{ color: C.muted }}>Best weight × reps per exercise, and your last sessions.</p>
      <div className="mb-3 flex gap-2">
        {(['all', 'kettlebell', 'dumbbell', 'bodyweight'] as const).map((f) => (
          <button key={f} onClick={() => { setFilter(f); setShowAll(false); }} className="flex-1 rounded-xl border py-2 text-[11px] font-semibold capitalize"
            style={{ borderColor: filter === f ? C.xp : C.border, backgroundColor: filter === f ? `${C.xp}1A` : C.surface, color: filter === f ? C.xp : C.text, ...SG }}>
            {f === 'all' ? 'All' : f === 'bodyweight' ? 'Body' : f === 'kettlebell' ? 'KB' : 'DB'}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <div className="rounded-2xl border p-4 text-center text-sm" style={{ borderColor: C.border, backgroundColor: C.surface, color: C.muted }}>
          Finish a workout and your exercises show up here.
        </div>
      ) : (
        <div className="flex flex-col rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          {visible.map(({ ex, rec, eq }, idx) => {
            const color = EQUIPMENT_COLORS[eq];
            const weighted = rec.maxWeight > 0;
            const pct = Math.max(4, Math.round((weighted ? rec.maxWeight / maxWeight : rec.maxReps / maxRepsBw) * 100));
            const tag = nudge(ex, rec);
            const trend = rec.recent.slice(-6).map((r) => (weighted ? r.weight : r.reps));
            const trendMax = Math.max(1, ...trend);
            return (
              <button key={ex.id} onClick={() => (premiumLocked ? onLocked() : setChart({ ex, rec, color }))}
                aria-label={`Show progress chart for ${ex.name}`}
                className="block w-full text-left active:opacity-70"
                style={idx > 0 ? { marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` } : undefined}>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-sm font-bold" style={{ color: C.text, ...SG }}>
                    {starredIds.has(ex.id) && <Star size={13} fill={C.xp} style={{ color: C.xp }} className="shrink-0" />}
                    <span className="truncate">{ex.name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {tag && <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: `${C.xp}22`, color: C.xp, ...MO }}>{tag}</span>}
                    <ChevronRight size={16} style={{ color: C.muted }} />
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-3">
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: C.raised }}>
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color, boxShadow: `0 0 8px ${color}88` }} />
                  </div>
                  <span className="w-20 shrink-0 text-right text-xs font-bold" style={{ color, ...MO }}>{recordBestLabel(rec)}</span>
                </div>
                <div className="mt-1.5 flex items-end justify-between">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px]" style={{ color: C.muted, ...MO }}>Done {rec.times}× · last {new Date(rec.lastDate).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                    {weighted && eq !== 'bodyweight' && rec.totalVolume > 0 && (
                      <span className="text-[10px] font-bold" style={{ color, ...MO }}>Tot {Math.round(rec.totalVolume).toLocaleString()} kg</span>
                    )}
                  </div>
                  <div className="flex h-5 items-end gap-0.5" title={weighted ? 'Weight, last sessions' : 'Reps, last sessions'}>
                    {trend.map((v, i) => (
                      <div key={i} className="w-1.5 rounded-sm" style={{ height: `${Math.max(15, Math.round((v / trendMax) * 100))}%`, backgroundColor: color, opacity: 0.35 + 0.65 * ((i + 1) / trend.length) }} />
                    ))}
                  </div>
                </div>
              </button>
            );
          })}
          {rows.length > 8 && (
            <button onClick={() => setShowAll((v) => !v)} className="mt-3 rounded-xl border py-2 text-xs font-semibold" style={{ borderColor: C.border, color: C.muted, ...SG }}>
              {showAll ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
          )}
        </div>
      )}
      {chart && <ExerciseChartModal exercise={chart.ex} rec={chart.rec} color={chart.color} onClose={() => setChart(null)} />}
    </div>
  );
}

/** Pop-up with a line chart of weight and reps over time for one exercise (Premium). */
function ExerciseChartModal({ exercise, rec, color, onClose }: { exercise: Exercise; rec: ExerciseRecord; color: string; onClose: () => void }) {
  const weighted = rec.maxWeight > 0;
  const [metric, setMetric] = useState<'weight' | 'reps' | 'volume'>(weighted ? 'weight' : 'reps');
  const [period, setPeriod] = useState<'1M' | '3M' | 'all'>('all');
  const now = Date.now();
  const since = period === '1M' ? now - 30 * 86400000 : period === '3M' ? now - 91 * 86400000 : 0;
  const pts = rec.recent
    .map((r) => ({ t: new Date(r.date).getTime(), v: metric === 'weight' ? r.weight : metric === 'volume' ? r.weight * r.reps * r.sets : r.reps }))
    .filter((p) => Number.isFinite(p.t) && p.t >= since);
  const unit = metric === 'reps' ? 'reps' : 'kg';
  const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  const W = 300, H = 170, L = 34, R = 10, T = 12, B = 22;
  const vals = pts.map((p) => p.v);
  const vMax = vals.length ? Math.max(...vals) : 0;
  const vMin = vals.length ? Math.min(...vals) : 0;
  const pad = vMax === vMin ? Math.max(1, vMax * 0.1) : (vMax - vMin) * 0.15;
  const yLo = Math.max(0, vMin - pad), yHi = vMax + pad;
  const tMin = pts.length ? pts[0].t : 0, tMax = pts.length ? pts[pts.length - 1].t : 1;
  const x = (t: number) => (tMax === tMin ? (L + W - R) / 2 : L + ((t - tMin) / (tMax - tMin)) * (W - L - R));
  const y = (v: number) => T + (1 - (v - yLo) / (yHi - yLo || 1)) * (H - T - B);
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const bestIdx = pts.length ? pts.reduce((bi, p, i) => (p.v >= pts[bi].v ? i : bi), 0) : -1;
  const first = pts[0], last = pts[pts.length - 1];
  const delta = first && last ? last.v - first.v : 0;
  const fmtV = (v: number) => `${Math.round(v * 10) / 10}`;

  const Chip = ({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) => (
    <button onClick={onClick} className="rounded-full border px-3.5 py-1.5 text-xs font-semibold"
      style={{ borderColor: active ? color : C.border, backgroundColor: active ? `${color}1A` : 'transparent', color: active ? color : C.muted, ...SG }}>{label}</button>
  );

  return (
    <SafeModalShell onBackdropClick={onClose}>
      <div className="w-full max-w-sm rounded-3xl border p-5" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Progress</p>
            <h2 className="text-lg font-bold leading-tight" style={SG}>{exercise.name}</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border" style={{ borderColor: C.border }}>
            <X size={15} style={{ color: C.muted }} />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            {weighted && <Chip label="Weight" active={metric === 'weight'} onClick={() => setMetric('weight')} />}
            <Chip label="Reps" active={metric === 'reps'} onClick={() => setMetric('reps')} />
            {weighted && <Chip label="Volume" active={metric === 'volume'} onClick={() => setMetric('volume')} />}
          </div>
          <div className="flex gap-1.5">
            {(['1M', '3M', 'all'] as const).map((p) => <Chip key={p} label={p === 'all' ? 'All' : p} active={period === p} onClick={() => setPeriod(p)} />)}
          </div>
        </div>
        {pts.length === 0 ? (
          <p className="py-10 text-center text-sm" style={{ color: C.muted }}>No sessions in this period.</p>
        ) : (
          <>
            <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label={`${exercise.name} ${unit} over time`}>
              {[0, 0.5, 1].map((f) => {
                const gy = T + f * (H - T - B);
                return <line key={f} x1={L} x2={W - R} y1={gy} y2={gy} stroke={C.border} strokeWidth={0.5} strokeDasharray="2 3" />;
              })}
              <text x={L - 5} y={y(vMax) + 3} textAnchor="end" fontSize={9} fill={C.muted}>{fmtV(vMax)}</text>
              {vMin !== vMax && <text x={L - 5} y={y(vMin) + 3} textAnchor="end" fontSize={9} fill={C.muted}>{fmtV(vMin)}</text>}
              <text x={L} y={H - 6} textAnchor="start" fontSize={9} fill={C.muted}>{fmtDate(first.t)}</text>
              {pts.length > 1 && <text x={W - R} y={H - 6} textAnchor="end" fontSize={9} fill={C.muted}>{fmtDate(last.t)}</text>}
              {pts.length > 1 && <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
              {pts.map((p, i) => <circle key={i} cx={x(p.t)} cy={y(p.v)} r={i === bestIdx ? 4.5 : 2.5} fill={i === bestIdx ? color : C.surface} stroke={color} strokeWidth={1.5} />)}
            </svg>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border p-2" style={{ borderColor: C.border }}>
                <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Change</p>
                <p className="mt-0.5 text-sm font-bold" style={{ color: delta > 0 ? C.xp : C.text, ...MO }}>{pts.length > 1 ? `${delta > 0 ? '+' : ''}${fmtV(delta)} ${unit}` : '–'}</p>
              </div>
              <div className="rounded-xl border p-2" style={{ borderColor: C.border }}>
                <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Best</p>
                <p className="mt-0.5 text-sm font-bold" style={{ color, ...MO }}>{fmtV(vMax)} {unit}</p>
              </div>
              <div className="rounded-xl border p-2" style={{ borderColor: C.border }}>
                <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Sessions</p>
                <p className="mt-0.5 text-sm font-bold" style={{ color: C.text, ...MO }}>{pts.length}</p>
              </div>
            </div>
            {pts.length === 1 && <p className="mt-3 text-center text-[11px]" style={{ color: C.muted }}>Do this exercise again and your line appears here.</p>}
          </>
        )}
      </div>
    </SafeModalShell>
  );
}

function StatsScreen({ stats, records, exercises, starredIds, premiumLocked, onLocked }: { stats: UserStats; records: Record<string, ExerciseRecord>; exercises: Exercise[]; starredIds: Set<string>; premiumLocked: boolean; onLocked: () => void }) {
  return (
    <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
      <header className="px-5 pt-6 pb-4">
        <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Your Progress</p>
        <h1 className="text-2xl font-bold" style={SG}>Stats</h1>
      </header>
      <div className="grid grid-cols-3 gap-2 px-5">
        {[
          { label: 'Total XP', value: stats.xp_total.toLocaleString(), color: C.xp },
          { label: 'Streak', value: `${stats.current_streak}d`, color: '#FF9D4D' },
          { label: 'Best Streak', value: `${stats.longest_streak}d`, color: C.text },
        ].map(({ label, value, color }) => (
          <div key={label} className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <p className="text-[11px] uppercase tracking-wider" style={{ color: C.muted }}>{label}</p>
            <p className="mt-1 text-2xl font-bold" style={{ color, ...MO }}>{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-5 px-5">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide" style={SG}>Attributes</h2>
        <div className="flex flex-col gap-4 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          {[
            { label: 'Strength', level: stats.level_strength, xp: stats.xp_strength, color: C.strength },
            { label: 'Mobility', level: stats.level_mobility, xp: stats.xp_mobility, color: C.mobility },
            { label: 'Conditioning', level: stats.level_conditioning, xp: stats.xp_conditioning, color: C.conditioning },
          ].map(({ label, level, xp, color }) => {
            const { progress, xpLeft } = progressToNext(xp, level);
            return (
              <div key={label}>
                <div className="flex justify-between mb-1.5">
                  <span className="text-sm font-bold" style={{ ...SG, color: C.text }}>{label}</span>
                  <span className="text-xs" style={{ color, ...MO }}>Lv {level} · {xpLeft.toLocaleString()} XP to next</span>
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: C.raised }}>
                  <div className="h-full rounded-full" style={{ width: `${progress * 100}%`, backgroundColor: color, transition: 'width 0.5s ease', boxShadow: `0 0 8px ${color}` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <ExerciseProgress records={records} exercises={exercises} starredIds={starredIds} premiumLocked={premiumLocked} onLocked={onLocked} />
    </div>
  );
}

/** Formats total seconds trained as "Xh Ym" for the all-time stats card. */
function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}

function AllTimeStatsCard({ stats }: { stats: AllTimeStats }) {
  return (
    <div>
      <h2 className="mb-3 text-sm font-bold uppercase tracking-wide" style={SG}>All-Time Stats</h2>
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border p-3 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="text-lg font-bold" style={{ color: C.xp, ...MO }}>{formatDuration(stats.totalSeconds)}</p>
          <p className="mt-1 text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Time Trained</p>
        </div>
        <div className="rounded-2xl border p-3 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <NumberRoll value={stats.totalWorkouts} className="text-lg font-bold" style={{ color: C.xp, ...MO }} />
          <p className="mt-1 text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Workouts</p>
        </div>
        <div className="rounded-2xl border p-3 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <NumberRoll value={Math.round(stats.totalKg)} className="text-lg font-bold" style={{ color: C.xp, ...MO }} />
          <p className="mt-1 text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>kg Lifted</p>
        </div>
      </div>
    </div>
  );
}

/** BMI categories per WHO standard. */
function bmiCategory(bmi: number): { label: string; color: string } {
  if (bmi < 18.5) return { label: 'Underweight', color: C.mobility };
  if (bmi < 25) return { label: 'Normal range', color: C.xp };
  if (bmi < 30) return { label: 'Overweight', color: C.conditioning };
  return { label: 'Obese', color: C.boss };
}

/**
 * Average BMI by age group and gender, from CDC/NHANES 2015-2016
 * (National Health Statistics Reports No. 122, Table 7 — public domain).
 * Used only as a population reference point, never as an individual
 * target or diagnostic claim.
 */
const AVERAGE_BMI_BY_AGE_GENDER: Record<'male' | 'female', Record<'20-39' | '40-59' | '60+', number>> = {
  male: { '20-39': 28.7, '40-59': 29.4, '60+': 29.2 },
  female: { '20-39': 28.7, '40-59': 30.4, '60+': 29.8 },
};

function ageToBracket(age: number): '20-39' | '40-59' | '60+' {
  if (age < 40) return '20-39';
  if (age < 60) return '40-59';
  return '60+';
}

/** Looks up the reference average BMI for a given age + gender.
 *  For "other", averages the male and female figures for that bracket. */
function getAverageBmi(age: number, gender: 'male' | 'female' | 'other'): number {
  const bracket = ageToBracket(age);
  if (gender === 'other') {
    return (AVERAGE_BMI_BY_AGE_GENDER.male[bracket] + AVERAGE_BMI_BY_AGE_GENDER.female[bracket]) / 2;
  }
  return AVERAGE_BMI_BY_AGE_GENDER[gender][bracket];
}

/**
 * BMI calculator — entirely client-side. Age, gender, height and weight are
 * kept only in local component state and are NEVER sent to Supabase or any
 * server, per GDPR: nothing here is persisted or logged anywhere.
 */
function BMICalculator({ userId }: { userId: string }) {
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'female' | 'male' | 'other'>('female');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');

  // Remembered on this device only (localStorage, keyed per user) — never sent
  // to Supabase, so body measurements stay out of the database (GDPR Art. 9).
  const storageKey = `wodxp_bmi_${userId}`;
  const [loaded, setLoaded] = useState(false);
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const v = JSON.parse(raw);
        if (typeof v.age === 'string') setAge(v.age);
        if (v.gender === 'female' || v.gender === 'male' || v.gender === 'other') setGender(v.gender);
        if (typeof v.heightCm === 'string') setHeightCm(v.heightCm);
        if (typeof v.weightKg === 'string') setWeightKg(v.weightKg);
      }
    } catch { /* storage unavailable — calculator still works, just isn't remembered */ }
    setLoaded(true);
  }, [storageKey]);
  React.useEffect(() => {
    if (!loaded) return;
    try { window.localStorage.setItem(storageKey, JSON.stringify({ age, gender, heightCm, weightKg })); } catch { /* ignore */ }
  }, [loaded, storageKey, age, gender, heightCm, weightKg]);
  const clearSaved = () => {
    setAge(''); setGender('female'); setHeightCm(''); setWeightKg('');
    try { window.localStorage.removeItem(storageKey); } catch { /* ignore */ }
  };

  const h = parseFloat(heightCm);
  const w = parseFloat(weightKg);
  const a = parseFloat(age);
  const bmi = h > 0 && w > 0 ? w / ((h / 100) * (h / 100)) : null;
  const category = bmi ? bmiCategory(bmi) : null;
  const averageBmi = a > 0 ? getAverageBmi(a, gender) : null;

  return (
    <div>
      <h2 className="mb-1 text-sm font-bold uppercase tracking-wide" style={SG}>BMI Calculator</h2>
      <p className="mb-3 text-xs" style={{ color: C.muted }}>
        Remembered on this device only — never sent to our servers.{' '}
        {(age || heightCm || weightKg) && (
          <button onClick={clearSaved} className="underline" style={{ color: C.muted }}>Clear saved</button>
        )}
      </p>
      <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Age</label>
            <input type="number" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)}
              placeholder="30" className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ borderColor: C.border, backgroundColor: C.raised, color: C.text }} />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Gender</label>
            <select value={gender} onChange={(e) => setGender(e.target.value as any)}
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ borderColor: C.border, backgroundColor: C.raised, color: C.text }}>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Height (cm)</label>
            <input type="number" inputMode="numeric" value={heightCm} onChange={(e) => setHeightCm(e.target.value)}
              placeholder="175" className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ borderColor: C.border, backgroundColor: C.raised, color: C.text }} />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Weight (kg)</label>
            <input type="number" inputMode="numeric" value={weightKg} onChange={(e) => setWeightKg(e.target.value)}
              placeholder="75" className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ borderColor: C.border, backgroundColor: C.raised, color: C.text }} />
          </div>
        </div>

        {bmi !== null && category && (
          <div className="mt-4 rounded-xl border px-4 py-3 text-center" style={{ borderColor: category.color, backgroundColor: `${category.color}15` }}>
            <p className="text-2xl font-bold" style={{ color: category.color, ...MO }}>{bmi.toFixed(1)}</p>
            <p className="text-xs font-medium uppercase tracking-wider" style={{ color: category.color }}>{category.label}</p>
            <p className="mt-1 text-[11px]" style={{ color: C.muted }}>WHO healthy range is 18.5–24.9</p>
          </div>
        )}

        {bmi !== null && averageBmi !== null && (
          <div className="mt-3 flex items-center justify-between rounded-xl border px-4 py-3" style={{ borderColor: C.border, backgroundColor: C.raised }}>
            <div>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>
                Avg. for {gender === 'other' ? 'adults' : gender === 'male' ? 'men' : 'women'} {ageToBracket(a)}
              </p>
              <p className="text-lg font-bold" style={{ color: C.text, ...MO }}>{averageBmi.toFixed(1)}</p>
            </div>
            <p className="max-w-[45%] text-right text-[11px]" style={{ color: C.muted }}>
              {bmi < averageBmi ? 'Below' : bmi > averageBmi ? 'Above' : 'Right at'} this population average
            </p>
          </div>
        )}

        <p className="mt-3 text-[11px] leading-relaxed" style={{ color: C.muted }}>
          BMI is a rough screening tool and doesn&apos;t account for muscle mass — strength athletes
          often score &quot;overweight&quot; despite being lean and fit. Use it as a general reference, not a verdict.
          Age/gender averages sourced from CDC/NHANES 2015–2016 population data.
        </p>
      </div>
    </div>
  );
}

// ─── Add to Home Screen (install guide) ───────────────────────────────────────
/** Chrome/Edge fire this once the app is installable; iOS Safari never does. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches
    || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}
function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

const INSTALL_STEPS: Record<'ios' | 'android', { title: string; image: string; steps: string[] }> = {
  ios: {
    title: 'iPhone / iPad (Safari)',
    image: '/install-guide/ios.jpg',
    steps: ['Open wodxp.com in Safari', 'Tap the Share button', 'Choose "Add to Home Screen"', 'Tap Add — done!'],
  },
  android: {
    title: 'Android (Chrome)',
    image: '/install-guide/android.jpg',
    steps: ['Open wodxp.com in Chrome', 'Tap the ⋮ menu', 'Choose "Install app" or "Add to Home screen"', 'Confirm — done!'],
  },
};

function InstallGuideModal({ installEvent, onClose, onInstalled }: {
  installEvent: InstallPromptEvent | null; onClose: () => void; onInstalled: () => void;
}) {
  const [platform, setPlatform] = useState<'ios' | 'android'>(() => (isIosDevice() ? 'ios' : 'android'));
  const guide = INSTALL_STEPS[platform];
  const accent = platform === 'ios' ? EQUIPMENT_COLORS.bodyweight : EQUIPMENT_COLORS.kettlebell;

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === 'accepted') onInstalled();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" style={{ backgroundColor: 'rgba(0,0,0,0.85)' }} onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl border p-5 sm:rounded-3xl" style={{ borderColor: `${accent}66`, backgroundColor: C.bg }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold" style={{ color: C.text, ...SG }}>Add WODXP to your Home Screen</h2>
            <p className="mt-0.5 text-xs" style={{ color: C.muted }}>Open it like any app — full screen, one tap.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="shrink-0 px-1 text-2xl leading-none" style={{ color: C.muted }}>×</button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          {(['ios', 'android'] as const).map((p) => (
            <button key={p} onClick={() => setPlatform(p)} className="rounded-xl border py-2 text-xs font-bold"
              style={{
                borderColor: platform === p ? (p === 'ios' ? EQUIPMENT_COLORS.bodyweight : EQUIPMENT_COLORS.kettlebell) : C.border,
                color: platform === p ? C.text : C.muted,
                backgroundColor: platform === p ? C.surface : 'transparent', ...SG,
              }}>
              {p === 'ios' ? 'iPhone' : 'Android'}
            </button>
          ))}
        </div>

        <img src={guide.image} alt={`How to add WODXP to the Home Screen on ${guide.title}`} className="mt-4 w-full rounded-2xl" />

        <ol className="mt-4 flex flex-col gap-2">
          {guide.steps.map((st, i) => (
            <li key={i} className="flex items-center gap-3 text-sm" style={{ color: C.text }}>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold" style={{ backgroundColor: `${accent}22`, color: accent, ...MO }}>{i + 1}</span>
              {st}
            </li>
          ))}
        </ol>

        {installEvent && platform === 'android' && (
          <button onClick={install} className="mt-5 w-full rounded-2xl py-3.5 text-sm font-bold" style={{ backgroundColor: EQUIPMENT_COLORS.kettlebell, color: '#0D0D0D', ...SG }}>
            Install now
          </button>
        )}
      </div>
    </div>
  );
}

// Permanently deletes the signed-in user's account and all history via the
// delete_my_account() RPC (db/delete_account.sql). Two safeguards: a clear
// warning and a typed confirmation word, so it cannot be tapped by accident.
const DELETE_CONFIRM_WORD = 'DELETE';

function DeleteAccountModal({ onCancel, onDeleted }: { onCancel: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canDelete = typed.trim().toUpperCase() === DELETE_CONFIRM_WORD && !busy;

  const handleDelete = async () => {
    if (!canDelete) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc('delete_my_account');
    if (rpcError) {
      setError('Could not delete your account. Please try again, or email pontus.melin@gmail.com.');
      setBusy(false);
      return;
    }
    onDeleted();
  };

  return (
    <SafeModalShell onBackdropClick={busy ? undefined : onCancel}>
      <div className="rounded-3xl border p-6" style={{ backgroundColor: C.surface, borderColor: C.boss }}>
        <h2 className="text-xl font-bold" style={{ color: C.boss, ...SG }}>Delete account?</h2>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: C.text }}>
          Are you sure? This permanently deletes your account and <strong>all your history</strong>: workouts,
          personal bests, XP and levels, Boss and WOD results, fitness tests, and your friend connections and challenges.
        </p>
        <p className="mt-2 text-sm font-semibold" style={{ color: C.text }}>This cannot be undone.</p>
        <label className="mt-4 block text-xs uppercase tracking-wider" style={{ color: C.muted }}>
          Type {DELETE_CONFIRM_WORD} to confirm
        </label>
        <input
          type="text"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          disabled={busy}
          className="mt-1.5 w-full rounded-xl border px-4 py-3 text-sm outline-none"
          style={{ borderColor: C.border, backgroundColor: C.bg, color: C.text }}
          placeholder={DELETE_CONFIRM_WORD}
        />
        {error && <p className="mt-3 text-sm" style={{ color: C.boss }}>{error}</p>}
        <div className="mt-5 flex gap-3">
          <button
            onClick={onCancel}
            disabled={busy}
            className="flex-1 rounded-2xl border py-3 text-sm font-bold disabled:opacity-50"
            style={{ borderColor: C.border, color: C.text, ...SG }}
          >
            Keep my account
          </button>
          <button
            onClick={handleDelete}
            disabled={!canDelete}
            className="flex-1 rounded-2xl py-3 text-sm font-bold disabled:opacity-40"
            style={{ backgroundColor: C.boss, color: '#0D0D0D', ...SG }}
          >
            {busy ? 'Deleting…' : 'Delete forever'}
          </button>
        </div>
      </div>
    </SafeModalShell>
  );
}

const FEEDBACK_MAX = 1000;

function FeedbackModal({ level, onClose }: { level: number; onClose: () => void }) {
  const [text, setText] = useState('');
  const [rating, setRating] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // null = still checking. true = feedback already sent for this level (one per level).
  const [alreadySent, setAlreadySent] = useState<boolean | null>(null);
  const canSend = (text.trim().length > 0 || rating > 0) && text.length <= FEEDBACK_MAX && !busy;

  React.useEffect(() => {
    let cancelled = false;
    createClient().rpc('has_feedback_for_level', { p_level: level }).then(({ data, error: rpcError }) => {
      if (!cancelled) setAlreadySent(rpcError ? false : data === true);
    });
    return () => { cancelled = true; };
  }, [level]);

  const handleSend = async () => {
    if (!canSend) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc('submit_feedback', { p_text: text.trim(), p_level: level, p_source: 'profile', p_rating: rating > 0 ? rating : null });
    setBusy(false);
    if (rpcError) {
      if (rpcError.message?.includes('already_sent_for_level')) { setAlreadySent(true); return; }
      setError('Could not send your feedback. Please try again, or email pontus.melin@gmail.com.');
      return;
    }
    setSent(true);
    setAlreadySent(true);
    setText('');
    setRating(0);
  };

  return (
    <SafeModalShell onBackdropClick={busy ? undefined : onClose}>
      <div className="max-h-[85vh] overflow-y-auto rounded-3xl border p-6" style={{ backgroundColor: C.surface, borderColor: C.border }}>
        <h2 className="text-xl font-bold" style={{ color: C.xp, ...SG }}>Help us improve WODXP!</h2>
        {sent ? (
          <p className="mt-4 text-sm leading-relaxed" style={{ color: C.text }}>
            Thank you! Your feedback has been sent. You can send new feedback when you reach the next level.
          </p>
        ) : alreadySent === null ? (
          <p className="mt-4 text-sm" style={{ color: C.muted }}>Loading…</p>
        ) : alreadySent ? (
          <p className="mt-4 text-sm leading-relaxed" style={{ color: C.text }}>
            You have already sent feedback at level {level}. Thank you! You can send new feedback when you reach the next level.
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-relaxed" style={{ color: C.text }}>
              How do you like WODXP so far?
            </p>
            <div className="mt-2 flex items-center gap-1" role="radiogroup" aria-label="Rating from 1 to 5 stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`}
                  onClick={() => setRating(rating === n ? 0 : n)} disabled={busy} className="p-1">
                  <Star size={30} strokeWidth={2} fill={n <= rating ? C.xp : 'none'} style={{ color: n <= rating ? C.xp : C.muted }} />
                </button>
              ))}
            </div>
            <p className="mt-3 text-sm leading-relaxed" style={{ color: C.text }}>
              What do you like, and what is missing or could be better? (optional)
            </p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, FEEDBACK_MAX))}
              rows={6}
              maxLength={FEEDBACK_MAX}
              disabled={busy}
              className="mt-3 w-full resize-none rounded-xl border px-4 py-3 text-sm outline-none"
              style={{ borderColor: C.border, backgroundColor: C.bg, color: C.text }}
              placeholder="Write your thoughts here…"
            />
            <p className="mt-1 text-right text-[11px]" style={{ color: C.muted }}>{text.length} / {FEEDBACK_MAX}</p>
            {error && <p className="mt-2 text-sm" style={{ color: C.boss }}>{error}</p>}
            <p className="mt-2 text-[11px] leading-relaxed" style={{ color: C.muted }}>
              You can send one feedback per level. It is used to improve WODXP and can only be read by the app owner.
              Please don&apos;t write sensitive personal information. To have your feedback deleted, email
              pontus.melin@gmail.com. See our{' '}
              <a href="/privacy" className="underline" style={{ color: C.xp }}>Privacy Policy</a>.
            </p>
          </>
        )}
        <div className="mt-5 flex gap-3">
          <button onClick={onClose} disabled={busy} className="flex-1 rounded-2xl border py-3 text-sm font-bold disabled:opacity-50" style={{ borderColor: C.border, color: C.text, ...SG }}>
            {sent || alreadySent ? 'Close' : 'Cancel'}
          </button>
          {!sent && alreadySent === false && (
            <button onClick={handleSend} disabled={!canSend} className="flex-1 rounded-2xl py-3 text-sm font-bold disabled:opacity-40" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
              {busy ? 'Sending…' : 'Send feedback'}
            </button>
          )}
        </div>
      </div>
    </SafeModalShell>
  );
}

interface PremiumStatus { active: boolean; lifetime: boolean; premium_until: string | null }

function premiumLabel(p: PremiumStatus | null): string {
  if (!p || !p.active) return '';
  if (p.lifetime) return 'Premium for as long as WODXP runs';
  return p.premium_until ? `Premium until ${new Date(p.premium_until).toLocaleDateString()}` : 'Premium';
}

// Payment link from Stripe (set NEXT_PUBLIC_STRIPE_PAYMENT_LINK in Vercel). Without it the buy
// button is hidden, so nothing half-working is shown. The buyer's user id travels with the link
// (client_reference_id) and the Stripe webhook uses it to give Premium to the right account.
const PREMIUM_PAYMENT_LINK = process.env.NEXT_PUBLIC_STRIPE_PAYMENT_LINK ?? '';
const PREMIUM_BEFORE_KEY = 'wodxp_premium_before_checkout';

async function openPremiumCheckout(): Promise<boolean> {
  if (!PREMIUM_PAYMENT_LINK) return false;
  const { data } = await createClient().auth.getUser();
  const user = data?.user;
  if (!user) return false;
  // Remember the Premium end date from before the purchase. The Stripe webhook can finish before
  // the user is sent back to the app, so the thanks box compares against this saved value.
  try {
    const { data: before } = await createClient().rpc('get_my_premium');
    const ms = before?.active ? (before.lifetime ? Infinity : before.premium_until ? new Date(before.premium_until).getTime() : 0) : 0;
    window.localStorage.setItem(PREMIUM_BEFORE_KEY, JSON.stringify({ ms: ms === Infinity ? 'inf' : ms, at: Date.now() }));
  } catch { /* storage or network unavailable: the thanks box falls back to "active = done" */ }
  const url = new URL(PREMIUM_PAYMENT_LINK);
  url.searchParams.set('client_reference_id', user.id);
  if (user.email) url.searchParams.set('prefilled_email', user.email);
  window.location.href = url.toString();
  return true;
}

function BuyPremiumButton({ extend, primary }: { extend?: boolean; primary?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!PREMIUM_PAYMENT_LINK) return null;
  const go = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const ok = await openPremiumCheckout();
      if (!ok) { setFailed(true); setBusy(false); }
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-1">
      <button
        onClick={go}
        disabled={busy}
        className="rounded-2xl py-3.5 text-sm font-bold transition-transform active:scale-[0.96] disabled:opacity-50"
        style={primary
          ? { backgroundColor: C.xp, color: '#04140A', ...SG }
          : { border: `1px solid ${C.xp}`, color: C.xp, backgroundColor: 'transparent', ...SG }}
      >
        {busy ? 'Opening checkout…' : extend ? 'Add 12 months · 49 kr' : 'Get Premium · 12 months · 49 kr'}
      </button>
      <p className="text-[11px]" style={{ color: failed ? C.boss : C.muted }}>
        {failed ? 'Could not open the checkout. Please try again.' : 'One payment, no automatic renewal. VAT included.'}
      </p>
    </div>
  );
}

/** Shown when the user comes back from Stripe (?premium=thanks). Waits for the webhook to give Premium. */
function PremiumThanksModal({ onClose, onActive }: { onClose: () => void; onActive: (p: PremiumStatus) => void }) {
  const [state, setState] = useState<'waiting' | 'done' | 'late'>('waiting');
  const [status, setStatus] = useState<PremiumStatus | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    const untilMs = (p: PremiumStatus | null) => (p?.lifetime ? Infinity : p?.premium_until ? new Date(p.premium_until).getTime() : 0);
    (async () => {
      // Premium end date saved just before the checkout (see openPremiumCheckout). Reading it from the
      // database here would be too late: the webhook has usually already run. Without a saved value
      // (other device, cleared storage) any active Premium counts as done.
      let beforeMs = 0;
      try {
        const raw = window.localStorage.getItem(PREMIUM_BEFORE_KEY);
        window.localStorage.removeItem(PREMIUM_BEFORE_KEY);
        const saved = raw ? JSON.parse(raw) : null;
        if (saved && typeof saved.at === 'number' && Date.now() - saved.at < 6 * 3600 * 1000) {
          beforeMs = saved.ms === 'inf' ? Infinity : Number(saved.ms) || 0;
        }
      } catch { /* ignore */ }
      for (let i = 0; i < 15 && !cancelled; i++) {
        await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 2000));
        if (cancelled) return;
        const { data } = await supabase.rpc('get_my_premium');
        if (data?.active && untilMs(data as PremiumStatus) > beforeMs) {
          setStatus(data as PremiumStatus);
          setState('done');
          onActive(data as PremiumStatus);
          return;
        }
      }
      if (!cancelled) setState('late');
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <SafeModalShell onBackdropClick={state === 'waiting' ? undefined : onClose}>
      <div className="w-full max-w-sm rounded-3xl border p-6 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <h2 className="text-xl font-bold" style={{ color: C.xp, ...SG }}>
          {state === 'done' ? 'Premium is on!' : state === 'late' ? 'Thank you!' : 'Thank you!'}
        </h2>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: C.text }}>
          {state === 'waiting' && 'We are activating your Premium. This usually takes a few seconds.'}
          {state === 'done' && <><strong>{premiumLabel(status)}</strong>. Fitness Tests and the Classic Challenges are unlocked.</>}
          {state === 'late' && 'Your payment is being processed. Premium appears in your account shortly. If it is not there within a few minutes, email pontus.melin@gmail.com and we will fix it.'}
        </p>
        <button
          onClick={onClose}
          disabled={state === 'waiting'}
          className="mt-5 w-full rounded-2xl py-3 text-sm font-bold disabled:opacity-40"
          style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}
        >
          {state === 'waiting' ? 'Activating…' : 'Close'}
        </button>
      </div>
    </SafeModalShell>
  );
}

/** Banner shown at the top of Premium screens when the user doesn't have Premium. */
function PremiumLockBanner({ feature, onEnterCode }: { feature: string; onEnterCode: () => void }) {
  return (
    <div className="mx-5 mb-4 flex items-center gap-3 rounded-2xl border p-4" style={{ borderColor: `${C.boss}55`, backgroundColor: `${C.boss}0F` }}>
      <Lock size={20} style={{ color: C.boss }} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold" style={{ color: C.text, ...SG }}>{feature} is a Premium feature</p>
        <p className="text-[11px]" style={{ color: C.muted }}>Your results stay visible. Got an access code? Enter it to unlock.</p>
      </div>
      <button onClick={onEnterCode} className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold" style={{ backgroundColor: C.boss, color: '#0D0D0D', ...SG }}>Enter code</button>
    </div>
  );
}

/** Shown when a locked Premium card is tapped (or the server says Premium is required). */
function PremiumLockModal({ feature, onEnterCode, onClose }: { feature: string; onEnterCode: () => void; onClose: () => void }) {
  return (
    <SafeModalShell onBackdropClick={onClose}>
      <div className="w-full max-w-sm rounded-3xl border p-6 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <Lock size={28} style={{ color: C.boss }} className="mx-auto" />
        <h2 className="mt-3 text-lg font-bold" style={SG}>{feature} is Premium</h2>
        <p className="mt-1 text-sm" style={{ color: C.muted }}>
          Unlock it with Premium or an access code. Your XP, levels, bosses, Friends and normal workouts stay free, and results you already saved stay visible.
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <BuyPremiumButton primary />
          <button onClick={onEnterCode} className="rounded-2xl border py-3.5 text-sm font-bold transition-transform active:scale-[0.96]" style={PREMIUM_PAYMENT_LINK ? { borderColor: C.border, color: C.text, ...SG } : { backgroundColor: C.xp, borderColor: C.xp, color: '#04140A', ...SG }}>Enter access code</button>
          <button onClick={onClose} className="rounded-2xl border py-3.5 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Not now</button>
        </div>
      </div>
    </SafeModalShell>
  );
}

function AccessCodeModal({ status, onClose, onRedeemed }: { status: PremiumStatus | null; onClose: () => void; onRedeemed: (p: PremiumStatus) => void }) {
  // A code from a printed card (QR link) is remembered on the device and pre-filled here.
  const [code, setCode] = useState(() => readPendingCode() ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<PremiumStatus | null>(null);
  const canSend = code.replace(/[^A-Za-z0-9]/g, '').length >= 8 && !busy;

  const handleRedeem = async () => {
    if (!canSend) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data, error: rpcError } = await supabase.rpc('redeem_access_code', { p_code: code });
    if (rpcError || !data) {
      setError('Something went wrong. Please try again, or email pontus.melin@gmail.com.');
      setBusy(false);
      return;
    }
    if (data.ok !== true) {
      setError(
        data.error === 'too_many_attempts' ? 'Too many attempts. Please try again in 15 minutes.'
        : data.error === 'already_lifetime' ? 'You already have Premium for as long as WODXP runs. Your code has not been used.'
        : 'That code is not valid. Check it and try again.'
      );
      setBusy(false);
      return;
    }
    clearPendingCode();
    const { data: fresh } = await supabase.rpc('get_my_premium');
    const next: PremiumStatus = fresh ?? { active: true, lifetime: data.lifetime === true, premium_until: data.premium_until ?? null };
    setDone(next);
    onRedeemed(next);
    setBusy(false);
  };

  return (
    <SafeModalShell onBackdropClick={busy ? undefined : onClose}>
      <div className="rounded-3xl border p-6" style={{ backgroundColor: C.surface, borderColor: C.border }}>
        <h2 className="text-xl font-bold" style={{ color: C.xp, ...SG }}>Access code</h2>
        {done ? (
          <p className="mt-4 text-sm leading-relaxed" style={{ color: C.text }}>
            Code accepted. <strong>{premiumLabel(done)}</strong>.
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-relaxed" style={{ color: C.text }}>
              Got a code from us? Enter it to unlock Premium. Each code works once.
            </p>
            {status?.active && (
              <p className="mt-2 text-xs" style={{ color: C.muted }}>
                Now: {premiumLabel(status)}. A new code adds time after this.
              </p>
            )}
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              className="mt-4 w-full rounded-xl border px-4 py-3 text-sm tracking-widest outline-none"
              style={{ borderColor: C.border, backgroundColor: C.bg, color: C.text, ...MO }}
              placeholder="WODXP-XXXX-XXXX"
              onKeyDown={(e) => { if (e.key === 'Enter') handleRedeem(); }}
            />
            {error && <p className="mt-3 text-sm" style={{ color: C.boss }}>{error}</p>}
            {PREMIUM_PAYMENT_LINK && (
              <div className="mt-4 border-t pt-4" style={{ borderColor: C.border }}>
                <p className="mb-2 text-xs" style={{ color: C.muted }}>No code?</p>
                <BuyPremiumButton extend={status?.active === true} />
              </div>
            )}
          </>
        )}
        <div className="mt-5 flex gap-3">
          <button onClick={onClose} disabled={busy} className="flex-1 rounded-2xl border py-3 text-sm font-bold disabled:opacity-50" style={{ borderColor: C.border, color: C.text, ...SG }}>
            {done ? 'Close' : 'Cancel'}
          </button>
          {!done && (
            <button onClick={handleRedeem} disabled={!canSend} className="flex-1 rounded-2xl py-3 text-sm font-bold disabled:opacity-40" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>
              {busy ? 'Checking…' : 'Redeem'}
            </button>
          )}
        </div>
      </div>
    </SafeModalShell>
  );
}

function ProfileMenu({ onPremiumChange, userId, username, level, onLogout, onPrivacy, onTerms, onInstall, onShowIntro, installed, allTimeStats }: { onPremiumChange?: (p: PremiumStatus) => void; userId: string; username: string; level: number; onLogout: () => void; onPrivacy: () => void; onTerms: () => void; onInstall: () => void; onShowIntro: () => void; installed: boolean; allTimeStats: AllTimeStats }) {
  const [showDelete, setShowDelete] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  React.useEffect(() => setSoundOn(soundEnabled()), []);
  const [premium, setPremium] = useState<PremiumStatus | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    createClient().rpc('get_my_premium').then(({ data, error }) => {
      if (!cancelled && !error && data) setPremium(data as PremiumStatus);
    });
    return () => { cancelled = true; };
  }, []);
  return (
    <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
      {showDelete && <DeleteAccountModal onCancel={() => setShowDelete(false)} onDeleted={onLogout} />}
      {showFeedback && <FeedbackModal level={level} onClose={() => setShowFeedback(false)} />}
      {showCode && <AccessCodeModal status={premium} onClose={() => setShowCode(false)} onRedeemed={(p) => { setPremium(p); onPremiumChange?.(p); }} />}
      <header className="px-5 pt-6 pb-4">
        <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Account</p>
        <h1 className="text-2xl font-bold" style={SG}>{username}</h1>
      </header>

      <div className="px-5">
        <AllTimeStatsCard stats={allTimeStats} />
      </div>

      <div className="px-5 pt-6">
        <BMICalculator userId={userId} />
      </div>

      <div className="px-5 pt-6 flex flex-col gap-3">
        <button onClick={onInstall} className="flex w-full items-center justify-between rounded-2xl border py-4 px-5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, backgroundColor: C.surface, ...SG }}>
          <span>Add to Home Screen{installed && <span className="ml-2 text-xs font-medium" style={{ color: C.xp }}>Installed ✓</span>}</span>
          <ChevronRight size={16} style={{ color: C.muted }} />
        </button>
        <button onClick={onShowIntro} className="flex w-full items-center justify-between rounded-2xl border py-4 px-5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, backgroundColor: C.surface, ...SG }}>
          <span>How WODXP works</span>
          <ChevronRight size={16} style={{ color: C.muted }} />
        </button>
        <button onClick={() => { const next = !soundOn; setSoundEnabled(next); setSoundOn(next); if (next) void playSound('click'); }} className="flex w-full items-center justify-between rounded-2xl border py-4 px-5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, backgroundColor: C.surface, ...SG }}>
          <span>Sounds</span>
          <span className="text-xs font-medium" style={{ color: soundOn ? C.xp : C.muted }}>{soundOn ? 'On' : 'Off'}</span>
        </button>
        {PREMIUM_PAYMENT_LINK && premium !== null && (
          <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <BuyPremiumButton primary={!premium.active} extend={premium.active} />
          </div>
        )}
        <button onClick={() => setShowCode(true)} className="flex w-full items-center justify-between rounded-2xl border py-4 px-5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, backgroundColor: C.surface, ...SG }}>
          <span>Access code{premium?.active && <span className="ml-2 text-xs font-medium" style={{ color: C.xp }}>{premiumLabel(premium)}</span>}</span>
          <ChevronRight size={16} style={{ color: C.muted }} />
        </button>
        <button onClick={() => setShowFeedback(true)} className="flex w-full items-center justify-between rounded-2xl border py-4 px-5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, backgroundColor: C.surface, ...SG }}>
          Give Feedback
          <ChevronRight size={16} style={{ color: C.muted }} />
        </button>
        <button onClick={onPrivacy} className="flex w-full items-center justify-between rounded-2xl border py-4 px-5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, backgroundColor: C.surface, ...SG }}>
          Privacy Policy
          <ChevronRight size={16} style={{ color: C.muted }} />
        </button>
        <button onClick={onTerms} className="flex w-full items-center justify-between rounded-2xl border py-4 px-5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, backgroundColor: C.surface, ...SG }}>
          Terms of Service
          <ChevronRight size={16} style={{ color: C.muted }} />
        </button>
        <button onClick={onLogout} className="w-full rounded-2xl border py-4 text-sm font-bold" style={{ borderColor: C.border, color: C.boss, backgroundColor: C.surface, ...SG }}>
          Log Out
        </button>
        <button onClick={() => setShowDelete(true)} className="w-full py-3 text-xs font-medium underline" style={{ color: C.muted }}>
          Delete account
        </button>
      </div>
    </div>
  );
}

// ─── Fitness Tests (unlocked by Quest Level, no XP, results saved) ───────────
interface FitnessTest {
  id: string; name: string; challenge: string; description: string | null;
  metric: 'reps' | 'time'; duration_seconds: number | null; uses_weight: boolean;
  unlock_level: number; sort_order: number;
}
interface FitnessTestResult {
  id: string; test_id: string; value: number; weight_kg: number | null;
  workouts_at_test: number; created_at: string;
}
/** Illustration shown with each test — reuses the matching exercise illustration;
 *  Dead Hang has its own dedicated image. */
const FITNESS_TEST_IMAGES: Record<string, string | undefined> = {
  pushup: EXERCISE_ILLUSTRATION_IMAGES['Push-Up|bodyweight'],
  airsquat: EXERCISE_ILLUSTRATION_IMAGES['Bodyweight Squat|bodyweight'],
  situp: EXERCISE_ILLUSTRATION_IMAGES['Sit-Up|bodyweight'],
  plank: EXERCISE_ILLUSTRATION_IMAGES['Plank|bodyweight'],
  wallsit: EXERCISE_ILLUSTRATION_IMAGES['Wall Sit|bodyweight'],
  burpee: EXERCISE_ILLUSTRATION_IMAGES['Burpee|bodyweight'],
  pullup: EXERCISE_ILLUSTRATION_IMAGES['Pull-Up|bodyweight'],
  mountainclimber: EXERCISE_ILLUSTRATION_IMAGES['Mountain Climber|bodyweight'],
  kbswing: EXERCISE_ILLUSTRATION_IMAGES['Kettlebell Swing|kettlebell'],
  lunge: EXERCISE_ILLUSTRATION_IMAGES['Walking Lunge|bodyweight'],
  farmerhold: EXERCISE_ILLUSTRATION_IMAGES['KB Farmer Hold|kettlebell'],
  deadhang: '/exercise-images/bodyweight/dead_hang.png', // dedicated image (no matching exercise row)
};

/** After this many workouts since the last attempt, Home nudges the user to retest. */
const RETEST_AFTER_WORKOUTS = 10;

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.round(totalSeconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
function formatTestResult(t: FitnessTest, value: number, weight: number | null): string {
  const base = t.metric === 'time' ? formatClock(value) : `${value} reps`;
  return t.uses_weight && weight ? `${base} @ ${weight} kg` : base;
}
/** Weighted tests rank by weight first, then by reps/time; others by value. */
function isBetterTestResult(t: FitnessTest, a: { value: number; weight_kg: number | null }, b: { value: number; weight_kg: number | null }): boolean {
  if (t.uses_weight && (a.weight_kg ?? 0) !== (b.weight_kg ?? 0)) return (a.weight_kg ?? 0) > (b.weight_kg ?? 0);
  return a.value > b.value;
}
function bestTestResult(t: FitnessTest, rs: FitnessTestResult[]): FitnessTestResult | null {
  return rs.reduce<FitnessTestResult | null>((best, r) => (!best || isBetterTestResult(t, r, best) ? r : best), null);
}
function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function TestsScreen({ tests, results, level, available, onOpen, newIds, premiumLocked, onLockedTap, onEnterCode }: {
  tests: FitnessTest[]; results: FitnessTestResult[]; level: number; available: boolean;
  onOpen: (t: FitnessTest) => void; newIds: string[];
  premiumLocked: boolean; onLockedTap: () => void; onEnterCode: () => void;
}) {
  const [freshIds] = useState(() => new Set(newIds)); // snapshot at open, so "NEW" chips survive being marked as seen
  const unlocked = tests.filter((t) => t.unlock_level <= level);
  const locked = tests.filter((t) => t.unlock_level > level);

  return (
    <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
      <header className="px-5 pt-6 pb-4">
        <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Test yourself</p>
        <h1 className="text-2xl font-bold" style={SG}>Fitness Tests</h1>
        <p className="mt-1 text-xs" style={{ color: C.muted }}>Take a test anytime. No XP — just your numbers, saved so you can beat them.</p>
      </header>

      {available && premiumLocked && <PremiumLockBanner feature="Fitness Tests" onEnterCode={onEnterCode} />}
      {!available ? (
        <div className="mx-5 rounded-2xl border p-4 text-center text-sm" style={{ borderColor: C.border, backgroundColor: C.surface, color: C.muted }}>
          Fitness Tests aren&apos;t available yet.
        </div>
      ) : (
        <div className="flex flex-col gap-3 px-5">
          {unlocked.map((t) => {
            const rs = results.filter((r) => r.test_id === t.id);
            const best = bestTestResult(t, rs);
            const last = rs[rs.length - 1];
            return (
              <button key={t.id} onClick={() => (premiumLocked ? onLockedTap() : onOpen(t))} className="flex items-center gap-3 rounded-2xl border p-4 text-left" style={{ opacity: premiumLocked ? 0.55 : 1, borderColor: freshIds.has(t.id) ? C.xp : C.border, backgroundColor: C.surface }}>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden" style={{ backgroundColor: `${C.xp}1A`, borderRadius: FITNESS_TEST_IMAGES[t.id] ? 0 : 12 }}>
                  {FITNESS_TEST_IMAGES[t.id]
                    ? <img src={FITNESS_TEST_IMAGES[t.id]} alt="" className="h-full w-full object-cover" />
                    : <Timer size={20} color={C.xp} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-bold" style={{ color: C.text, ...SG }}>{t.name}</p>
                    {freshIds.has(t.id) && <span className="rounded-full px-2 py-0.5 text-[9px] font-bold uppercase" style={{ backgroundColor: `${C.xp}22`, color: C.xp, ...MO }}>New</span>}
                  </div>
                  <p className="truncate text-[11px]" style={{ color: C.muted }}>{t.challenge}</p>
                  <p className="mt-1 text-[11px]" style={{ color: best ? C.xp : C.muted, ...MO }}>
                    {best ? `Best ${formatTestResult(t, Number(best.value), best.weight_kg)} · ${rs.length}× · last ${shortDate(last.created_at)}` : (premiumLocked ? 'Premium' : 'Not tested yet — tap to start')}
                  </p>
                </div>
                {premiumLocked ? <Lock size={16} style={{ color: C.boss }} /> : <ChevronRight size={18} style={{ color: C.muted }} />}
              </button>
            );
          })}
          {locked.length > 0 && <p className="mt-2 text-xs font-bold uppercase tracking-wide" style={{ color: C.muted, ...SG }}>Locked</p>}
          {locked.map((t) => (
            <div key={t.id} className="flex items-center gap-3 rounded-2xl border p-4 opacity-60" style={{ borderColor: C.border, backgroundColor: C.surface }}>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: C.raised }}>
                <Lock size={18} color={C.muted} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold" style={{ color: C.text, ...SG }}>{t.name}</p>
                <p className="text-[11px]" style={{ color: C.muted, ...MO }}>Unlocks at Level {t.unlock_level}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FitnessTestScreen({ test, results, totalWorkouts, userId, onBack, onSaved, onPremiumRequired }: {
  test: FitnessTest; results: FitnessTestResult[]; totalWorkouts: number; userId: string;
  onBack: () => void; onSaved: () => Promise<void>; onPremiumRequired: () => void;
}) {
  // hold = stopwatch, amrap = countdown then enter reps, reps = just enter reps
  const mode: 'hold' | 'amrap' | 'reps' = test.metric === 'time' ? 'hold' : test.duration_seconds ? 'amrap' : 'reps';
  const [phase, setPhase] = useState<'ready' | 'running' | 'enter' | 'saved'>(mode === 'reps' ? 'enter' : 'ready');
  const [elapsed, setElapsed] = useState(0);
  const [remaining, setRemaining] = useState(test.duration_seconds ?? 0);
  const [reps, setReps] = useState('');
  const [weight, setWeight] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedInfo, setSavedInfo] = useState<{ isBest: boolean; text: string } | null>(null);
  const startRef = React.useRef(0);
  useWakeLock(phase === 'running');

  React.useEffect(() => {
    if (phase !== 'running') return;
    const id = setInterval(() => {
      const sec = (Date.now() - startRef.current) / 1000;
      if (mode === 'hold') {
        setElapsed(Math.floor(sec));
      } else {
        const left = Math.max(0, Math.ceil((test.duration_seconds ?? 0) - sec));
        setRemaining(left);
        if (left <= 0) { clearInterval(id); holdSetDoneSignal(); setPhase('enter'); }
      }
    }, 200);
    return () => clearInterval(id);
  }, [phase]);

  const start = () => { startRef.current = Date.now(); setElapsed(0); setRemaining(test.duration_seconds ?? 0); setPhase('running'); };
  const stopHold = () => { setElapsed(Math.max(1, Math.round((Date.now() - startRef.current) / 1000))); setPhase('enter'); };
  const retry = () => { setReps(''); setElapsed(0); setError(null); setPhase(mode === 'reps' ? 'enter' : 'ready'); };

  const value = mode === 'hold' ? elapsed : parseInt(reps, 10);
  const canSave = Number.isFinite(value) && value > 0;

  const save = async () => {
    if (!canSave) return;
    setSaving(true); setError(null);
    const supabase = createClient();
    const w = test.uses_weight && weight !== '' && Number(weight) > 0 ? Number(weight) : null;
    const { error: err } = await supabase.from('fitness_test_results').insert({ user_id: userId, test_id: test.id, value, weight_kg: w, workouts_at_test: totalWorkouts });
    setSaving(false);
    if (err) {
      if (err.code === '42501' || /row-level security/i.test(err.message ?? '')) { onPremiumRequired(); return; }
      setError('Could not save — check your connection and try again.'); return;
    }
    const prevBest = bestTestResult(test, results);
    setSavedInfo({ isBest: !prevBest || isBetterTestResult(test, { value, weight_kg: w }, prevBest), text: formatTestResult(test, value, w) });
    setPhase('saved');
    await onSaved();
  };

  const best = bestTestResult(test, results);
  const recent = results.slice(-6).reverse();
  const maxForBars = Math.max(1, ...results.slice(-6).map((r) => Number(r.value)));

  return (
    <div className="min-h-screen px-5 pb-12 pt-6" style={{ backgroundColor: C.bg }}>
      <div className="mb-5 flex items-center gap-3">
        <button onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: C.border, backgroundColor: C.surface }}><ArrowLeft size={16} style={{ color: C.text }} /></button>
        <div>
          <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Fitness Test · no XP</p>
          <h1 className="text-xl font-bold" style={SG}>{test.name}</h1>
        </div>
      </div>

      <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        {FITNESS_TEST_IMAGES[test.id] && (
          <div className="mb-4 flex justify-center">
            <img src={FITNESS_TEST_IMAGES[test.id]} alt={test.name} className="w-full max-w-xs" style={{ boxShadow: `0 0 24px ${C.xp}33` }} />
          </div>
        )}
        <p className="text-sm font-bold" style={{ color: C.xp, ...SG }}>{test.challenge}</p>
        {test.description && <p className="mt-2 text-xs leading-relaxed" style={{ color: C.muted }}>{test.description}</p>}
        <p className="mt-3 text-[11px]" style={{ color: best ? C.xp : C.muted, ...MO }}>
          {best ? `Your best: ${formatTestResult(test, Number(best.value), best.weight_kg)}` : 'No result yet — set your first mark!'}
        </p>
      </div>

      <div className="mt-4 rounded-2xl border p-5 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        {phase === 'ready' && (
          <>
            <p className="text-sm" style={{ color: C.muted }}>
              {mode === 'hold' ? 'Press start, then stop the clock the moment you let go.' : `You have ${formatClock(test.duration_seconds ?? 0)} — as many as you can.`}
            </p>
            <LedBorderButton onClick={start} radius={12} className="mt-4 w-full rounded-xl py-4 text-lg font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Start</LedBorderButton>
          </>
        )}
        {phase === 'running' && (
          <>
            <p className="text-6xl font-bold" style={{ color: C.xp, ...MO }}>{formatClock(mode === 'hold' ? elapsed : remaining)}</p>
            <p className="mt-1 text-xs" style={{ color: C.muted }}>{mode === 'hold' ? 'Holding…' : 'Keep counting your reps!'}</p>
            {mode === 'hold' ? (
              <LedBorderButton onClick={stopHold} radius={12} className="mt-4 w-full rounded-xl py-4 text-lg font-bold" style={{ backgroundColor: C.conditioning, color: '#1A0A00', ...SG }}>Stop</LedBorderButton>
            ) : (
              <button onClick={retry} className="mt-4 text-xs underline" style={{ color: C.muted }}>Cancel</button>
            )}
          </>
        )}
        {phase === 'enter' && (
          <>
            {mode === 'hold' ? (
              <>
                <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>Your time</p>
                <p className="text-5xl font-bold" style={{ color: C.xp, ...MO }}>{formatClock(elapsed)}</p>
              </>
            ) : (
              <>
                <p className="text-xs uppercase tracking-wider" style={{ color: C.muted }}>{mode === 'amrap' ? "Time's up! How many reps?" : 'How many reps did you do?'}</p>
                <input type="number" inputMode="numeric" min={0} value={reps} onChange={(e) => setReps(e.target.value)} placeholder="0"
                  className="mt-2 w-full rounded-xl border px-3 py-3 text-center text-3xl font-bold outline-none"
                  style={{ borderColor: C.border, backgroundColor: C.raised, color: C.text, ...MO }} />
              </>
            )}
            {test.uses_weight && (
              <div className="mt-3">
                <label className="mb-1 block text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>Weight used (kg{test.id === 'farmerhold' ? ', per hand' : ''})</label>
                <input type="number" inputMode="decimal" min={0} value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="16"
                  className="w-full rounded-lg border px-3 py-2 text-center text-lg outline-none"
                  style={{ borderColor: C.border, backgroundColor: C.raised, color: C.text, ...MO }} />
              </div>
            )}
            {error && <p className="mt-3 text-xs" style={{ color: C.boss }}>{error}</p>}
            <LedBorderButton onClick={save} disabled={!canSave || saving} radius={12} className="mt-4 w-full rounded-xl py-4 text-lg font-bold disabled:opacity-50"
              style={{ backgroundColor: canSave ? C.xp : C.raised, color: canSave ? '#04140A' : C.muted, ...SG }}>
              {saving ? 'Saving…' : 'Save result'}
            </LedBorderButton>
            {mode !== 'reps' && <button onClick={retry} className="mt-3 text-xs underline" style={{ color: C.muted }}>Discard and retry</button>}
          </>
        )}
        {phase === 'saved' && savedInfo && (
          <>
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: `${C.xp}1F`, border: `2px solid ${C.xp}` }}><Check size={28} strokeWidth={3} style={{ color: C.xp }} /></div>
            <p className="text-3xl font-bold" style={{ color: C.xp, ...MO }}>{savedInfo.text}</p>
            <p className="mt-1 text-sm font-bold" style={{ color: savedInfo.isBest ? C.xp : C.text, ...SG }}>{savedInfo.isBest ? '▲ New personal best!' : 'Result saved'}</p>
            <button onClick={onBack} className="mt-4 w-full rounded-xl py-3 text-sm font-bold" style={{ backgroundColor: C.raised, color: C.text, ...SG }}>Back to tests</button>
          </>
        )}
      </div>

      {recent.length > 0 && (
        <div className="mt-4 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="mb-2 text-xs font-bold uppercase tracking-wide" style={SG}>History</p>
          <div className="flex flex-col gap-2">
            {recent.map((r) => (
              <div key={r.id} className="flex items-center gap-3">
                <span className="w-12 shrink-0 text-[10px]" style={{ color: C.muted, ...MO }}>{shortDate(r.created_at)}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: C.raised }}>
                  <div className="h-full rounded-full" style={{ width: `${Math.max(4, Math.round((Number(r.value) / maxForBars) * 100))}%`, backgroundColor: C.xp }} />
                </div>
                <span className="w-24 shrink-0 text-right text-[11px] font-bold" style={{ color: C.text, ...MO }}>{formatTestResult(test, Number(r.value), r.weight_kg)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Friends challenges (step 2) ──────────────────────────────────────────────
interface ChallengeClear {
  invite_id: string; name: string; result: number; target: number;
  recipient_bonus: { points: number; granted: number } | null;
  friends_xp: { points: number } | null; sender_bonus_given: boolean;
}
interface ChLevel {
  key: string; label: string; target: number; is_original: boolean;
  xp_recipient: number; xp_sender: number; xp_friends: number;
  proof: { session_id: string; result: number; completed_at: string } | null;
}
interface ChTemplate { id: string; slug: string; name: string; description: string | null; rules: string | null; metric: string; levels: ChLevel[]; }
interface ChIncoming {
  id: string; status: 'pending' | 'active'; name: string; rules: string | null; from_username: string; message: string | null;
  respond_by: string; complete_by: string | null; sent_level_key: string; sent_target: number; sender_result: number | null;
  recipient_level_key: string | null; recipient_target: number | null; xp_recipient: number; xp_friends: number;
  bonus_eligible: boolean; bonus_available: boolean; levels: { key: string; label: string; target: number }[]; progress: number | null;
}
interface ChOutgoing {
  id: string; status: 'pending' | 'active'; name: string; to_username: string; respond_by: string; complete_by: string | null;
  sent_target: number; recipient_target: number | null; bonus_eligible: boolean; progress: number | null;
}
interface ChRecent { id: string; status: string; name: string; other_username: string; i_sent: boolean; at: string; }
interface ChOverview {
  templates: ChTemplate[]; incoming: ChIncoming[]; outgoing: ChOutgoing[]; recent: ChRecent[];
  caps: { recipient_used: number; recipient_cap: number; sender_used: number; sender_cap: number };
}

// Friends challenges that can be started straight from the Friends tab: the exercise ids that count for the
// template (same ids as challenge_templates.exercise_ids in db/friends_step2.sql). Sets of 25 reps (the last set may be shorter).
const CHALLENGE_START: Record<string, { exerciseIds: string[]; repsPerSet: number }> = {
  'burpee-century': { exerciseIds: ['f1a2d130-472b-42a8-b461-a32476e71af6', '74350699-622a-4ea3-ba64-34cdd156d88a'], repsPerSet: 25 },
};

// ─── Friends (step 1: invite codes, friend list, sharing controls, shared streak + level) ──
interface FriendSettingsData {
  friends_enabled: boolean; share_last_workout: boolean; allow_invites: boolean; allow_challenges: boolean;
  notify_invites: boolean; notify_challenges: boolean; notify_progress: boolean;
}
interface FriendEntry {
  friendship_id: string; friend_id: string; username: string; avatar_url: string | null;
  paused: boolean; quest_level: number | null; last_workout_hidden: boolean;
  last_workout: { completed_at: string; format: string; duration_minutes: number } | null;
  friends_level: number; friends_xp: number; level_min_xp: number | null; next_level_xp: number | null;
  current_streak: number; best_streak: number; timezone: string; since: string;
  me_trained_this_week: boolean; friend_trained_this_week: boolean;
}
interface FriendInviteRow { id: string; invited_email: string | null; status: string; created_at: string; expires_at: string; }
interface FriendConfirmRow { id: string; recipient_username: string; responded_at: string; confirm_expires_at: string; }
interface FriendReceivedRow { id: string; sender_username: string; status: string; responded_at: string; }
interface FriendsOverview {
  enabled: boolean; settings: FriendSettingsData; friends: FriendEntry[];
  sent_invites: FriendInviteRow[]; pending_confirmations: FriendConfirmRow[]; received_invites: FriendReceivedRow[];
  blocked: { user_id: string; username: string }[];
}

// All Friends texts in one place so the wording (or language) can be changed in one edit.
const FRIENDS_TEXT = {
  title: 'Friends',
  emptyTitle: 'Train together with a friend.',
  emptyBody: 'Send your first invite.',
  createInvite: 'Create invite code',
  emailLabel: 'Friend’s email (optional)',
  emailHelp: 'No email is sent by the app. If you add an email, only that verified email can accept the code. Send the code yourself.',
  haveCode: 'Have a code?',
  codePlaceholder: 'XXXX-XXXX-XXXX-XXXX',
  accept: 'Accept',
  decline: 'Decline',
  shareInfo: 'Once you accept, your friend can see: display name, avatar, your Quest level, your latest workout summary (if you allow it) and shared challenge data. Never your email, age, height, body weight, BMI or full history.',
  newWeek: 'New week, new shared step.',
  loadError: 'Couldn’t load Friends. Your old data is not shown as current.',
  retry: 'Try again',
  challengesTitle: 'Challenges',
  clearedTogether: 'You cleared the challenge together!',
  noBonus: 'Do it without bonus',
  chLoadError: 'Couldn’t load challenges.',
} as const;

function friendsErrorText(raw: string | undefined): string {
  const m = raw ?? '';
  if (m.includes('daily_limit')) return 'You’ve reached today’s invite limit. Try again tomorrow.';
  if (m.includes('email_rate_limited')) return 'You already invited this email recently. Try again in a few days.';
  if (m.includes('duplicate_invite')) return 'You already have a pending invite for this email.';
  if (m.includes('invalid_email')) return 'That email address doesn’t look right.';
  if (m.includes('self_invite')) return 'You can’t invite yourself.';
  if (m.includes('friends_disabled')) return 'Friends is switched off. Turn it on in Friends settings first.';
  if (m.includes('invites_off')) return 'You’ve turned off new friend invites in Friends settings.';
  if (m.includes('wrong_account')) return 'This code is locked to a different verified email.';
  if (m.includes('already_friends')) return 'You are already friends.';
  if (m.includes('too_many_attempts')) return 'Too many tries. Please wait an hour and try again.';
  if (m.includes('confirmation_expired')) return 'This request expired. Ask your friend for a new code.';
  if (m.includes('invalid_request')) return 'This request is no longer available.';
  if (m.includes('invalid_code')) return 'That code isn’t valid. It may be wrong, used or expired.';
  if (m.includes('no_qualifying_session')) return 'You need a finished, saved workout that clears this exact level (within the last 30 days).';
  if (m.includes('already_sent')) return 'You already have an open challenge like this with that friend.';
  if (m.includes('challenges_off')) return 'That friend isn’t taking new challenges right now.';
  if (m.includes('friend_paused')) return 'That friend has paused Friends.';
  if (m.includes('blocked')) return 'This isn’t possible right now.';
  if (m.includes('not_friends')) return 'You are not friends anymore.';
  if (m.includes('invalid_weight')) return 'Choose a weight between 0.5 and 100 kg.';
  if (m.includes('invalid_reps')) return 'Enter a number of reps between 0 and 1000.';
  if (m.includes('message_too_long')) return 'The message is too long (max 140 characters).';
  if (m.includes('not_pending')) return 'This challenge has already been answered or has ended.';
  if (m.includes('level_not_allowed')) return 'You can only choose the original level or an easier adaptation.';
  if (m.includes('not_found') || m.includes('level_not_found') || m.includes('template_not_found')) return 'This challenge is no longer available.';
  return 'Something went wrong. Please try again.';
}

function FriendToggleRow({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button onClick={() => onChange(!value)} disabled={disabled} className="flex w-full items-center justify-between gap-3 py-3 text-left" style={{ opacity: disabled ? 0.5 : 1 }}>
      <div>
        <p className="text-sm font-medium" style={{ color: C.text }}>{label}</p>
        {hint && <p className="text-xs" style={{ color: C.muted }}>{hint}</p>}
      </div>
      <div className="relative h-6 w-11 shrink-0 rounded-full transition-colors" style={{ backgroundColor: value ? C.xp : C.border }}>
        <div className="absolute top-0.5 h-5 w-5 rounded-full transition-all" style={{ left: value ? 22 : 2, backgroundColor: value ? '#04140A' : C.muted }} />
      </div>
    </button>
  );
}

function FriendCard({ friend, onEnd, onBlock }: { friend: FriendEntry; onEnd: () => void; onBlock: () => void }) {
  const initial = friend.username.slice(0, 1).toUpperCase();
  const isMax = friend.next_level_xp === null;
  const base = friend.level_min_xp ?? 0;
  const pct = isMax ? 100 : Math.max(0, Math.min(100, Math.round(((friend.friends_xp - base) / Math.max(1, (friend.next_level_xp ?? base + 1) - base)) * 100)));
  let weekText: string = FRIENDS_TEXT.newWeek;
  if (friend.me_trained_this_week && friend.friend_trained_this_week) weekText = 'You both trained this week. Nice teamwork!';
  else if (friend.me_trained_this_week) weekText = 'You’ve trained. Waiting for your friend.';
  else if (friend.friend_trained_this_week) weekText = 'Your friend has trained. Your turn!';
  let lastText = 'No workouts yet';
  if (friend.last_workout_hidden) lastText = 'Workout info is not shared';
  else if (friend.last_workout) {
    const d = new Date(friend.last_workout.completed_at);
    lastText = `Last workout: ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${friend.last_workout.format.toUpperCase()} · ${friend.last_workout.duration_minutes} min`;
  }

  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
      <div className="flex items-center gap-3">
        {friend.avatar_url ? (
          <img src={friend.avatar_url} alt="" className="h-11 w-11 rounded-full object-cover" />
        ) : (
          <div className="flex h-11 w-11 items-center justify-center rounded-full text-base font-bold" style={{ backgroundColor: `${C.xp}22`, color: C.xp, ...SG }}>{initial}</div>
        )}
        <div className="flex-1">
          <p className="text-base font-bold" style={SG}>{friend.username}</p>
          {friend.paused ? (
            <p className="text-xs" style={{ color: C.muted }}>Has paused Friends</p>
          ) : (
            <p className="text-xs" style={{ color: C.muted }}>Quest Lv <span style={MO}>{friend.quest_level ?? '-'}</span></p>
          )}
        </div>
      </div>

      {!friend.paused && (
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-xs" style={{ color: C.muted }}>{lastText}</p>

          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold uppercase tracking-wider" style={{ color: C.mobility }}>Friends Lv {friend.friends_level}</span>
              <span style={{ color: C.muted, ...MO }}>{isMax ? 'Max level' : `${friend.friends_xp} / ${friend.next_level_xp} XP`}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full" style={{ backgroundColor: C.border }}>
              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: C.mobility }} />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Flame size={16} color="#FF9D4D" fill="#FF9D4D" />
            <span className="text-sm font-semibold" style={MO}>{friend.current_streak}</span>
            <span className="text-xs" style={{ color: C.muted }}>week streak together · best {friend.best_streak}</span>
          </div>
          <p className="text-xs" style={{ color: C.text }}>{weekText}</p>
          <p className="text-[10px]" style={{ color: C.muted }}>Weeks run Monday to Sunday ({friend.timezone}).</p>
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <button onClick={onEnd} className="flex-1 rounded-xl border py-2 text-xs font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>End friendship</button>
        <button onClick={onBlock} className="flex-1 rounded-xl border py-2 text-xs font-bold" style={{ borderColor: C.border, color: C.boss, ...SG }}>Block</button>
      </div>
    </div>
  );
}

function chDaysLeft(iso: string | null): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'ending now';
  const d = Math.floor(ms / 86400000);
  if (d >= 1) return `${d} day${d === 1 ? '' : 's'} left`;
  return `${Math.max(1, Math.floor(ms / 3600000))} h left`;
}

function ChallengeProgress({ value, target }: { value: number; target: number }) {
  const pct = Math.max(0, Math.min(100, Math.round((value / Math.max(1, target)) * 100)));
  return (
    <div className="mt-2">
      <div className="flex justify-between text-xs"><span style={{ color: C.muted }}>Progress</span><span style={MO}>{Math.min(value, target)} / {target}</span></div>
      <div className="mt-1 h-2 overflow-hidden rounded-full" style={{ backgroundColor: C.border }}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: C.xp }} />
      </div>
    </div>
  );
}

function ChallengesSection({ friends, onChanged, onStartChallenge }: { friends: FriendEntry[]; onChanged: () => void; onStartChallenge: (slug: string, target: number) => Promise<boolean> }) {
  const [ov, setOv] = useState<ChOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [sendFor, setSendFor] = useState<{ tpl: ChTemplate; level: ChLevel } | null>(null);
  const [sendTo, setSendTo] = useState('');
  const [sendMsg, setSendMsg] = useState('');
  const [pickLevel, setPickLevel] = useState<Record<string, string>>({});

  const load = async () => {
    const { data, error } = await createClient().rpc('get_challenges_overview');
    if (error || !data) { setFailed(true); return; }
    setFailed(false);
    setOv(data as ChOverview);
  };
  React.useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>, okText: string) => {
    setBusy(true); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ text: friendsErrorText(error.message), ok: false });
    else setMsg({ text: okText, ok: true });
    await load();
    onChanged();
  };

  const send = async () => {
    if (!sendFor || !sendTo) return;
    const p = sendFor;
    setBusy(true); setMsg(null);
    const { error } = await createClient().rpc('send_challenge', {
      p_friendship: sendTo, p_template: p.tpl.id, p_level_key: p.level.key,
      p_session: p.level.proof?.session_id ?? null, p_message: sendMsg.trim() === '' ? null : sendMsg.trim(),
    });
    setBusy(false);
    if (error) { setMsg({ text: friendsErrorText(error.message), ok: false }); return; }
    setSendFor(null); setSendTo(''); setSendMsg('');
    setMsg({ text: 'Challenge sent!', ok: true });
    await load();
  };

  if (failed && !ov) {
    return (
      <section className="px-5 pt-5">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide" style={SG}>{FRIENDS_TEXT.challengesTitle}</h2>
        <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="text-sm">{FRIENDS_TEXT.chLoadError}</p>
          <button onClick={load} className="mt-2 rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: C.border }}>{FRIENDS_TEXT.retry}</button>
        </div>
      </section>
    );
  }
  if (!ov) return <section className="px-5 pt-5"><p className="text-sm" style={{ color: C.muted }}>Loading challenges...</p></section>;

  const activeFriends = friends.filter((f) => !f.paused);
  const recipientCapped = ov.caps.recipient_used >= ov.caps.recipient_cap;

  return (
    <section className="px-5 pt-5">
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wide" style={SG}>{FRIENDS_TEXT.challengesTitle}</h2>
      {msg && (
        <div className="mb-3 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: msg.ok ? C.xp : C.boss, color: C.text, backgroundColor: `${msg.ok ? C.xp : C.boss}12` }}>{msg.text}</div>
      )}

      {ov.incoming.length > 0 && (
        <div className="mb-4 flex flex-col gap-3">
          {ov.incoming.map((c) => {
            const chosen = pickLevel[c.id] ?? c.sent_level_key;
            const bonusLine = c.bonus_eligible
              ? (c.bonus_available ? `Bonus: +${c.xp_recipient} XP and +${c.xp_friends} Friends XP` : 'Weekly bonus limit reached. You can still do it without bonus.')
              : 'No bonus XP for this one.';
            return (
              <div key={c.id} className="rounded-2xl border p-4" style={{ borderColor: C.boss, backgroundColor: `${C.boss}0F` }}>
                <p className="text-sm"><span className="font-bold">{c.from_username}</span> challenged you: <span className="font-bold">{c.name}</span></p>
                <p className="mt-1 text-xs" style={{ color: C.muted }}>Goal: {c.sent_target}{c.sender_result !== null ? ` · their result: ${c.sender_result}` : ''}</p>
                {c.rules && <p className="mt-1 text-xs" style={{ color: C.muted }}>{c.rules}</p>}
                {c.message && <p className="mt-2 text-sm italic">“{c.message}”</p>}
                <p className="mt-2 text-xs" style={{ color: C.xp }}>{bonusLine}</p>
                {c.status === 'pending' ? (
                  <>
                    <p className="mt-1 text-[11px]" style={{ color: C.muted }}>Answer within: {chDaysLeft(c.respond_by)}. After accepting you have 7 days, and only workouts started after accepting count.</p>
                    {c.levels.length > 1 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {c.levels.map((l) => (
                          <button key={l.key} onClick={() => setPickLevel({ ...pickLevel, [c.id]: l.key })} className="rounded-full border px-3 py-1 text-xs font-bold"
                            style={{ borderColor: chosen === l.key ? C.xp : C.border, color: chosen === l.key ? C.xp : C.muted }}>{l.label} ({l.target})</button>
                        ))}
                      </div>
                    )}
                    <div className="mt-3 flex gap-2">
                      <button disabled={busy} onClick={() => act(async () => createClient().rpc('respond_challenge', { p_id: c.id, p_accept: true, p_level_key: chosen }), 'Challenge accepted. Go train!')}
                        className="flex-1 rounded-xl py-2.5 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>{FRIENDS_TEXT.accept}</button>
                      <button disabled={busy} onClick={() => act(async () => createClient().rpc('respond_challenge', { p_id: c.id, p_accept: false }), 'Challenge declined.')}
                        className="flex-1 rounded-xl border py-2.5 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>{FRIENDS_TEXT.decline}</button>
                    </div>
                  </>
                ) : (
                  <>
                    <ChallengeProgress value={c.progress ?? 0} target={c.recipient_target ?? c.sent_target} />
                    <p className="mt-1 text-[11px]" style={{ color: C.muted }}>{chDaysLeft(c.complete_by)}. Finish it in one saved workout.</p>
                    {c.bonus_eligible && !c.bonus_available && <p className="mt-1 text-xs" style={{ color: C.boss }}>{FRIENDS_TEXT.noBonus}</p>}
                    <button disabled={busy} onClick={() => act(async () => createClient().rpc('cancel_challenge', { p_id: c.id }), 'Challenge cancelled.')}
                      className="mt-2 rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: C.border, color: C.muted }}>Cancel challenge</button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {ov.outgoing.length > 0 && (
        <div className="mb-4 flex flex-col gap-2">
          {ov.outgoing.map((c) => (
            <div key={c.id} className="rounded-xl border px-4 py-3" style={{ borderColor: C.border, backgroundColor: C.surface }}>
              <p className="text-sm">{c.name} → <span className="font-bold">{c.to_username}</span></p>
              {c.status === 'pending' ? (
                <>
                  <p className="text-[11px]" style={{ color: C.muted }}>Waiting for answer · {chDaysLeft(c.respond_by)}</p>
                  <button disabled={busy} onClick={() => act(async () => createClient().rpc('revoke_challenge', { p_id: c.id }), 'Challenge withdrawn.')}
                    className="mt-2 rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: C.border, color: C.muted }}>Withdraw</button>
                </>
              ) : (
                <>
                  <ChallengeProgress value={c.progress ?? 0} target={c.recipient_target ?? c.sent_target} />
                  <p className="mt-1 text-[11px]" style={{ color: C.muted }}>{chDaysLeft(c.complete_by)}</p>
                  <button disabled={busy} onClick={() => act(async () => createClient().rpc('cancel_challenge', { p_id: c.id }), 'Challenge cancelled.')}
                    className="mt-2 rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: C.border, color: C.muted }}>Cancel challenge</button>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {ov.templates.map((t) => (
        <div key={t.id} className="mb-3 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="text-base font-bold" style={SG}>{t.name}</p>
          {t.description && <p className="mt-1 text-xs" style={{ color: C.muted }}>{t.description}</p>}
          {t.rules && <p className="mt-1 text-xs" style={{ color: C.muted }}>{t.rules}</p>}
          <div className="mt-3 flex flex-col gap-2">
            {t.levels.map((l) => (
              <div key={l.key} className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2" style={{ borderColor: C.border }}>
                <div>
                  <p className="text-sm font-semibold">{l.label} <span style={{ ...MO, color: C.muted }}>({l.target})</span></p>
                  <p className="text-[11px]" style={{ color: l.proof ? C.xp : C.muted }}>
                    {l.proof ? `Cleared ${new Date(l.proof.completed_at).toLocaleDateString()}` : 'Clear it in a saved workout to send it'}
                  </p>
                  {!l.proof && CHALLENGE_START[t.slug] && (
                    <button disabled={busy}
                      onClick={async () => { setBusy(true); const ok = await onStartChallenge(t.slug, l.target); if (!ok) { setMsg({ text: 'Could not start the workout. Try again.', ok: false }); setBusy(false); } }}
                      className="mt-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold" style={{ borderColor: C.xp, color: C.xp, ...SG }}>
                      Start {l.target} now
                    </button>
                  )}
                </div>
                <button disabled={!l.proof || busy || activeFriends.length === 0}
                  onClick={() => { setSendFor({ tpl: t, level: l }); setSendTo(activeFriends[0]?.friendship_id ?? ''); }}
                  className="rounded-lg px-3 py-1.5 text-xs font-bold" style={{ backgroundColor: l.proof && activeFriends.length > 0 ? C.xp : C.border, color: l.proof && activeFriends.length > 0 ? '#04140A' : C.muted, ...SG }}>
                  Challenge a friend
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}

      <p className="text-[11px]" style={{ color: C.muted }}>
        Bonus this week: {ov.caps.recipient_used}/{ov.caps.recipient_cap} received · {ov.caps.sender_used}/{ov.caps.sender_cap} sent{recipientCapped ? ' · you can still take challenges without bonus' : ''}. Time isn’t scored. Everyone who finishes wins together.
      </p>

      {ov.recent.length > 0 && (
        <div className="mt-3 flex flex-col gap-1">
          {ov.recent.map((r) => (
            <p key={r.id} className="text-xs" style={{ color: C.muted }}>
              {r.status === 'completed' ? `${FRIENDS_TEXT.clearedTogether.replace('You cleared', 'You and ' + r.other_username + ' cleared')} (${r.name})`
                : `${r.name} with ${r.other_username}: ${r.status}`} · {new Date(r.at).toLocaleDateString()}
            </p>
          ))}
        </div>
      )}

      {sendFor && (
        <SafeModalShell onBackdropClick={() => setSendFor(null)}>
          <div className="w-full max-w-sm rounded-3xl border p-6" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <h2 className="text-lg font-bold" style={SG}>Challenge a friend</h2>
            <p className="mt-1 text-sm" style={{ color: C.muted }}>{sendFor.tpl.name} · {sendFor.level.label} ({sendFor.level.target})</p>
            <label className="mt-4 block text-xs" style={{ color: C.muted }}>Friend</label>
            <select value={sendTo} onChange={(e) => setSendTo(e.target.value)} className="mt-1 w-full rounded-xl border bg-transparent px-3 py-2 text-sm" style={{ borderColor: C.border, color: C.text }}>
              {activeFriends.map((f) => <option key={f.friendship_id} value={f.friendship_id}>{f.username}</option>)}
            </select>
            <label className="mt-3 block text-xs" style={{ color: C.muted }}>Short message (optional)</label>
            <input value={sendMsg} onChange={(e) => setSendMsg(e.target.value.slice(0, 140))} className="mt-1 w-full rounded-xl border bg-transparent px-3 py-2 text-sm outline-none" style={{ borderColor: C.border, color: C.text }} />
            <div className="mt-5 flex flex-col gap-2">
              <button disabled={busy || !sendTo} onClick={send} className="rounded-2xl py-3 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Send challenge</button>
              <button onClick={() => setSendFor(null)} className="rounded-2xl border py-3 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Cancel</button>
            </div>
          </div>
        </SafeModalShell>
      )}
    </section>
  );
}

// ─── Friends duels: max reps in a fixed time with a fixed weight (Biceps Curl 5 min) ──
// Self-reported, no XP. The challenger does a timed attempt and sends the rep count;
// the friend accepts by doing the same attempt. Both results are then shown side by side.
interface DuelIncoming {
  id: string; from_username: string; exercise_name: string; weight_kg: number;
  duration_seconds: number; sender_reps: number; message: string | null; respond_by: string;
}
interface DuelOutgoing {
  id: string; to_username: string; exercise_name: string; weight_kg: number;
  duration_seconds: number; sender_reps: number; respond_by: string;
}
interface DuelRecent {
  id: string; exercise_name: string; weight_kg: number; duration_seconds: number;
  other_username: string; i_sent: boolean; my_reps: number; their_reps: number; at: string;
}
interface DuelOverview { incoming: DuelIncoming[]; outgoing: DuelOutgoing[]; recent: DuelRecent[]; }

const DUEL_SECONDS = 300;
const duelMinutes = (sec: number) => `${Math.round(sec / 60)} min`;

/** Countdown for one duel attempt. Ready → running → enter the reps you counted. */
function DuelTimerModal({ title, weightKg, seconds, busy, onCancel, onDone }: {
  title: string; weightKg: number; seconds: number; busy: boolean; onCancel: () => void; onDone: (reps: number) => void;
}) {
  const [phase, setPhase] = useState<'ready' | 'running' | 'enter'>('ready');
  const [remaining, setRemaining] = useState(seconds);
  const [reps, setReps] = useState(0);
  const endRef = React.useRef(0);
  useWakeLock(phase === 'running');

  React.useEffect(() => {
    if (phase !== 'running') return;
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((endRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) { holdSetDoneSignal(); setPhase('enter'); }
    }, 250);
    return () => clearInterval(id);
  }, [phase]);

  const start = () => {
    endRef.current = Date.now() + seconds * 1000;
    setRemaining(seconds);
    setPhase('running');
    holdGoSignal();
  };

  return (
    <SafeModalShell>
      <div className="w-full max-w-sm rounded-3xl border p-6 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <p className="text-xs font-medium uppercase tracking-wider" style={{ color: C.xp }}>{title}</p>
        <p className="mt-1 text-sm" style={{ color: C.muted }}>Use <span style={{ color: C.text, ...MO }}>{weightKg} kg</span> for {duelMinutes(seconds)}. Count your reps.</p>

        {phase !== 'enter' && (
          <p className="mt-5 text-6xl font-bold" style={{ color: phase === 'running' ? C.text : C.muted, ...MO }}>{formatTimer(remaining)}</p>
        )}

        {phase === 'ready' && (
          <div className="mt-5 flex flex-col gap-2">
            <button onClick={start} className="rounded-2xl py-3 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Start {duelMinutes(seconds)} timer</button>
            <button onClick={onCancel} className="rounded-2xl border py-3 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Cancel</button>
          </div>
        )}

        {phase === 'running' && (
          <div className="mt-5 flex flex-col gap-2">
            <p className="text-xs" style={{ color: C.muted }}>Keep going. You will be asked for your reps when time is up.</p>
            <button onClick={() => setPhase('enter')} className="rounded-2xl border py-3 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Stop early</button>
          </div>
        )}

        {phase === 'enter' && (
          <div className="mt-4">
            <p className="text-base font-bold" style={SG}>Time’s up. How many reps?</p>
            <input type="number" inputMode="numeric" min={0} max={1000} value={reps}
              onChange={(e) => setReps(Math.max(0, Math.min(1000, Math.floor(Number(e.target.value) || 0))))}
              className="mt-3 w-full rounded-xl border bg-transparent px-3 py-3 text-center text-3xl font-bold outline-none" style={{ borderColor: C.border, color: C.text, ...MO }} />
            <div className="mt-5 flex flex-col gap-2">
              <button disabled={busy} onClick={() => onDone(reps)} className="rounded-2xl py-3 text-sm font-bold disabled:opacity-60" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>{busy ? 'Saving…' : 'Submit result'}</button>
              <button disabled={busy} onClick={onCancel} className="rounded-2xl border py-3 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Discard</button>
            </div>
          </div>
        )}
      </div>
    </SafeModalShell>
  );
}

function DuelsSection({ friends, onChanged }: { friends: FriendEntry[]; onChanged: () => void }) {
  const [ov, setOv] = useState<DuelOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [sendTo, setSendTo] = useState('');
  const [weight, setWeight] = useState(10);
  const [note, setNote] = useState('');
  const [attempt, setAttempt] = useState<{ kind: 'send' } | { kind: 'answer'; duel: DuelIncoming } | null>(null);

  const load = async () => {
    const { data, error } = await createClient().rpc('get_duels_overview');
    if (error || !data) { setOv(null); return; }
    setOv(data as DuelOverview);
  };
  React.useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const run = async (fn: () => PromiseLike<{ data?: any; error: { message: string } | null }>, okText: string) => {
    setBusy(true); setMsg(null);
    const { data, error } = await fn();
    setBusy(false);
    if (error) setMsg({ text: friendsErrorText(error.message), ok: false });
    else if (data && (data as any).status === 'expired') setMsg({ text: 'This challenge has expired.', ok: false });
    else setMsg({ text: okText, ok: true });
    setAttempt(null);
    await load();
    onChanged();
  };

  const activeFriends = friends.filter((f) => !f.paused);
  // Section stays hidden until the database migration for duels has been run.
  if (!ov) return null;

  const submitAttempt = (reps: number) => {
    if (!attempt) return;
    if (attempt.kind === 'send') {
      run(async () => createClient().rpc('send_duel', {
        p_friendship: sendTo, p_weight: weight, p_reps: reps, p_message: note.trim() === '' ? null : note.trim(),
      }), `Challenge sent with your result: ${reps} reps.`);
      setNote('');
    } else {
      const d = attempt.duel;
      run(async () => createClient().rpc('respond_duel', { p_id: d.id, p_accept: true, p_reps: reps }), `Result saved: ${reps} reps.`);
    }
  };

  return (
    <section className="px-5 pt-5">
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wide" style={SG}>Duels</h2>
      {msg && (
        <div className="mb-3 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: msg.ok ? C.xp : C.boss, color: C.text, backgroundColor: `${msg.ok ? C.xp : C.boss}12` }}>{msg.text}</div>
      )}

      {ov.incoming.length > 0 && (
        <div className="mb-3 flex flex-col gap-3">
          {ov.incoming.map((d) => (
            <div key={d.id} className="rounded-2xl border p-4" style={{ borderColor: C.boss, backgroundColor: `${C.boss}0F` }}>
              <p className="text-sm"><span className="font-bold">{d.from_username}</span> challenged you: <span className="font-bold">{d.exercise_name} {duelMinutes(d.duration_seconds)}</span></p>
              <p className="mt-1 text-xs" style={{ color: C.muted }}>Use {d.weight_kg} kg and do as many reps as you can. Their result: <span style={{ color: C.text, ...MO }}>{d.sender_reps} reps</span></p>
              {d.message && <p className="mt-2 text-sm italic">“{d.message}”</p>}
              <p className="mt-1 text-[11px]" style={{ color: C.muted }}>Answer within: {chDaysLeft(d.respond_by)}</p>
              <div className="mt-3 flex gap-2">
                <button disabled={busy} onClick={() => setAttempt({ kind: 'answer', duel: d })} className="flex-1 rounded-xl py-2.5 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Accept & start</button>
                <button disabled={busy} onClick={() => run(async () => createClient().rpc('respond_duel', { p_id: d.id, p_accept: false }), 'Challenge declined.')}
                  className="flex-1 rounded-xl border py-2.5 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Decline</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {ov.outgoing.length > 0 && (
        <div className="mb-3 flex flex-col gap-2">
          {ov.outgoing.map((d) => (
            <div key={d.id} className="rounded-xl border px-4 py-3" style={{ borderColor: C.border, backgroundColor: C.surface }}>
              <p className="text-sm">{d.exercise_name} {duelMinutes(d.duration_seconds)} ({d.weight_kg} kg) → <span className="font-bold">{d.to_username}</span></p>
              <p className="text-[11px]" style={{ color: C.muted }}>Your result: {d.sender_reps} reps · waiting for answer · {chDaysLeft(d.respond_by)}</p>
              <button disabled={busy} onClick={() => run(async () => createClient().rpc('revoke_duel', { p_id: d.id }), 'Challenge withdrawn.')}
                className="mt-2 rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: C.border, color: C.muted }}>Withdraw</button>
            </div>
          ))}
        </div>
      )}

      <div className="mb-3 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <p className="text-base font-bold" style={SG}>Biceps Curl 5 min</p>
        <p className="mt-1 text-xs" style={{ color: C.muted }}>Pick a weight, do as many curls as you can in 5 minutes and send your result. Your friend does the same weight and time. Self-reported, no XP.</p>
        <button disabled={busy || activeFriends.length === 0} onClick={() => { setSendTo(activeFriends[0]?.friendship_id ?? ''); setFormOpen(true); }}
          className="mt-3 rounded-lg px-3 py-1.5 text-xs font-bold" style={{ backgroundColor: activeFriends.length > 0 ? C.xp : C.border, color: activeFriends.length > 0 ? '#04140A' : C.muted, ...SG }}>
          Challenge a friend
        </button>
        {activeFriends.length === 0 && <p className="mt-2 text-[11px]" style={{ color: C.muted }}>Add a friend first.</p>}
      </div>

      {ov.recent.length > 0 && (
        <div className="flex flex-col gap-1">
          {ov.recent.map((r) => (
            <p key={r.id} className="text-xs" style={{ color: C.muted }}>
              {r.exercise_name} {duelMinutes(r.duration_seconds)} ({r.weight_kg} kg): you <span style={{ color: C.text, ...MO }}>{r.my_reps}</span> · {r.other_username} <span style={{ color: C.text, ...MO }}>{r.their_reps}</span> reps · {new Date(r.at).toLocaleDateString()}
            </p>
          ))}
        </div>
      )}

      {formOpen && (
        <SafeModalShell onBackdropClick={() => setFormOpen(false)}>
          <div className="w-full max-w-sm rounded-3xl border p-6" style={{ borderColor: C.border, backgroundColor: C.surface }}>
            <h2 className="text-lg font-bold" style={SG}>Biceps Curl 5 min</h2>
            <p className="mt-1 text-sm" style={{ color: C.muted }}>Choose the weight. You do the 5 minutes first, then your result is sent as the one to beat.</p>
            <label className="mt-4 block text-xs" style={{ color: C.muted }}>Friend</label>
            <select value={sendTo} onChange={(e) => setSendTo(e.target.value)} className="mt-1 w-full rounded-xl border bg-transparent px-3 py-2 text-sm" style={{ borderColor: C.border, color: C.text }}>
              {activeFriends.map((f) => <option key={f.friendship_id} value={f.friendship_id}>{f.username}</option>)}
            </select>
            <div className="mt-4 flex justify-center">
              <Stepper label="Weight" value={weight} onChange={(v) => setWeight(Math.min(100, v))} step={0.5} unit="kg" min={0.5} />
            </div>
            <label className="mt-3 block text-xs" style={{ color: C.muted }}>Short message (optional)</label>
            <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 140))} className="mt-1 w-full rounded-xl border bg-transparent px-3 py-2 text-sm outline-none" style={{ borderColor: C.border, color: C.text }} />
            <div className="mt-5 flex flex-col gap-2">
              <button disabled={!sendTo} onClick={() => { setFormOpen(false); setAttempt({ kind: 'send' }); }} className="rounded-2xl py-3 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Start my attempt</button>
              <button onClick={() => setFormOpen(false)} className="rounded-2xl border py-3 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Cancel</button>
            </div>
          </div>
        </SafeModalShell>
      )}

      {attempt && (
        <DuelTimerModal
          title={attempt.kind === 'send' ? 'Biceps Curl 5 min' : `${attempt.duel.exercise_name} ${duelMinutes(attempt.duel.duration_seconds)}`}
          weightKg={attempt.kind === 'send' ? weight : attempt.duel.weight_kg}
          seconds={attempt.kind === 'send' ? DUEL_SECONDS : attempt.duel.duration_seconds}
          busy={busy}
          onCancel={() => setAttempt(null)}
          onDone={submitAttempt}
        />
      )}
    </section>
  );
}

function FriendsScreen({ onStartChallenge }: { onStartChallenge: (slug: string, target: number) => Promise<boolean> }) {
  const [overview, setOverview] = useState<FriendsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [view, setView] = useState<'main' | 'settings'>('main');
  const [email, setEmail] = useState('');
  const [createdCode, setCreatedCode] = useState<{ code: string; expires_at: string } | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [preview, setPreview] = useState<{ code: string; sender_username: string; email_bound: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'end' | 'block' | 'disable'; friend?: FriendEntry } | null>(null);
  const [levelUp, setLevelUp] = useState<string | null>(null);
  const levelsRef = React.useRef<Record<string, number>>({});

  const load = async () => {
    setLoading(true);
    setLoadError(false);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('get_friends_overview');
    if (error || !data) {
      setOverview(null);
      setLoadError(true);
      setLoading(false);
      return;
    }
    const ov = data as FriendsOverview;
    for (const f of ov.friends) {
      const prev = levelsRef.current[f.friendship_id];
      if (prev !== undefined && f.friends_level > prev) { setLevelUp(`Level up! You and ${f.username} reached Friends Lv ${f.friends_level}.`); void playSound('levelUp'); }
      levelsRef.current[f.friendship_id] = f.friends_level;
    }
    setOverview(ov);
    setLoading(false);
  };

  React.useEffect(() => {
    load();
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      const c = url.searchParams.get('friend');
      if (c) {
        setCodeInput(c);
        url.searchParams.delete('friend');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        checkCode(c);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (fn: () => Promise<{ error: { message: string } | null }>, okText?: string) => {
    setBusy(true);
    setMessage(null);
    const { error } = await fn();
    setBusy(false);
    if (error) { setMessage({ text: friendsErrorText(error.message), ok: false }); return false; }
    if (okText) setMessage({ text: okText, ok: true });
    await load();
    return true;
  };

  const createInvite = async () => {
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('create_friend_invite', { p_email: email.trim() === '' ? null : email.trim() });
    setBusy(false);
    if (error || !data) { setMessage({ text: friendsErrorText(error?.message), ok: false }); return; }
    setCreatedCode({ code: data.code, expires_at: data.expires_at });
    setEmail('');
    await load();
  };

  const inviteMessage = (c: { code: string; expires_at: string }) =>
    `Train with me on WODXP! Open this link and log in: ${typeof window !== 'undefined' ? window.location.origin : ''}/?friend=${encodeURIComponent(c.code)}  If the link doesn't open the invite, go to the Friends tab, tap "${FRIENDS_TEXT.haveCode}" and enter this code: ${c.code} (valid until ${new Date(c.expires_at).toLocaleDateString()}).`;

  const shareCode = async () => {
    if (!createdCode) return;
    const text = inviteMessage(createdCode);
    try {
      const nav = typeof navigator !== 'undefined' ? navigator : null;
      if (!nav) return;
      if (typeof nav.share === 'function') { await nav.share({ text }); return; }
      await nav.clipboard.writeText(text);
      setMessage({ text: 'Invite text copied. Paste it into a message or email.', ok: true });
    } catch { /* share cancelled */ }
  };

  const checkCode = async (codeArg?: string) => {
    const code = codeArg ?? codeInput;
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('preview_friend_invite', { p_code: code });
    setBusy(false);
    if (error) { setMessage({ text: friendsErrorText(error.message), ok: false }); return; }
    if (!data || data.error) { setMessage({ text: friendsErrorText(data?.error ?? 'invalid_code'), ok: false }); return; }
    setPreview({ code, sender_username: data.sender_username, email_bound: data.email_bound });
  };

  const respond = async (accept: boolean) => {
    if (!preview) return;
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('respond_friend_invite', { p_code: preview.code, p_accept: accept });
    setBusy(false);
    if (error) { setMessage({ text: friendsErrorText(error.message), ok: false }); return; }
    if (data?.error) { setMessage({ text: friendsErrorText(data.error), ok: false }); setPreview(null); return; }
    setPreview(null);
    setCodeInput('');
    setMessage({ text: accept ? `Accepted. ${preview.sender_username} now needs to confirm before you become friends.` : 'Invite declined.', ok: accept });
    await load();
  };

  const confirmInvite = async (id: string, yes: boolean) => {
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('confirm_friend_invite', { p_id: id, p_confirm: yes });
    setBusy(false);
    if (error) { setMessage({ text: friendsErrorText(error.message), ok: false }); await load(); return; }
    if (data?.error) { setMessage({ text: friendsErrorText(data.error), ok: false }); await load(); return; }
    setMessage({ text: yes ? 'You’re now friends!' : 'Request rejected. They will only see “Not accepted”.', ok: yes });
    await load();
  };

  const saveSettings = async (patch: Partial<FriendSettingsData>) => {
    if (!overview) return;
    const s = { ...overview.settings, ...patch };
    const supabase = createClient();
    await run(async () => supabase.rpc('update_friend_settings', {
      p_share_last_workout: s.share_last_workout, p_allow_invites: s.allow_invites, p_allow_challenges: s.allow_challenges,
      p_notify_invites: s.notify_invites, p_notify_challenges: s.notify_challenges, p_notify_progress: s.notify_progress,
    }));
  };

  const doConfirm = async () => {
    if (!confirm) return;
    const supabase = createClient();
    const c = confirm;
    setConfirm(null);
    if (c.kind === 'end' && c.friend) await run(async () => supabase.rpc('end_friendship', { p_friendship: c.friend!.friendship_id }), 'Friendship ended.');
    if (c.kind === 'block' && c.friend) await run(async () => supabase.rpc('block_friend_user', { p_user: c.friend!.friend_id }), `${c.friend.username} is blocked.`);
    if (c.kind === 'disable') await run(async () => supabase.rpc('set_friends_enabled', { p_enabled: false }), 'Friends is switched off.');
  };

  const statusLabel = (s: string) => ({ pending: 'Waiting', awaiting_confirmation: 'Accepted, waiting for your confirmation', accepted: 'Friends', declined: 'Not accepted', rejected: 'Rejected by you', revoked: 'Cancelled', expired: 'Expired', not_accepted: 'Not accepted' } as Record<string, string>)[s] ?? s;

  if (loading && !overview) {
    return (
      <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
        <header className="px-5 pt-6 pb-4"><h1 className="text-2xl font-bold" style={SG}>{FRIENDS_TEXT.title}</h1></header>
        <p className="px-5 text-sm" style={{ color: C.muted }}>Loading...</p>
      </div>
    );
  }
  if (loadError || !overview) {
    return (
      <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
        <header className="px-5 pt-6 pb-4"><h1 className="text-2xl font-bold" style={SG}>{FRIENDS_TEXT.title}</h1></header>
        <div className="mx-5 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="text-sm" style={{ color: C.text }}>{FRIENDS_TEXT.loadError}</p>
          <button onClick={load} className="mt-3 rounded-xl px-4 py-2 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>{FRIENDS_TEXT.retry}</button>
        </div>
      </div>
    );
  }

  const confirmModal = confirm ? (
    <SafeModalShell onBackdropClick={() => setConfirm(null)}>
      <div className="w-full max-w-sm rounded-3xl border p-6 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
        <h2 className="text-lg font-bold" style={SG}>
          {confirm.kind === 'end' ? `End friendship with ${confirm.friend?.username}?` : confirm.kind === 'block' ? `Block ${confirm.friend?.username}?` : 'Switch off Friends?'}
        </h2>
        <p className="mt-2 text-sm" style={{ color: C.muted }}>
          {confirm.kind === 'end' && 'Your shared streak and Friends level are archived. Your own workouts and XP are not affected. Becoming friends again needs a new invite and starts at Friends Lv 1.'}
          {confirm.kind === 'block' && 'This ends the friendship and stops any new invites between you. Your own workouts and XP are not affected.'}
          {confirm.kind === 'disable' && 'Friends is paused for everyone. No one can see your Friends info or invite you. When you switch it back on, the shared streak restarts at 0 and your best streak and Friends level are kept.'}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <button onClick={doConfirm} className="rounded-2xl py-3 text-sm font-bold" style={{ backgroundColor: C.boss, color: '#1A0A00', ...SG }}>
            {confirm.kind === 'end' ? 'End friendship' : confirm.kind === 'block' ? 'Block' : 'Switch off'}
          </button>
          <button onClick={() => setConfirm(null)} className="rounded-2xl border py-3 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Cancel</button>
        </div>
      </div>
    </SafeModalShell>
  ) : null;

  const messageBox = message ? (
    <div className="mx-5 mt-3 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: message.ok ? C.xp : C.boss, color: C.text, backgroundColor: `${message.ok ? C.xp : C.boss}12` }}>
      {message.text}
    </div>
  ) : null;

  if (view === 'settings') {
    const s = overview.settings;
    return (
      <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
        <header className="flex items-center gap-3 px-5 pt-6 pb-2">
          <button onClick={() => setView('main')} aria-label="Back" className="rounded-full border p-2" style={{ borderColor: C.border }}><ArrowLeft size={18} /></button>
          <h1 className="text-2xl font-bold" style={SG}>Friends settings</h1>
        </header>
        {messageBox}
        <div className="mx-5 mt-4 rounded-2xl border px-4 divide-y" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <FriendToggleRow label="Show my latest workout" hint="Off: friends see “Workout info is not shared”." value={s.share_last_workout} disabled={busy || !overview.enabled} onChange={(v) => saveSettings({ share_last_workout: v })} />
          <FriendToggleRow label="Allow new friend invites" value={s.allow_invites} disabled={busy || !overview.enabled} onChange={(v) => saveSettings({ allow_invites: v })} />
          <FriendToggleRow label="Allow new challenges from friends" hint="Used when challenges arrive. Accepted challenges are not affected." value={s.allow_challenges} disabled={busy || !overview.enabled} onChange={(v) => saveSettings({ allow_challenges: v })} />
          <FriendToggleRow label="Notify: invites" value={s.notify_invites} disabled={busy || !overview.enabled} onChange={(v) => saveSettings({ notify_invites: v })} />
          <FriendToggleRow label="Notify: challenges" value={s.notify_challenges} disabled={busy || !overview.enabled} onChange={(v) => saveSettings({ notify_challenges: v })} />
          <FriendToggleRow label="Notify: shared progress" value={s.notify_progress} disabled={busy || !overview.enabled} onChange={(v) => saveSettings({ notify_progress: v })} />
        </div>

        <div className="mx-5 mt-4 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="text-sm font-bold" style={SG}>{overview.enabled ? 'Friends is on' : 'Friends is off'}</p>
          <p className="mt-1 text-xs" style={{ color: C.muted }}>Friends is optional. Switching it off never costs you individual XP or streak.</p>
          {overview.enabled ? (
            <button onClick={() => setConfirm({ kind: 'disable' })} disabled={busy} className="mt-3 w-full rounded-xl border py-2.5 text-sm font-bold" style={{ borderColor: C.boss, color: C.boss, ...SG }}>Switch off Friends</button>
          ) : (
            <button onClick={() => run(async () => createClient().rpc('set_friends_enabled', { p_enabled: true }), 'Friends is switched on.')} disabled={busy} className="mt-3 w-full rounded-xl py-2.5 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Switch on Friends</button>
          )}
        </div>

        <div className="mx-5 mt-4 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="text-sm font-bold" style={SG}>Blocked people</p>
          {overview.blocked.length === 0 ? (
            <p className="mt-1 text-xs" style={{ color: C.muted }}>No one is blocked.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {overview.blocked.map((b) => (
                <li key={b.user_id} className="flex items-center justify-between">
                  <span className="text-sm">{b.username}</span>
                  <button onClick={() => run(async () => createClient().rpc('unblock_friend_user', { p_user: b.user_id }), `${b.username} is unblocked.`)} disabled={busy} className="rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: C.border, color: C.muted }}>Unblock</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {confirmModal}
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24" style={{ backgroundColor: C.bg }}>
      <header className="flex items-center justify-between px-5 pt-6 pb-2">
        <h1 className="text-2xl font-bold" style={SG}>{FRIENDS_TEXT.title}</h1>
        <button onClick={() => setView('settings')} className="rounded-full border px-3 py-1.5 text-xs font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>Settings</button>
      </header>
      {messageBox}
      {levelUp && (
        <div className="mx-5 mt-3 flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-bold" style={{ borderColor: C.mobility, backgroundColor: `${C.mobility}15`, color: C.text, ...SG }}>
          <span>{levelUp}</span>
          <button onClick={() => setLevelUp(null)} aria-label="Dismiss" className="ml-3 text-xs" style={{ color: C.muted }}>OK</button>
        </div>
      )}

      {!overview.enabled ? (
        <div className="mx-5 mt-4 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
          <p className="text-sm" style={{ color: C.text }}>Friends is switched off. Your friends can’t see anything from you and you can’t see them.</p>
          <button onClick={() => run(async () => createClient().rpc('set_friends_enabled', { p_enabled: true }), 'Friends is switched on.')} disabled={busy} className="mt-3 rounded-xl px-4 py-2 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Switch on Friends</button>
        </div>
      ) : (
        <>
          {overview.pending_confirmations.length > 0 && (
            <section className="px-5 pt-4">
              <h2 className="mb-2 text-sm font-bold uppercase tracking-wide" style={{ color: C.boss, ...SG }}>Needs your confirmation</h2>
              <div className="flex flex-col gap-3">
                {overview.pending_confirmations.map((c) => (
                  <div key={c.id} className="rounded-2xl border p-4" style={{ borderColor: C.boss, backgroundColor: `${C.boss}0F` }}>
                    <p className="text-sm" style={{ color: C.text }}><span className="font-bold">{c.recipient_username}</span> accepted your invite. Is this the right person?</p>
                    <p className="mt-1 text-xs" style={{ color: C.muted }}>Nothing is shared until you say yes. Valid until {new Date(c.confirm_expires_at).toLocaleDateString()}.</p>
                    <div className="mt-3 flex gap-2">
                      <button onClick={() => confirmInvite(c.id, true)} disabled={busy} className="flex-1 rounded-xl py-2.5 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>Yes, right person</button>
                      <button onClick={() => confirmInvite(c.id, false)} disabled={busy} className="flex-1 rounded-xl border py-2.5 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>No</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="px-5 pt-4">
            {overview.friends.length === 0 ? (
              <div className="rounded-2xl border p-5 text-center" style={{ borderColor: C.border, backgroundColor: C.surface }}>
                <p className="text-base font-bold" style={SG}>{FRIENDS_TEXT.emptyTitle}</p>
                <p className="mt-1 text-sm" style={{ color: C.muted }}>{FRIENDS_TEXT.emptyBody}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {overview.friends.map((f) => (
                  <FriendCard key={f.friendship_id} friend={f} onEnd={() => setConfirm({ kind: 'end', friend: f })} onBlock={() => setConfirm({ kind: 'block', friend: f })} />
                ))}
              </div>
            )}
          </section>

          <ChallengesSection friends={overview.friends} onChanged={load} onStartChallenge={onStartChallenge} />

          <DuelsSection friends={overview.friends} onChanged={load} />

          <section className="px-5 pt-5">
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wide" style={SG}>Add a friend</h2>
            <div className="rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
              <label className="text-xs" style={{ color: C.muted }}>{FRIENDS_TEXT.emailLabel}</label>
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" placeholder="friend@example.com"
                className="mt-1 w-full rounded-xl border bg-transparent px-3 py-2 text-sm outline-none" style={{ borderColor: C.border, color: C.text }} />
              <p className="mt-1 text-[11px]" style={{ color: C.muted }}>{FRIENDS_TEXT.emailHelp}</p>
              <button onClick={createInvite} disabled={busy} className="mt-3 w-full rounded-xl py-2.5 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>{FRIENDS_TEXT.createInvite}</button>

              {createdCode && (
                <div className="mt-4 rounded-xl border p-3 text-center" style={{ borderColor: C.xp, backgroundColor: `${C.xp}0F` }}>
                  <p className="text-xs" style={{ color: C.muted }}>Send this code to your friend. It is shown only now.</p>
                  <p className="mt-1 text-xl font-bold tracking-widest" style={{ color: C.xp, ...MO }}>{createdCode.code}</p>
                  <p className="mt-1 text-[11px]" style={{ color: C.muted }}>Valid until {new Date(createdCode.expires_at).toLocaleDateString()}</p>
                  <button onClick={shareCode} className="mt-2 rounded-lg border px-4 py-1.5 text-xs font-bold" style={{ borderColor: C.border, color: C.text, ...SG }}>Share or copy invite text</button>
                </div>
              )}
            </div>

            <div className="mt-3 rounded-2xl border p-4" style={{ borderColor: C.border, backgroundColor: C.surface }}>
              <p className="text-sm font-bold" style={SG}>{FRIENDS_TEXT.haveCode}</p>
              {!preview ? (
                <>
                  <input value={codeInput} onChange={(e) => setCodeInput(e.target.value)} placeholder={FRIENDS_TEXT.codePlaceholder} autoCapitalize="characters"
                    className="mt-2 w-full rounded-xl border bg-transparent px-3 py-2 text-sm uppercase outline-none" style={{ borderColor: C.border, color: C.text, ...MO }} />
                  <button onClick={() => checkCode()} disabled={busy || codeInput.trim().length < 4} className="mt-2 w-full rounded-xl border py-2.5 text-sm font-bold" style={{ borderColor: C.border, color: C.text, opacity: codeInput.trim().length < 4 ? 0.5 : 1, ...SG }}>Check code</button>
                </>
              ) : (
                <div className="mt-2">
                  <p className="text-sm" style={{ color: C.text }}><span className="font-bold">{preview.sender_username}</span> wants to be your training friend.</p>
                  <p className="mt-2 text-xs" style={{ color: C.muted }}>{FRIENDS_TEXT.shareInfo}</p>
                  <div className="mt-3 flex gap-2">
                    <button onClick={() => respond(true)} disabled={busy} className="flex-1 rounded-xl py-2.5 text-sm font-bold" style={{ backgroundColor: C.xp, color: '#04140A', ...SG }}>{FRIENDS_TEXT.accept}</button>
                    <button onClick={() => respond(false)} disabled={busy} className="flex-1 rounded-xl border py-2.5 text-sm font-bold" style={{ borderColor: C.border, color: C.muted, ...SG }}>{FRIENDS_TEXT.decline}</button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {overview.sent_invites.length > 0 && (
            <section className="px-5 pt-5">
              <h2 className="mb-2 text-sm font-bold uppercase tracking-wide" style={SG}>Sent invites</h2>
              <ul className="flex flex-col gap-2">
                {overview.sent_invites.map((i) => (
                  <li key={i.id} className="flex items-center justify-between rounded-xl border px-4 py-3" style={{ borderColor: C.border, backgroundColor: C.surface }}>
                    <div>
                      <p className="text-sm" style={{ color: C.text }}>{i.invited_email ?? 'Open code'}</p>
                      <p className="text-[11px]" style={{ color: C.muted }}>{statusLabel(i.status)} · {new Date(i.created_at).toLocaleDateString()}</p>
                    </div>
                    {i.status === 'pending' && (
                      <button onClick={() => run(async () => createClient().rpc('revoke_friend_invite', { p_id: i.id }), 'Invite cancelled.')} disabled={busy} className="rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: C.border, color: C.muted }}>Cancel</button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {overview.received_invites.length > 0 && (
            <section className="px-5 pt-5">
              <h2 className="mb-2 text-sm font-bold uppercase tracking-wide" style={SG}>Invites you answered</h2>
              <ul className="flex flex-col gap-2">
                {overview.received_invites.map((r) => (
                  <li key={r.id} className="rounded-xl border px-4 py-3" style={{ borderColor: C.border, backgroundColor: C.surface }}>
                    <p className="text-sm" style={{ color: C.text }}>{r.sender_username}</p>
                    <p className="text-[11px]" style={{ color: C.muted }}>{r.status === 'awaiting_confirmation' ? `Waiting for ${r.sender_username} to confirm` : statusLabel(r.status)} · {new Date(r.responded_at).toLocaleDateString()}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {confirmModal}
    </div>
  );
}

// ─── App Shell ────────────────────────────────────────────────────────────────
type Tab = 'home' | 'exercises' | 'wodxp' | 'friends' | 'tests' | 'stats' | 'profile';
type Screen = 'tab' | 'generator' | 'safety' | 'workout' | 'complete' | 'challenge' | 'boss' | 'challenge-result' | 'boss-result' | 'wod-detail' | 'wod-result' | 'test';

/** Depth ranking per screen, used by PageTransition to infer forward vs
 *  back navigation direction without touching every setScreen() call site. */
const SCREEN_DEPTH: Record<string, number> = {
  tab: 0,
  generator: 1, challenge: 1, boss: 1, 'wod-detail': 1, test: 1,
  safety: 2, 'challenge-result': 2, 'boss-result': 2, 'wod-result': 2,
  workout: 3,
  complete: 4,
};

export default function AppClient({ user, stats: initialStats, exercises: initialExercises, specialExercises, unlockedSpecialKeys, challengeExercises, allTimeStats: initialAllTimeStats, levelChallenges, bossBattles, totalExerciseCount, classicWods, wodSummary: initialWodSummary, wodMedals }: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('home');
  const [screen, setScreen] = useState<Screen>('tab');
  const [sessionExercises, setSessionExercises] = useState<Exercise[]>([]);
  const [sessionPool, setSessionPool] = useState<Exercise[]>([]); // candidates for swapping a workout exercise
  const [sessionPreset, setSessionPreset] = useState<Record<string, { weight: number; reps: number; sets: number }> | undefined>(undefined);
  const [sessionDurationMinutes, setSessionDurationMinutes] = useState(20);
  const [sessionMixed, setSessionMixed] = useState(false);
  const [lastXP, setLastXP] = useState(0);
  const [sessionLevelUps, setSessionLevelUps] = useState<{ attribute: string; level: number }[]>([]);
  const [sessionStreakMessage, setSessionStreakMessage] = useState<string | null>(null);
  const [sessionNewlyUnlocked, setSessionNewlyUnlocked] = useState(0);
  const [sessionUnlockedChallenge, setSessionUnlockedChallenge] = useState<{ name: string; isBoss: boolean } | null>(null);
  const [xpCapped, setXpCapped] = useState(false);
  const [sessionCleared, setSessionCleared] = useState<ChallengeClear[]>([]);
  const [challengeXpEarned, setChallengeXpEarned] = useState(0);
  const [bossResult, setBossResult] = useState<{ passed: boolean; medal: string | null; xpReward: number } | null>(null);
  const [stats, setStats] = useState(initialStats);
  // Premium (access code) state. null = not loaded yet: treated as unlocked so nothing
  // flickers; the server enforces Premium on save either way.
  const [premium, setPremium] = useState<PremiumStatus | null>(null);
  const premiumLocked = premium !== null && !premium.active;
  const [showCodeModal, setShowCodeModal] = useState(false);
  // Onboarding (backlog 14): first start only (flag on the account). `=== null` so nothing shows
  // if the column does not exist yet; Profile → "How WODXP works" reopens it.
  const [showOnboarding, setShowOnboarding] = useState(stats.onboarding_seen_at === null);
  const closeOnboarding = () => {
    setShowOnboarding(false);
    if (stats.onboarding_seen_at === null) {
      createClient().rpc('mark_onboarding_seen').then(() => { setStats((s) => ({ ...s, onboarding_seen_at: new Date().toISOString() })); }, () => {});
    }
  };
  const [lockModalFeature, setLockModalFeature] = useState<string | null>(null);
  // Back from the Stripe checkout (the payment link redirects to /?premium=thanks).
  const [showThanks, setShowThanks] = useState(false);
  React.useEffect(() => installClickSounds(), []);
  React.useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('premium') === 'thanks') {
        params.delete('premium');
        const qs = params.toString();
        window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
        setShowThanks(true);
      }
    } catch { /* ignore */ }
  }, []);
  React.useEffect(() => {
    let cancelled = false;
    createClient().rpc('get_my_premium').then(({ data, error }) => {
      if (!cancelled && !error && data) setPremium(data as PremiumStatus);
    });
    return () => { cancelled = true; };
  }, []);
  // Came from a printed card (QR link): open the Access code box once, with the code filled in.
  const pendingCodeShown = React.useRef(false);
  React.useEffect(() => {
    if (premium === null || pendingCodeShown.current) return;
    if (premium.active) { clearPendingCode(); return; }
    if (readPendingCode()) { pendingCodeShown.current = true; setShowCodeModal(true); }
  }, [premium]);
  // The server said Premium is required (expired or never had it): lock the UI and explain.
  const handlePremiumRequired = () => {
    setPremium({ active: false, lifetime: false, premium_until: null });
    setScreen('tab');
    setLockModalFeature(tab === 'wodxp' ? 'WOD XP' : 'Fitness Tests');
  };
  // Exercises the user chose not to see again ("blocked"). Optimistic: the UI changes at once,
  // and is rolled back if saving fails.
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  React.useEffect(() => {
    let cancelled = false;
    createClient().from('user_blocked_exercises').select('exercise_id').limit(1000).then(({ data, error }) => {
      if (!cancelled && !error && data) setBlockedIds(new Set(data.map((r: { exercise_id: string }) => r.exercise_id)));
    });
    return () => { cancelled = true; };
  }, []);
  // Friends challenge → a ready-made workout with only the counting exercise (e.g. Burpee, 4 sets × 25 reps = 100).
  // Works even if the exercise is not unlocked yet by attribute level, so the challenge can always be tried.
  const startFriendChallenge = async (slug: string, target: number): Promise<boolean> => {
    const cfg = CHALLENGE_START[slug];
    if (!cfg) return false;
    let ex: Exercise | undefined = exercises.find((e) => cfg.exerciseIds.includes(e.id));
    if (!ex) {
      const { data, error } = await createClient().from('exercises').select('*').in('id', cfg.exerciseIds);
      if (error || !data || data.length === 0) return false;
      ex = [...(data as Exercise[])].sort((x, y) => x.unlock_level - y.unlock_level)[0];
    }
    const reps = cfg.repsPerSet;
    const sets = Math.max(1, Math.ceil(target / reps));
    setSessionPreset({ [ex.id]: { weight: 0, reps, sets } });
    setSessionExercises([ex]);
    setSessionMixed(false);
    setSessionPool([]);
    setSessionDurationMinutes(10);
    const skip = typeof window !== 'undefined' && window.localStorage.getItem('wodxp_skip_safety_notice') === '1';
    setScreen(skip ? 'workout' : 'safety');
    return true;
  };

  const toggleBlock = async (ex: Exercise) => {
    const wasBlocked = blockedIds.has(ex.id);
    const apply = (blocked: boolean) => setBlockedIds((prev) => { const n = new Set(prev); if (blocked) n.add(ex.id); else n.delete(ex.id); return n; });
    apply(!wasBlocked);
    const supabase = createClient();
    const { error } = wasBlocked
      ? await supabase.from('user_blocked_exercises').delete().eq('user_id', user.id).eq('exercise_id', ex.id)
      : await supabase.from('user_blocked_exercises').insert({ user_id: user.id, exercise_id: ex.id });
    if (error && !(error.code === '23505')) apply(wasBlocked); // 23505 = already blocked, fine
    // An exercise cannot be both blocked and starred: blocking removes the star.
    if (!wasBlocked && !error && starredIds.has(ex.id)) {
      setStarredIds((prev) => { const n = new Set(prev); n.delete(ex.id); return n; });
      await supabase.from('user_starred_exercises').delete().eq('user_id', user.id).eq('exercise_id', ex.id);
    }
  };
  // Starred exercises (unlocked at Quest level 4): picked more often in generated workouts.
  const starUnlocked = stats.level >= STAR_UNLOCK_LEVEL;
  const [starredIds, setStarredIds] = useState<Set<string>>(new Set());
  React.useEffect(() => {
    let cancelled = false;
    createClient().from('user_starred_exercises').select('exercise_id').limit(1000).then(({ data, error }) => {
      if (!cancelled && !error && data) setStarredIds(new Set(data.map((r: { exercise_id: string }) => r.exercise_id)));
    });
    return () => { cancelled = true; };
  }, []);
  // Favorite workouts (unlocked at Quest level 9): a saved list of exercises that can be started again.
  const favUnlocked = stats.level >= FAVORITE_UNLOCK_LEVEL;
  const [favorites, setFavorites] = useState<FavoriteWorkout[]>([]);
  const [lastWorkoutIds, setLastWorkoutIds] = useState<string[]>([]);
  React.useEffect(() => {
    let cancelled = false;
    createClient().from('user_favorite_workouts').select('id, name, exercise_ids, created_at').order('created_at', { ascending: false }).limit(20).then(({ data, error }) => {
      if (!cancelled && !error && data) setFavorites(data as FavoriteWorkout[]);
    });
    return () => { cancelled = true; };
  }, []);
  const saveFavorite = async (name: string): Promise<string | null> => {
    if (!favUnlocked || lastWorkoutIds.length === 0) return 'Nothing to save.';
    const { data, error } = await createClient().from('user_favorite_workouts').insert({ user_id: user.id, name, exercise_ids: lastWorkoutIds }).select('id, name, exercise_ids, created_at').single();
    if (error || !data) return error?.message?.includes('too_many_favorite_workouts') ? `You can have at most ${MAX_FAVORITES} favorites.` : 'Could not save. Try again.';
    setFavorites((prev) => [data as FavoriteWorkout, ...prev]);
    return null;
  };
  const deleteFavorite = async (id: string) => {
    const before = favorites;
    setFavorites((prev) => prev.filter((f) => f.id !== id));
    const { error } = await createClient().from('user_favorite_workouts').delete().eq('id', id).eq('user_id', user.id);
    if (error) setFavorites(before);
  };
  const startFavorite = (fav: FavoriteWorkout): boolean => {
    const byId = new Map(exercises.filter((e) => !blockedIds.has(e.id)).map((e) => [e.id, e]));
    const exs = fav.exercise_ids.map((id) => byId.get(id)).filter((e): e is Exercise => !!e);
    if (exs.length === 0) return false;
    const n = exs.length;
    setSessionPreset(undefined);
    setSessionExercises(exs);
    setSessionMixed(false);
    setSessionPool(exercises.filter((e) => !blockedIds.has(e.id)));
    setSessionDurationMinutes(n <= 3 ? 10 : n === 4 ? 20 : n === 5 ? 30 : 45);
    const skip = typeof window !== 'undefined' && window.localStorage.getItem('wodxp_skip_safety_notice') === '1';
    setScreen(skip ? 'workout' : 'safety');
    return true;
  };
  const toggleStar = async (ex: Exercise) => {
    if (!starUnlocked) return;
    const wasStarred = starredIds.has(ex.id);
    if (!wasStarred && starredIds.size >= MAX_STARRED) return;
    const apply = (starred: boolean) => setStarredIds((prev) => { const n = new Set(prev); if (starred) n.add(ex.id); else n.delete(ex.id); return n; });
    apply(!wasStarred);
    const supabase = createClient();
    // An exercise cannot be both blocked and starred: starring removes the block.
    if (!wasStarred && blockedIds.has(ex.id)) {
      setBlockedIds((prev) => { const n = new Set(prev); n.delete(ex.id); return n; });
      await supabase.from('user_blocked_exercises').delete().eq('user_id', user.id).eq('exercise_id', ex.id);
    }
    const { error } = wasStarred
      ? await supabase.from('user_starred_exercises').delete().eq('user_id', user.id).eq('exercise_id', ex.id)
      : await supabase.from('user_starred_exercises').insert({ user_id: user.id, exercise_id: ex.id });
    if (error && !(error.code === '23505')) apply(wasStarred); // 23505 = already starred, fine
  };
  const [allTimeStats, setAllTimeStats] = useState(initialAllTimeStats);
  // Seasonal 'Special' exercises (unlock_key set) join the list only once the player has unlocked them.
  const [unlockedKeys, setUnlockedKeys] = useState<string[]>(unlockedSpecialKeys);
  const [exercises, setExercises] = useState<Exercise[]>(() => [...initialExercises, ...specialExercises.filter((e) => e.unlock_key && unlockedSpecialKeys.includes(e.unlock_key))]);
  const [sessionSpecialUnlocked, setSessionSpecialUnlocked] = useState<string[]>([]);
  const lockedSpecial = specialExercises.filter((e) => !e.unlock_key || !unlockedKeys.includes(e.unlock_key));
  const unlockedSpecialCount = exercises.filter((e) => e.unlock_key).length;
  // Add-to-Home-Screen: hidden when already running as an installed app.
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [installCardDismissed, setInstallCardDismissed] = useState(true); // hidden until localStorage is read
  const installAvailable = !installed;
  const dismissInstallCard = () => {
    setInstallCardDismissed(true);
    try { localStorage.setItem('wodxp_install_dismissed', '1'); } catch { /* storage unavailable */ }
  };
  React.useEffect(() => {
    setInstalled(isStandaloneDisplay());
    try { setInstallCardDismissed(localStorage.getItem('wodxp_install_dismissed') === '1'); } catch { setInstallCardDismissed(false); }
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setInstallEvent(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);
  // Lookup list for challenge/boss/WOD screens: everything the user has unlocked
  // plus every movement those screens reference (their unlock follows total
  // level, not the per-category levels that cap `exercises`).
  const challengeLookup = React.useMemo(() => {
    const seen = new Set(exercises.map((e: Exercise) => e.id));
    return [...exercises, ...challengeExercises.filter((e: Exercise) => !seen.has(e.id))];
  }, [exercises, challengeExercises]);
  const [wodSummary, setWodSummary] = useState(initialWodSummary);
  const [wodMedalsState, setWodMedalsState] = useState(wodMedals);
  const [selectedWod, setSelectedWod] = useState<ClassicWod | null>(null);
  const [wodResult, setWodResult] = useState<{ medal: string | null; scoreValue: number } | null>(null);
  const [exerciseRecords, setExerciseRecords] = useState<Record<string, ExerciseRecord>>({});
  const [sessionSummary, setSessionSummary] = useState<SessionExerciseSummary[]>([]);

  // Times done + best weight/reps per exercise, derived from the user's own
  // completed workout_exercises rows (RLS limits the query to their sessions).
  const refreshExerciseRecords = async (): Promise<Record<string, ExerciseRecord>> => {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('workout_exercises')
      .select('exercise_id, weight, reps, sets, workout_sessions!inner(completed_at, status)')
      .eq('completed', true)
      .eq('workout_sessions.status', 'completed')
      .limit(5000);
    if (error || !data) return exerciseRecords;
    const rows = data.map((r: any) => {
      const sess = Array.isArray(r.workout_sessions) ? r.workout_sessions[0] : r.workout_sessions;
      return { exercise_id: r.exercise_id as string, weight: Number(r.weight) || 0, reps: Number(r.reps) || 0, sets: Math.max(1, Number(r.sets) || 1), completed_at: (sess?.completed_at as string) ?? '' };
    });
    const next = buildExerciseRecords(rows);
    setExerciseRecords(next);
    return next;
  };
  React.useEffect(() => { refreshExerciseRecords(); }, []);

  // Fitness tests: catalogue + the user's own results. If the tables don't
  // exist yet (SQL not run), the Tests tab simply shows "not available".
  const [fitnessTests, setFitnessTests] = useState<FitnessTest[]>([]);
  const [fitnessResults, setFitnessResults] = useState<FitnessTestResult[]>([]);
  const [testsAvailable, setTestsAvailable] = useState(true);
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [seenTests, setSeenTests] = useState<string[] | null>(null); // null until localStorage has been read
  const [retestDismissedAt, setRetestDismissedAt] = useState<number | null>(null);
  const seenKey = `wodxp_tests_seen_${user.id}`;
  const dismissKey = `wodxp_retest_dismissed_${user.id}`;

  const refreshFitnessTests = async () => {
    const supabase = createClient();
    const [t, r] = await Promise.all([
      supabase.from('fitness_tests').select('*').order('sort_order', { ascending: true }),
      supabase.from('fitness_test_results').select('*').order('created_at', { ascending: true }).limit(2000),
    ]);
    if (t.error || !t.data) { setTestsAvailable(false); return; }
    setTestsAvailable(true);
    setFitnessTests(t.data as FitnessTest[]);
    setFitnessResults(((r.data ?? []) as any[]).map((x) => ({ ...x, value: Number(x.value), weight_kg: x.weight_kg === null ? null : Number(x.weight_kg) })));
  };
  React.useEffect(() => { refreshFitnessTests(); }, []);
  React.useEffect(() => {
    let seen: string[] = [];
    try {
      const raw = window.localStorage.getItem(seenKey);
      if (raw) seen = JSON.parse(raw);
      const d = window.localStorage.getItem(dismissKey);
      if (d !== null) setRetestDismissedAt(Number(d));
    } catch { /* storage unavailable — notices just show again next visit */ }
    setSeenTests(Array.isArray(seen) ? seen : []);
  }, [seenKey, dismissKey]);

  const unlockedTests = fitnessTests.filter((t) => t.unlock_level <= stats.level);
  const newTests = seenTests === null ? [] : unlockedTests.filter((t) => !seenTests.includes(t.id));
  React.useEffect(() => {
    if (tab !== 'tests' || screen !== 'tab' || seenTests === null || newTests.length === 0) return;
    const merged = Array.from(new Set([...seenTests, ...unlockedTests.map((t) => t.id)]));
    setSeenTests(merged);
    try { window.localStorage.setItem(seenKey, JSON.stringify(merged)); } catch { /* ignore */ }
  }, [tab, screen, seenTests, newTests.length]);

  // Nudge to retest once enough workouts have passed since the last attempt.
  const retestCandidate = (() => {
    let best: { test: FitnessTest; since: number } | null = null;
    for (const t of unlockedTests) {
      const rs = fitnessResults.filter((r) => r.test_id === t.id);
      if (rs.length === 0) continue;
      const since = allTimeStats.totalWorkouts - rs[rs.length - 1].workouts_at_test;
      if (since >= RETEST_AFTER_WORKOUTS && (!best || since > best.since)) best = { test: t, since };
    }
    return best;
  })();
  const retestVisible = retestCandidate !== null && (retestDismissedAt === null || allTimeStats.totalWorkouts - retestDismissedAt >= 5);
  const testNotice: TestNotice | null = premiumLocked ? null : newTests.length > 0
    ? { kind: 'new', title: newTests.length === 1 ? `🔓 New fitness test: ${newTests[0].name}` : `🔓 ${newTests.length} new fitness tests unlocked`, body: 'Test yourself anytime — no XP, just your numbers.' }
    : retestVisible && retestCandidate
      ? { kind: 'retest', title: `Time to retest: ${retestCandidate.test.name}`, body: `${retestCandidate.since} workouts since your last test — beat your best!` }
      : null;
  const handleTestNotice = () => {
    if (testNotice?.kind === 'retest' && retestCandidate) { setSelectedTestId(retestCandidate.test.id); setScreen('test'); }
    else setTab('tests');
  };
  const dismissRetest = () => {
    setRetestDismissedAt(allTimeStats.totalWorkouts);
    try { window.localStorage.setItem(dismissKey, String(allTimeStats.totalWorkouts)); } catch { /* ignore */ }
  };

  React.useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('friend')) setTab('friends');
  }, []);

  const refreshWodSummary = async () => {
    const supabase = createClient();
    const { data } = await supabase.rpc('get_wod_summary', { p_user_id: user.id });
    const row = data?.[0];
    if (row) setWodSummary({ completed: row.completed ?? 0, gold: row.gold ?? 0, silver: row.silver ?? 0, bronze: row.bronze ?? 0 });

    const { data: medalRows } = await supabase.rpc('get_user_wod_medals', { p_user_id: user.id });
    if (medalRows) {
      setWodMedalsState(Object.fromEntries(medalRows.map((r: { wod_slot: number; medal: string }) => [r.wod_slot, r.medal])));
    }
  };

  const refreshStats = async () => {
    const supabase = createClient();
    const { data } = await supabase.from('user_stats').select('*').eq('user_id', user.id).single();
    if (data) setStats(data);
    return data;
  };

  // Rest-day "welcome back" bonus: after a 5+ day streak and a rest day, the
  // first app open pays +25 XP once per streak (decided and enforced server-side).
  const [restBonus, setRestBonus] = useState<{ xp: number; streak: number } | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc('claim_rest_bonus');
      if (cancelled || error || !data || !data.granted) return;
      setRestBonus({ xp: data.xp ?? 25, streak: data.streak ?? 5 });
      refreshStats();
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Monthly recap (backlog 13): first app open in a new month shows last
  // month's summary, once. The month is counted in the device's time zone.
  const [monthlyRecap, setMonthlyRecap] = useState<MonthlySummary | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      let tz = 'UTC';
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { /* keep UTC */ }
      const supabase = createClient();
      const { data, error } = await supabase.rpc('get_monthly_summary', { p_tz: tz });
      if (cancelled || error || !data) return;
      const s = data as MonthlySummary;
      if (!s.is_complete || s.already_seen) return;
      if (!s.has_data || buildRecapPages(s, false).length === 0) {
        // Nothing to show, but still mark the month so next month gets "level from".
        // The query builder only runs when awaited/then'd.
        supabase.rpc('mark_monthly_summary_seen', { p_month: s.month }).then(() => {}, () => {});
        return;
      }
      setMonthlyRecap(s);
    })();
    return () => { cancelled = true; };
  }, []);
  const closeMonthlyRecap = () => {
    if (monthlyRecap) createClient().rpc('mark_monthly_summary_seen', { p_month: monthlyRecap.month }).then(() => {}, () => {});
    setMonthlyRecap(null);
  };

  // Movements unlocked (the `exercises` list) are filtered server-side by
  // attribute level at page load — like All-Time Stats, they'd stay frozen
  // after a workout unless explicitly refetched. Returns how many NEW
  // exercises became available compared to the current list, so the caller
  // can show a "you unlocked new movements" popup when it's > 0.
  const refreshExercises = async (newMaxLevel: number, keys: string[] = unlockedKeys) => {
    const supabase = createClient();
    const { data } = await supabase
      .from('exercises')
      .select('*')
      .is('unlock_key', null)
      .lte('unlock_level', newMaxLevel)
      .order('unlock_level', { ascending: true });
    const newCount = data ? data.length - exercises.filter((e) => !e.unlock_key).length : 0;
    if (data) setExercises([...data, ...specialExercises.filter((e) => e.unlock_key && keys.includes(e.unlock_key))]);
    return Math.max(0, newCount);
  };

  // All-Time Stats (time trained, kg lifted, workouts completed) are only
  // fetched server-side on initial page load — without this, they'd stay
  // frozen at whatever they were when the page loaded, even after
  // finishing a new workout in the same session.
  const refreshAllTimeStats = async () => {
    const supabase = createClient();
    const { data } = await supabase.rpc('get_alltime_stats', { p_user_id: user.id });
    const row = data?.[0];
    if (row) {
      setAllTimeStats({
        totalWorkouts: row.total_workouts ?? 0,
        totalKg: row.total_kg ?? 0,
        totalSeconds: row.total_seconds ?? 0,
      });
    }
  };

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
  };

  const handleFinish = async (requestedXp: number, grantedXp: number, doneLogs: { exerciseId: string; weight: number; reps: number }[] = [], challenges: ChallengeClear[] = []) => {
    setSessionCleared(challenges);
    setLastWorkoutIds(doneLogs.map((d) => d.exerciseId));
    setLastXP(grantedXp);
    const previousRecords = exerciseRecords;
    setXpCapped(grantedXp < requestedXp);
    const supabase = createClient();
    // Seasonal Special exercises: finishing a workout inside a window (player's own date) unlocks them.
    // The server re-checks the date and that a workout was really completed; best effort, never blocks.
    let keys = unlockedKeys;
    const newlyUnlockedKeys: string[] = [];
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const localDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    for (const [key, cfg] of Object.entries(SPECIAL_UNLOCKS)) {
      if (keys.includes(key) || !cfg.inWindow(d.getMonth() + 1, d.getDate())) continue;
      try {
        const { data: claimed } = await supabase.rpc(cfg.rpc, { p_local_date: localDate });
        if (claimed === true) { keys = [...keys, key]; newlyUnlockedKeys.push(key); }
      } catch { /* ignore */ }
    }
    const specialJustUnlocked = newlyUnlockedKeys.length > 0;
    if (specialJustUnlocked) setUnlockedKeys(keys);
    setSessionSpecialUnlocked(newlyUnlockedKeys);
    const previousStats = stats;
    const { data } = await supabase.from('user_stats').select('*').eq('user_id', user.id).single();
    if (data) {
      setStats(data);
      const popups = detectSessionPopups(previousStats, data);
      setSessionLevelUps(popups.levelUps);
      setSessionStreakMessage(popups.streakMessage);

      // Detect a Level Challenge / Boss Battle transitioning from locked to
      // unlocked as a result of this workout's XP (separate from the
      // "new exercises unlocked" check below — this is about the Quest Lv
      // gated content, not the attribute-based exercise library).
      const previousProgress = getLevelProgress(previousStats, levelChallenges, bossBattles);
      const newProgress = getLevelProgress(data, levelChallenges, bossBattles);
      if (!previousProgress.isUnlocked && newProgress.isUnlocked) {
        if (newProgress.isBossPending && newProgress.boss) {
          setSessionUnlockedChallenge({ name: newProgress.boss.name, isBoss: true });
        } else if (newProgress.challenge) {
          setSessionUnlockedChallenge({ name: newProgress.challenge.name, isBoss: false });
        } else {
          setSessionUnlockedChallenge(null);
        }
      } else {
        setSessionUnlockedChallenge(null);
      }

      const newMaxLevel = Math.max(data.level_strength, data.level_mobility, data.level_conditioning);
      const newlyUnlocked = await refreshExercises(newMaxLevel, keys);
      setSessionNewlyUnlocked(newlyUnlocked);
    } else {
      if (specialJustUnlocked) setExercises((prev) => [...prev, ...specialExercises.filter((e) => e.unlock_key && keys.includes(e.unlock_key) && !prev.some((p) => p.id === e.id))]);
      setSessionLevelUps([]);
      setSessionStreakMessage(null);
      setSessionNewlyUnlocked(0);
      setSessionUnlockedChallenge(null);
    }
    await refreshAllTimeStats();
    const nextRecords = await refreshExerciseRecords();
    setSessionSummary(doneLogs.flatMap((l) => {
      const ex = sessionExercises.find((e) => e.id === l.exerciseId);
      const rec = nextRecords[l.exerciseId];
      if (!ex || !rec) return [];
      return [{ id: ex.id, name: ex.name, weight: l.weight, reps: l.reps, times: rec.times, best: recordBestLabel(rec), flag: personalBestFlag(previousRecords[l.exerciseId], l.weight, l.reps) }];
    }));
    setScreen('complete');
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'home', label: 'Home' },
    { key: 'exercises', label: 'Exercises' },
    { key: 'wodxp', label: 'WOD XP' },
    { key: 'tests', label: 'Fitness' },
    { key: 'stats', label: 'Stats' },
    { key: 'profile', label: 'Profile' },
  ];

  const GlobalStyle = () => <style>{neonIconStyles}{illustrationStyles}</style>;

  if (screen === 'challenge') {
    const progress = getLevelProgress(stats, levelChallenges, bossBattles);
    if (!progress.challenge) { setScreen('tab'); return null; }
    return (
      <>
        <GlobalStyle />
        <PageTransition screenKey={screen}>
          <LevelChallengeScreen challenge={progress.challenge} exercises={challengeLookup} userId={user.id} onBack={() => setScreen('tab')}
            onComplete={async (xp) => { setChallengeXpEarned(xp); await refreshStats(); setScreen('challenge-result'); }}
            onFail={() => setScreen('tab')} />
        </PageTransition>
      </>
    );
  }
  if (screen === 'challenge-result') return (
    <>
      <GlobalStyle />
      <PageTransition screenKey={screen}>
        <ChallengeResultScreen xpEarned={challengeXpEarned} onHome={() => { setScreen('tab'); setTab('home'); }} />
      </PageTransition>
    </>
  );
  if (screen === 'boss') {
    const progress = getLevelProgress(stats, levelChallenges, bossBattles);
    if (!progress.boss) { setScreen('tab'); return null; }
    return (
      <>
        <GlobalStyle />
        <PageTransition screenKey={screen}>
          <BossBattleScreen boss={progress.boss} exercises={challengeLookup} userId={user.id} onBack={() => setScreen('tab')}
            onComplete={async (result) => { setBossResult(result); await refreshStats(); setScreen('boss-result'); }} />
        </PageTransition>
      </>
    );
  }
  if (screen === 'boss-result' && bossResult) {
    const progress = getLevelProgress(stats, levelChallenges, bossBattles);
    return (
      <>
        <GlobalStyle />
        <PageTransition screenKey={screen}>
          <BossResultScreen result={bossResult} bossName={progress.boss?.name ?? bossBattles.find((b) => b.level === stats.level)?.name ?? 'Boss'} onHome={() => { setScreen('tab'); setTab('home'); }} />
        </PageTransition>
      </>
    );
  }
  if (screen === 'wod-detail' && selectedWod) return (
    <>
      <GlobalStyle />
      <PageTransition screenKey={screen}>
        <WodDetailScreen wod={selectedWod} exercises={challengeLookup} userId={user.id} onBack={() => setScreen('tab')}
          onComplete={async (result) => { setWodResult(result); await refreshWodSummary(); setScreen('wod-result'); }}
          onPremiumRequired={handlePremiumRequired} />
      </PageTransition>
    </>
  );
  if (screen === 'wod-result' && wodResult && selectedWod) return (
    <>
      <GlobalStyle />
      <PageTransition screenKey={screen}>
        <WodResultScreen result={wodResult} wod={selectedWod} onHome={() => { setScreen('tab'); setTab('wodxp'); }} />
      </PageTransition>
    </>
  );
  if (screen === 'generator') return (
    <>
      <GlobalStyle />
      <PageTransition screenKey={screen}>
        <GeneratorScreen exercises={exercises.filter((e) => !blockedIds.has(e.id))} totalExerciseCount={totalExerciseCount + unlockedSpecialCount} records={exerciseRecords} userId={user.id} starredIds={starUnlocked ? starredIds : new Set<string>()} favorites={favorites} favUnlocked={favUnlocked} onStartFavorite={startFavorite} onDeleteFavorite={deleteFavorite} onBack={() => setScreen('tab')}
          onStart={(exs, durationMinutes, pool, mixed) => {
            setSessionPreset(undefined);
            setSessionExercises(exs);
            setSessionMixed(mixed);
            setSessionPool(pool);
            setSessionDurationMinutes(durationMinutes);
            const skip = typeof window !== 'undefined' && window.localStorage.getItem('wodxp_skip_safety_notice') === '1';
            setScreen(skip ? 'workout' : 'safety');
          }} />
      </PageTransition>
    </>
  );
  if (screen === 'safety') return (
    <>
      <GlobalStyle />
      <PageTransition screenKey={screen}>
        <SafetyNoticeScreen onBack={() => setScreen('generator')} onContinue={() => setScreen('workout')} />
      </PageTransition>
    </>
  );
  if (screen === 'workout') return (
    <>
      <GlobalStyle />
      <PageTransition screenKey={screen}>
        <WorkoutScreen key={sessionPreset ? 'challenge' : 'regular'} exercises={sessionExercises} presetLogs={sessionPreset} pool={sessionPool} userId={user.id} durationMinutes={sessionDurationMinutes} mixed={sessionMixed} records={exerciseRecords}
          blockedIds={blockedIds} onToggleBlock={toggleBlock} starredIds={starredIds} onToggleStar={toggleStar} starLocked={!starUnlocked}
          onBack={() => setScreen('tab')} onFinish={handleFinish} />
      </PageTransition>
    </>
  );
  if (screen === 'test') {
    const test = fitnessTests.find((t) => t.id === selectedTestId);
    if (!test) { setScreen('tab'); return null; }
    return (
      <>
        <GlobalStyle />
        <PageTransition screenKey={screen}>
          <FitnessTestScreen test={test} results={fitnessResults.filter((r) => r.test_id === test.id)} totalWorkouts={allTimeStats.totalWorkouts} userId={user.id}
            onBack={() => setScreen('tab')} onSaved={refreshFitnessTests} onPremiumRequired={handlePremiumRequired} />
        </PageTransition>
      </>
    );
  }
  if (screen === 'complete') return (
    <>
      <GlobalStyle />
      <PageTransition screenKey={screen}>
        <CompleteScreen xpEarned={lastXP} exerciseSummary={sessionSummary} levelUps={sessionLevelUps} streakMessage={sessionStreakMessage} newlyUnlocked={sessionNewlyUnlocked} specialUnlocked={sessionSpecialUnlocked} unlockedChallenge={sessionUnlockedChallenge} xpCapped={xpCapped} clearedChallenges={sessionCleared} favorite={{ unlocked: favUnlocked, count: favorites.length, canSave: lastWorkoutIds.length > 0, onSave: saveFavorite }} onHome={() => { setScreen('tab'); setTab('home'); }} />
      </PageTransition>
    </>
  );

  let content: React.ReactNode = null;
  if (tab === 'home') content = (
    <HomeScreen
      user={user} stats={stats} onGenerate={() => setScreen('generator')}
      onChallenge={() => setScreen('challenge')} onBoss={() => setScreen('boss')}
      levelChallenges={levelChallenges} bossBattles={bossBattles}
      unlockedCount={exercises.length} totalCount={totalExerciseCount + unlockedSpecialCount}
      testNotice={testNotice} onTestNotice={handleTestNotice} onDismissTestNotice={dismissRetest} onFriends={() => setTab('friends')}
      installCard={installAvailable && !installCardDismissed ? { onOpen: () => setShowInstallGuide(true), onDismiss: dismissInstallCard } : null}
    />
  );
  else if (tab === 'wodxp') content = <WodXpScreen stats={stats} classicWods={classicWods} summary={wodSummary} wodMedals={wodMedalsState} onOpenWod={(wod) => { setSelectedWod(wod); setScreen('wod-detail'); }}
    premiumLocked={premiumLocked} onLockedTap={() => setLockModalFeature('WOD XP')} onEnterCode={() => setShowCodeModal(true)} />;
  else if (tab === 'friends') content = (
    <>
      <div className="px-5 pt-5">
        <button onClick={() => setTab('home')} className="flex items-center gap-1.5 text-xs font-bold" style={{ color: C.muted, ...SG }}><ArrowLeft size={14} /> Home</button>
      </div>
      <FriendsScreen onStartChallenge={startFriendChallenge} />
    </>
  );
  else if (tab === 'tests') content = <TestsScreen tests={fitnessTests} results={fitnessResults} level={stats.level} available={testsAvailable} newIds={newTests.map((t) => t.id)}
    onOpen={(t) => { setSelectedTestId(t.id); setScreen('test'); }}
    premiumLocked={premiumLocked} onLockedTap={() => setLockModalFeature('Fitness Tests')} onEnterCode={() => setShowCodeModal(true)} />;
  else if (tab === 'exercises') content = <ExercisesScreen exercises={exercises} lockedSpecial={lockedSpecial} blockedIds={blockedIds} onToggleBlock={toggleBlock} starredIds={starredIds} onToggleStar={toggleStar} starLocked={!starUnlocked} />;
  else if (tab === 'stats') content = <StatsScreen stats={stats} records={exerciseRecords} exercises={exercises} starredIds={starredIds} premiumLocked={premiumLocked} onLocked={() => setLockModalFeature('Progress history')} />;
  else if (tab === 'profile') content = <ProfileMenu onPremiumChange={setPremium} userId={user.id} username={user.username} level={stats.level} onLogout={handleLogout} onPrivacy={() => router.push('/privacy')} onTerms={() => router.push('/terms')} onInstall={() => setShowInstallGuide(true)} onShowIntro={() => setShowOnboarding(true)} installed={installed} allTimeStats={allTimeStats} />;

  return (
    <div style={{ backgroundColor: C.bg }}>
      <GlobalStyle />
      <PageTransition screenKey={tab}>
        {content}
      </PageTransition>
      <nav className="fixed bottom-0 left-0 right-0 flex items-center justify-around border-t px-2 py-3" style={{ backgroundColor: C.surface, borderColor: C.border }}>
        {tabs.map((t) => {
          const activeColor = t.key === 'wodxp' ? C.conditioning : C.xp;
          return (
            <button key={t.key} onClick={() => setTab(t.key)} className="flex flex-col items-center gap-1 px-3 py-1" style={{ color: tab === t.key ? activeColor : C.muted }}>
              <div className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tab === t.key ? activeColor : 'transparent', boxShadow: tab === t.key ? `0 0 6px ${activeColor}` : 'none' }} />
              <span className="relative text-[10px] font-medium uppercase tracking-wide">
                {t.label}
                {t.key === 'tests' && !premiumLocked && newTests.length > 0 && tab !== 'tests' && (
                  <span className="absolute -right-2 -top-1 h-2 w-2 rounded-full" style={{ backgroundColor: C.boss }} />
                )}
              </span>
            </button>
          );
        })}
      </nav>
      {lockModalFeature && !showCodeModal && (
        <PremiumLockModal feature={lockModalFeature} onClose={() => setLockModalFeature(null)} onEnterCode={() => { setLockModalFeature(null); setShowCodeModal(true); }} />
      )}
      {showOnboarding && <OnboardingModal onClose={closeOnboarding} />}
      {showCodeModal && !showOnboarding && <AccessCodeModal status={premium} onClose={() => setShowCodeModal(false)} onRedeemed={(p) => setPremium(p)} />}
      {showThanks && <PremiumThanksModal onClose={() => setShowThanks(false)} onActive={(p) => setPremium(p)} />}
      {restBonus && !showOnboarding && <RestBonusModal xp={restBonus.xp} streak={restBonus.streak} onClose={() => setRestBonus(null)} />}
      {monthlyRecap && !restBonus && !showOnboarding && (
        <MonthlyRecapModal summary={monthlyRecap} username={user.username} premiumLocked={premiumLocked} onClose={closeMonthlyRecap} />
      )}
      {showInstallGuide && (
        <InstallGuideModal installEvent={installEvent} onClose={() => setShowInstallGuide(false)} onInstalled={() => { setInstalled(true); setInstallEvent(null); }} />
      )}
    </div>
  );
}
