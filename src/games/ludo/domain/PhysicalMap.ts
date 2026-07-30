/**
 * Physical 15×15 classic Indian Ludo board — pure coordinate projection of the
 * logical 4×52 model in LogicalMap.ts.
 *
 * This module is presentation-free: it deals only in abstract board cells
 * (row/col, possibly fractional for token anchor points). Pixels, sizing,
 * themes, and DOM belong to consumer GUIs.
 *
 * Layout (row 0 = top):
 * - Yards: red top-left, green top-right, yellow bottom-right, blue bottom-left
 *   (matches canonical turn order red → green → yellow → blue, clockwise).
 * - The 52-cell track runs clockwise around the central cross.
 * - Each color's home column (5 cells) leads from its exit gateway to the
 *   3×3 center.
 */

import {
  HOME_LENGTH,
  TRACK_LENGTH,
  lastTrackIndexBeforeHome,
  trackDistance,
  type LudoColor,
} from './LogicalMap.js';
import type { TokenPos } from './Token.js';

export const PHYSICAL_BOARD_SIZE = 15;

/** Abstract board cell. Fractional values are valid for anchor points. */
export interface BoardCell {
  readonly row: number;
  readonly col: number;
}

export interface YardBounds {
  readonly top: number;
  readonly left: number;
  readonly size: number;
}

/** 6×6 corner yards. */
export const YARD_BOUNDS: Record<LudoColor, YardBounds> = {
  red: { top: 0, left: 0, size: 6 },
  green: { top: 0, left: 9, size: 6 },
  yellow: { top: 9, left: 9, size: 6 },
  blue: { top: 9, left: 0, size: 6 },
};

/** Central 3×3 finish area. */
export const CENTER_BOUNDS = { top: 6, left: 6, size: 3 } as const;

function buildTrackPath(): readonly BoardCell[] {
  const cells: BoardCell[] = [];
  const push = (row: number, col: number): void => {
    cells.push({ row, col });
  };

  push(6, 0); // 0: red exit gateway
  for (let c = 1; c <= 5; c++) push(6, c); // 1..5 (1 = red start)
  for (let r = 5; r >= 0; r--) push(r, 6); // 6..11 up the top-left arm edge
  push(0, 7); // 12: green turns home from here
  for (let r = 0; r <= 5; r++) push(r, 8); // 13..18 (13 = green exit, 14 = green start)
  for (let c = 9; c <= 14; c++) push(6, c); // 19..24 across the top-right arm
  push(7, 14); // 25: yellow turns home from here
  for (let c = 14; c >= 9; c--) push(8, c); // 26..31 (26 = yellow exit, 27 = yellow start)
  for (let r = 9; r <= 14; r++) push(r, 8); // 32..37 down the bottom-right arm
  push(14, 7); // 38: blue turns home from here
  for (let r = 14; r >= 9; r--) push(r, 6); // 39..44 (39 = blue exit, 40 = blue start)
  for (let c = 5; c >= 0; c--) push(8, c); // 45..50 across the bottom-left arm
  push(7, 0); // 51: red turns home from here

  if (cells.length !== TRACK_LENGTH) {
    throw new Error(`Physical track has ${cells.length} cells, expected ${TRACK_LENGTH}`);
  }
  return cells;
}

/** The 52 track cells, indexed by the logical track index. */
export const TRACK_CELLS: readonly BoardCell[] = buildTrackPath();

function buildHomePath(color: LudoColor): readonly BoardCell[] {
  const cells: BoardCell[] = [];
  for (let step = 0; step < HOME_LENGTH; step++) {
    switch (color) {
      case 'red':
        cells.push({ row: 7, col: 1 + step });
        break;
      case 'green':
        cells.push({ row: 1 + step, col: 7 });
        break;
      case 'yellow':
        cells.push({ row: 7, col: 13 - step });
        break;
      case 'blue':
        cells.push({ row: 13 - step, col: 7 });
        break;
    }
  }
  return cells;
}

/** Home-stretch cells per color, indexed by home step 0..4 (step 4 borders the center). */
export const HOME_CELLS: Record<LudoColor, readonly BoardCell[]> = {
  red: buildHomePath('red'),
  green: buildHomePath('green'),
  yellow: buildHomePath('yellow'),
  blue: buildHomePath('blue'),
};

export function trackCell(index: number): BoardCell {
  const cell = TRACK_CELLS[index];
  if (!cell) {
    throw new Error(`Track index out of range: ${index}`);
  }
  return cell;
}

export function homeCell(color: LudoColor, step: number): BoardCell {
  const cell = HOME_CELLS[color][step];
  if (!cell) {
    throw new Error(`Home step out of range for ${color}: ${step}`);
  }
  return cell;
}

/**
 * Anchor points for the four resting tokens inside a yard, centered in the
 * quadrants of the yard's inner area. Indexed by token index 0..3.
 */
export function yardSpots(color: LudoColor): readonly BoardCell[] {
  const { top, left } = YARD_BOUNDS[color];
  const offsets = [
    { row: 1.5, col: 1.5 },
    { row: 1.5, col: 3.5 },
    { row: 3.5, col: 1.5 },
    { row: 3.5, col: 3.5 },
  ] as const;
  return offsets.map((o) => ({ row: top + o.row, col: left + o.col }));
}

/** Resting anchor for finished tokens, inside the color's center triangle. */
export function finishAnchor(color: LudoColor): BoardCell {
  switch (color) {
    case 'red':
      return { row: 7, col: 6.5 };
    case 'green':
      return { row: 6.5, col: 7 };
    case 'yellow':
      return { row: 7, col: 7.5 };
    case 'blue':
      return { row: 7.5, col: 7 };
  }
}

/**
 * Board cell for any token position. `tokenIndex` (0..3, parsed from the token
 * id `{color}-{n}`) selects the yard spot when the token is in its yard.
 */
export function cellForTokenPos(color: LudoColor, pos: TokenPos, tokenIndex = 0): BoardCell {
  switch (pos.kind) {
    case 'yard': {
      const spot = yardSpots(color)[tokenIndex];
      if (!spot) {
        throw new Error(`Yard spot out of range: ${tokenIndex}`);
      }
      return spot;
    }
    case 'track':
      return trackCell(pos.index);
    case 'home':
      return homeCell(color, pos.step);
    case 'finished':
      return finishAnchor(color);
  }
}

/**
 * Cells visited when moving from `from` to `to` (excluding the starting cell),
 * in order — suitable for stepwise animation.
 *
 * - yard → track start and any → yard (capture) are single hops.
 * - Track movement follows the clockwise loop, wrapping 51 → 0.
 * - Entering home leaves the loop after `lastTrackIndexBeforeHome(color)`.
 */
export function movePath(
  color: LudoColor,
  from: TokenPos,
  to: TokenPos,
  tokenIndex = 0,
): readonly BoardCell[] {
  if (to.kind === 'yard') {
    return from.kind === 'yard' ? [] : [cellForTokenPos(color, to, tokenIndex)];
  }

  if (from.kind === 'yard') {
    // Leaving the yard is a single hop onto the start cell (or wherever `to` is).
    return [cellForTokenPos(color, to, tokenIndex)];
  }

  if (from.kind === 'finished') {
    return [];
  }

  const cells: BoardCell[] = [];

  if (from.kind === 'track') {
    if (to.kind === 'track') {
      const steps = trackDistance(from.index, to.index);
      for (let s = 1; s <= steps; s++) {
        cells.push(trackCell((from.index + s) % TRACK_LENGTH));
      }
      return cells;
    }
    // Heading home: walk the loop up to the last cell before the gateway.
    const last = lastTrackIndexBeforeHome(color);
    const stepsToLast = trackDistance(from.index, last);
    for (let s = 1; s <= stepsToLast; s++) {
      cells.push(trackCell((from.index + s) % TRACK_LENGTH));
    }
    const targetStep = to.kind === 'home' ? to.step : HOME_LENGTH;
    for (let step = 0; step < Math.min(targetStep + 1, HOME_LENGTH); step++) {
      cells.push(homeCell(color, step));
    }
    if (to.kind === 'finished') {
      cells.push(finishAnchor(color));
    }
    return cells;
  }

  // from.kind === 'home'
  if (to.kind === 'track') {
    throw new Error('Tokens cannot move from home back onto the track');
  }
  const targetStep = to.kind === 'home' ? to.step : HOME_LENGTH - 1;
  for (let step = from.step + 1; step <= targetStep; step++) {
    cells.push(homeCell(color, step));
  }
  if (to.kind === 'finished') {
    cells.push(finishAnchor(color));
  }
  return cells;
}