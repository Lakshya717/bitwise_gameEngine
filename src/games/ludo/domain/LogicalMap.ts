/**
 * Logical 4×52 Ludo map — matches the mental-model grid.
 */

export const TRACK_LENGTH = 52;
export const HOME_LENGTH = 5;
export const TOKENS_PER_PLAYER = 4;
export const MAX_CONSECUTIVE_SIXES = 3;

export type LudoColor = 'red' | 'green' | 'yellow' | 'blue';

export const LUDO_COLORS: readonly LudoColor[] = [
  'red',
  'green',
  'yellow',
  'blue',
] as const;

export const COLOR_ROW: Record<LudoColor, number> = {
  red: 0,
  green: 1,
  yellow: 2,
  blue: 3,
};

/** Black exit tiles — one before each color's start. */
export const EXIT_INDEX: Record<LudoColor, number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

/** Dark shaded start tiles (also safe). */
export const START_INDEX: Record<LudoColor, number> = {
  red: 1,
  green: 14,
  yellow: 27,
  blue: 40,
};

/** Purple star safe spots (all rows). */
export const STAR_INDICES: readonly number[] = [9, 22, 35, 48];

export function isStarIndex(index: number): boolean {
  return STAR_INDICES.includes(index);
}

export function isStartIndex(index: number): boolean {
  return Object.values(START_INDEX).includes(index);
}

/** Safe if star or any color's start tile. */
export function isSafeTrackIndex(index: number): boolean {
  return isStarIndex(index) || isStartIndex(index);
}

export function colorFromRow(row: number): LudoColor {
  const color = LUDO_COLORS[row];
  if (!color) {
    throw new Error(`Invalid row: ${row}`);
  }
  return color;
}

/**
 * Last track cell before entering home stretch for a color.
 * Red: 51 (then next step enters home via exit gateway at 0).
 */
export function lastTrackIndexBeforeHome(color: LudoColor): number {
  return (EXIT_INDEX[color] - 1 + TRACK_LENGTH) % TRACK_LENGTH;
}

/**
 * Steps forward along the track from `from` to `to` (exclusive of wrapping logic helpers).
 */
export function trackDistance(from: number, to: number): number {
  return (to - from + TRACK_LENGTH) % TRACK_LENGTH;
}
