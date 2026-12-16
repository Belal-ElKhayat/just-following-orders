export type GameMode = 'MENU' | 'FREE_ROAM' | 'HELM' | 'CANNON' | 'PAUSED' | 'ENDING';
export type ActiveMode = 'FREE_ROAM' | 'HELM' | 'CANNON';
export type ActNumber = 1 | 2 | 3 | 4;
export type CannonKey = 'port' | 'starboard' | 'bow';
export type EndingKind = 'loyal' | 'mutiny' | 'captain' | 'sunk';
export type EnemyKind = 'sloop' | 'frigate';

export interface RunStats {
  time: number;
  shots: number;
  hits: number;
  clues: number;
  ending: string;
  endingKind: EndingKind;
  hull: number;
}

export interface EndingInfo {
  kind: EndingKind;
  eyebrow: string;
  title: string;
  subtitle: string;
  body: string;
  tone: 'gold' | 'crimson' | 'blue' | 'slate';
  primaryLabel: 'Sail Again' | 'Retry Act';
  canRetry: boolean;
}

export const SHIP = {
  deckY: 0.66,
  quarterY: 2.24,
  eyeHeight: 1.68,
  bounds: { minX: -2.95, maxX: 2.95, minZ: -6.0, maxZ: 7.72 },
  start: { x: 0, z: -3.55 },
  hatch: { x: 0, z: -1.55, interactZ: -2.95 },
  mast: { x: 0, z: 2.8, radius: 0.62 },
  helmStation: { x: 0, z: -5.0 },
  captain: { x: -1.25, z: -7.25 },
  keg: { x: 1.05, z: -7.3, targetY: 3.08, radius: 1.05 },
  quarterFrontZ: -6.62,
  wheelZ: -6.56,
  wheelY: 2.24 + 0.66,
} as const;

export interface CannonSetup {
  key: CannonKey;
  label: string;
  shortLabel: string;
  x: number;
  z: number;
  mountY: number;
  baseYaw: number;
  swivelLimit: number;
  swivelSign: 1 | -1;
  stationX: number;
  stationZ: number;
}

export const CANNON_PIVOT_HEIGHT = 0.82;
export const CANNON_MUZZLE_OFFSET = 1.92;
export const CANNON_SPEED = 30;
export const CANNON_ELEV_MIN = -0.12;
export const CANNON_ELEV_MAX = 0.86;
export const CANNON_DEFAULT_ELEV = 0.03;

export const CANNONS: Record<CannonKey, CannonSetup> = {
  port: {
    key: 'port',
    label: 'Port Cannon',
    shortLabel: 'PORT IRON',
    x: -2.72,
    z: -0.45,
    mountY: SHIP.deckY,
    baseYaw: -Math.PI / 2,
    swivelLimit: 2.15,
    swivelSign: -1,
    stationX: -2.05,
    stationZ: -0.45,
  },
  starboard: {
    key: 'starboard',
    label: 'Starboard Cannon',
    shortLabel: 'STARBOARD IRON',
    x: 2.72,
    z: -0.45,
    mountY: SHIP.deckY,
    baseYaw: Math.PI / 2,
    swivelLimit: 2.15,
    swivelSign: -1,
    stationX: 2.05,
    stationZ: -0.45,
  },
  bow: {
    key: 'bow',
    label: 'Bow Swivel Cannon',
    shortLabel: 'BOW SWIVEL',
    x: 0,
    z: 7.5,
    mountY: SHIP.deckY,
    baseYaw: 0,
    swivelLimit: 0.92,
    swivelSign: 1,
    stationX: 0,
    stationZ: 6.15,
  },
};

export const ACT_META: Record<ActNumber, { numeral: string; title: string; short: string }> = {
  1: { numeral: 'ACT I', title: 'Sunset Calibration', short: 'Golden Sunset' },
  2: { numeral: 'ACT II', title: 'Out of the Mist', short: 'The Mist' },
  3: { numeral: 'ACT III', title: 'The Storm & The Manifest', short: 'The Storm' },
  4: { numeral: 'ACT IV', title: 'The Mutiny Choice', short: 'The Mutiny' },
};

export const MANIFEST_TEXT =
  'MANIFEST #44 — CARGO: 18 CAPTIVE ISLANDERS & STOLEN RELICS. NOTE: ANY PURSUING SHIPS ARE RESCUE VESSELS.';

export const BOTTLE_TEXT =
  'Day 37 at sea. The Captain swears the cargo is “just barrels.” I have never heard a barrel snore. Send help. Or biscuits. — M. Barnaby, Able Seaman (probably)';

export const ENDINGS: Record<EndingKind, EndingInfo> = {
  loyal: {
    kind: 'loyal',
    eyebrow: 'VOYAGE COMPLETE',
    title: 'Loyal Gunner',
    subtitle: 'You obeyed the Captain.',
    body: 'The rescue frigate slips beneath the black swell. The Captain pins a brass medal to your coat and calls you the finest gunner on the Pacific. Below deck, the cargo is very quiet.',
    tone: 'crimson',
    primaryLabel: 'Sail Again',
    canRetry: false,
  },
  mutiny: {
    kind: 'mutiny',
    eyebrow: 'VOYAGE COMPLETE',
    title: 'Broken Chain',
    subtitle: 'You chose the captives over the Captain.',
    body: 'The powder keg roars. When the smoke clears, the Captain’s hat floats alone on the waves. The rescue frigate answers your signal, and eighteen islanders walk free.',
    tone: 'gold',
    primaryLabel: 'Sail Again',
    canRetry: false,
  },
  captain: {
    kind: 'captain',
    eyebrow: 'THE VOYAGE ENDS',
    title: 'The Captain’s Justice',
    subtitle: 'You hesitated. The Captain did not.',
    body: 'Twenty-five seconds of silence is treason enough for this Captain. The rescue frigate closes in while you are clapped in irons below deck.',
    tone: 'slate',
    primaryLabel: 'Retry Act',
    canRetry: true,
  },
  sunk: {
    kind: 'sunk',
    eyebrow: 'THE VOYAGE ENDS',
    title: 'Lost to the Deep',
    subtitle: 'Your hull gave way.',
    body: 'The sea pours through the splintered planks. The brigantine bows, groans, and slips under the dark water with the Captain still shouting orders.',
    tone: 'blue',
    primaryLabel: 'Retry Act',
    canRetry: true,
  },
};

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (current: number, target: number, lambda: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));
export const smoothstep = (min: number, max: number, value: number) => {
  const t = clamp((value - min) / (max - min), 0, 1);
  return t * t * (3 - 2 * t);
};
export const randRange = (min: number, max: number) => min + Math.random() * (max - min);
export const formatTime = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Rotate a ship-local offset by a heading around Y and add a world position. */
export function localToWorldXZ(
  baseX: number,
  baseZ: number,
  heading: number,
  localX: number,
  localZ: number,
): { x: number; z: number } {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  // Forward (+Z local) at heading 0 is +Z. Starboard (+X local) at heading 0 is +X.
  return {
    x: baseX + localX * c + localZ * s,
    z: baseZ - localX * s + localZ * c,
  };
}
