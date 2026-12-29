import type { BetaEquipment } from './theme';

// Preferences live only on this device (localStorage). Nothing about them is sent to the server.
export interface BetaPrefs { name: string; count: number; equipment: BetaEquipment[]; weightKg: number | null }

export const DEFAULT_PREFS: BetaPrefs = { name: '', count: 6, equipment: [], weightKg: null };
const KEY = 'wodxp_beta_prefs_v1';
const EQUIPMENT: BetaEquipment[] = ['dumbbell', 'kettlebell', 'bodyweight'];

export function loadPrefs(): BetaPrefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<BetaPrefs>;
    const count = typeof parsed.count === 'number' && [4, 6, 8].includes(parsed.count) ? parsed.count : DEFAULT_PREFS.count;
    const equipment = Array.isArray(parsed.equipment)
      ? parsed.equipment.filter((e): e is BetaEquipment => EQUIPMENT.includes(e as BetaEquipment))
      : [];
    const name = typeof parsed.name === 'string' ? parsed.name.slice(0, 20) : '';
    const w = typeof parsed.weightKg === 'number' && parsed.weightKg >= 25 && parsed.weightKg <= 250 ? Math.round(parsed.weightKg * 10) / 10 : null;
    return { name, count, equipment, weightKg: w };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: BetaPrefs): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode: ignore */ }
}
