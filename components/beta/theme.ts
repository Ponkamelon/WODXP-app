// WODXP Beta colors: pink, yellow and purple (the game uses lime, orange and blue).
export const B = {
  bg: '#14081F',
  surface: '#1F1033',
  surface2: '#2A1647',
  border: '#4A2C73',
  text: '#F7EEFF',
  muted: '#B39ACB',
  pink: '#FF4FA3',
  yellow: '#FFD23F',
  purple: '#9B5CFF',
} as const;

export const SG = { fontFamily: "'Oswald', sans-serif" } as const;
export const MO = { fontFamily: "'JetBrains Mono', monospace" } as const;

export type BetaEquipment = 'kettlebell' | 'dumbbell' | 'bodyweight';
export const EQUIPMENT_COLOR: Record<BetaEquipment, string> = {
  bodyweight: B.purple,
  kettlebell: B.yellow,
  dumbbell: B.pink,
};
export const EQUIPMENT_LABEL: Record<BetaEquipment, string> = {
  bodyweight: 'Bodyweight',
  kettlebell: 'Kettlebell',
  dumbbell: 'Dumbbell',
};

export const MUSCLES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'chest', label: 'Chest' },
  { id: 'back', label: 'Back' },
  { id: 'shoulders', label: 'Shoulders' },
  { id: 'biceps', label: 'Biceps' },
  { id: 'triceps', label: 'Triceps' },
  { id: 'forearms', label: 'Forearms' },
  { id: 'core', label: 'Core' },
  { id: 'glutes', label: 'Glutes' },
  { id: 'quads', label: 'Quads' },
  { id: 'hamstrings', label: 'Hamstrings' },
  { id: 'calves', label: 'Calves' },
  { id: 'full_body', label: 'Full body' },
  { id: 'cardio', label: 'Cardio' },
  { id: 'mobility', label: 'Mobility' },
];
export const MUSCLE_LABEL: Record<string, string> = Object.fromEntries(MUSCLES.map((m) => [m.id, m.label]));
