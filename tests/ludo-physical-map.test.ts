import { describe, expect, it } from 'vitest';
import {
  EXIT_INDEX,
  HOME_LENGTH,
  LUDO_COLORS,
  START_INDEX,
  STAR_INDICES,
  TRACK_LENGTH,
  lastTrackIndexBeforeHome,
} from '../src/games/ludo/domain/LogicalMap.js';
import {
  CENTER_BOUNDS,
  HOME_CELLS,
  PHYSICAL_BOARD_SIZE,
  TRACK_CELLS,
  YARD_BOUNDS,
  cellForTokenPos,
  finishAnchor,
  homeCell,
  movePath,
  trackCell,
  yardSpots,
  type BoardCell,
} from '../src/games/ludo/domain/PhysicalMap.js';

function key(cell: BoardCell): string {
  return `${cell.row},${cell.col}`;
}

function isOrthogonalNeighbor(a: BoardCell, b: BoardCell): boolean {
  return Math.abs(a.row - b.row) + Math.abs(a.col - b.col) === 1;
}

/**
 * King-move adjacency. The physical loop turns diagonally at the four inner
 * corners of the cross (the corner cells belong to the 3x3 center square).
 */
function isNeighbor(a: BoardCell, b: BoardCell): boolean {
  return (
    Math.max(Math.abs(a.row - b.row), Math.abs(a.col - b.col)) === 1
  );
}

function inYard(cell: BoardCell): boolean {
  return Object.values(YARD_BOUNDS).some(
    (y) =>
      cell.row >= y.top &&
      cell.row < y.top + y.size &&
      cell.col >= y.left &&
      cell.col < y.left + y.size,
  );
}

function inCenter(cell: BoardCell): boolean {
  return (
    cell.row >= CENTER_BOUNDS.top &&
    cell.row < CENTER_BOUNDS.top + CENTER_BOUNDS.size &&
    cell.col >= CENTER_BOUNDS.left &&
    cell.col < CENTER_BOUNDS.left + CENTER_BOUNDS.size
  );
}

describe('PhysicalMap track', () => {
  it('has 52 unique in-bounds cells outside yards and center', () => {
    expect(TRACK_CELLS).toHaveLength(TRACK_LENGTH);
    const seen = new Set(TRACK_CELLS.map(key));
    expect(seen.size).toBe(TRACK_LENGTH);
    for (const cell of TRACK_CELLS) {
      expect(Number.isInteger(cell.row)).toBe(true);
      expect(Number.isInteger(cell.col)).toBe(true);
      expect(cell.row).toBeGreaterThanOrEqual(0);
      expect(cell.row).toBeLessThan(PHYSICAL_BOARD_SIZE);
      expect(cell.col).toBeGreaterThanOrEqual(0);
      expect(cell.col).toBeLessThan(PHYSICAL_BOARD_SIZE);
      expect(inYard(cell)).toBe(false);
      expect(inCenter(cell)).toBe(false);
    }
  });

  it('is a closed loop of king moves with exactly 4 diagonal inner-corner turns', () => {
    let diagonals = 0;
    for (let i = 0; i < TRACK_LENGTH; i++) {
      const a = trackCell(i);
      const b = trackCell((i + 1) % TRACK_LENGTH);
      expect(isNeighbor(a, b), `track ${i} -> ${(i + 1) % TRACK_LENGTH}`).toBe(true);
      if (!isOrthogonalNeighbor(a, b)) diagonals += 1;
    }
    expect(diagonals).toBe(4);
  });

  it('is rotationally symmetric: +13 logical steps = 90deg clockwise', () => {
    for (let i = 0; i < TRACK_LENGTH; i++) {
      const cell = trackCell(i);
      const rotated = { row: cell.col, col: PHYSICAL_BOARD_SIZE - 1 - cell.row };
      expect(trackCell((i + 13) % TRACK_LENGTH)).toEqual(rotated);
    }
  });

  it('places each start cell orthogonally adjacent to its own yard', () => {
    for (const color of LUDO_COLORS) {
      const start = trackCell(START_INDEX[color]);
      const yard = YARD_BOUNDS[color];
      const touchesYard =
        (start.row === yard.top - 1 || start.row === yard.top + yard.size) &&
        start.col >= yard.left &&
        start.col < yard.left + yard.size
          ? true
          : (start.col === yard.left - 1 || start.col === yard.left + yard.size) &&
            start.row >= yard.top &&
            start.row < yard.top + yard.size;
      expect(touchesYard, `${color} start at ${key(start)}`).toBe(true);
    }
  });

  it('places stars on rotationally matching cells', () => {
    const [first, ...rest] = STAR_INDICES;
    expect(first).toBeDefined();
    let cell = trackCell(first!);
    for (const star of rest) {
      cell = { row: cell.col, col: PHYSICAL_BOARD_SIZE - 1 - cell.row };
      expect(trackCell(star)).toEqual(cell);
    }
  });
});

describe('PhysicalMap home stretches', () => {
  it('leads from the cell before each exit gateway into the center', () => {
    for (const color of LUDO_COLORS) {
      const cells = HOME_CELLS[color];
      expect(cells).toHaveLength(HOME_LENGTH);

      const turnCell = trackCell(lastTrackIndexBeforeHome(color));
      expect(
        isOrthogonalNeighbor(turnCell, cells[0]!),
        `${color} turns home from ${key(turnCell)}`,
      ).toBe(true);

      for (let s = 0; s < HOME_LENGTH - 1; s++) {
        expect(isOrthogonalNeighbor(cells[s]!, cells[s + 1]!)).toBe(true);
      }

      const lastCell = cells[HOME_LENGTH - 1]!;
      const centerNeighbors = [
        { row: lastCell.row - 1, col: lastCell.col },
        { row: lastCell.row + 1, col: lastCell.col },
        { row: lastCell.row, col: lastCell.col - 1 },
        { row: lastCell.row, col: lastCell.col + 1 },
      ];
      expect(centerNeighbors.some(inCenter), `${color} home end ${key(lastCell)}`).toBe(true);
    }
  });

  it('never overlaps the track or another color', () => {
    const trackKeys = new Set(TRACK_CELLS.map(key));
    const seen = new Set<string>();
    for (const color of LUDO_COLORS) {
      for (const cell of HOME_CELLS[color]) {
        const k = key(cell);
        expect(trackKeys.has(k), `${color} home cell ${k} on track`).toBe(false);
        expect(seen.has(k), `${color} home cell ${k} duplicated`).toBe(false);
        seen.add(k);
      }
    }
  });

  it('the exit gateway cell is not the home entry (owner skips it)', () => {
    for (const color of LUDO_COLORS) {
      const exitCell = trackCell(EXIT_INDEX[color]);
      expect(key(exitCell)).not.toBe(key(homeCell(color, 0)));
    }
  });
});

describe('PhysicalMap anchors', () => {
  it('yard spots are four distinct anchors inside the yard', () => {
    for (const color of LUDO_COLORS) {
      const spots = yardSpots(color);
      expect(spots).toHaveLength(4);
      expect(new Set(spots.map(key)).size).toBe(4);
      const yard = YARD_BOUNDS[color];
      for (const spot of spots) {
        expect(spot.row).toBeGreaterThan(yard.top);
        expect(spot.row).toBeLessThan(yard.top + yard.size - 1);
        expect(spot.col).toBeGreaterThan(yard.left);
        expect(spot.col).toBeLessThan(yard.left + yard.size - 1);
      }
    }
  });

  it('finish anchors sit inside the center area', () => {
    for (const color of LUDO_COLORS) {
      const anchor = finishAnchor(color);
      expect(anchor.row).toBeGreaterThanOrEqual(CENTER_BOUNDS.top);
      expect(anchor.row).toBeLessThan(CENTER_BOUNDS.top + CENTER_BOUNDS.size);
      expect(anchor.col).toBeGreaterThanOrEqual(CENTER_BOUNDS.left);
      expect(anchor.col).toBeLessThan(CENTER_BOUNDS.left + CENTER_BOUNDS.size);
    }
  });

  it('cellForTokenPos resolves every position kind', () => {
    expect(cellForTokenPos('red', { kind: 'yard' }, 2)).toEqual(yardSpots('red')[2]);
    expect(cellForTokenPos('green', { kind: 'track', index: 14 })).toEqual(trackCell(14));
    expect(cellForTokenPos('blue', { kind: 'home', step: 3 })).toEqual(homeCell('blue', 3));
    expect(cellForTokenPos('yellow', { kind: 'finished' })).toEqual(finishAnchor('yellow'));
  });
});

describe('PhysicalMap movePath', () => {
  it('yard exit is a single hop onto the start cell', () => {
    const path = movePath('red', { kind: 'yard' }, { kind: 'track', index: START_INDEX.red });
    expect(path).toEqual([trackCell(START_INDEX.red)]);
  });

  it('walks the loop cell by cell, wrapping at 51', () => {
    const path = movePath('green', { kind: 'track', index: 50 }, { kind: 'track', index: 2 });
    expect(path).toEqual([trackCell(51), trackCell(0), trackCell(1), trackCell(2)]);
  });

  it('turns into the home column after the last track cell', () => {
    const path = movePath('red', { kind: 'track', index: 50 }, { kind: 'home', step: 1 });
    expect(path).toEqual([trackCell(51), homeCell('red', 0), homeCell('red', 1)]);
  });

  it('finishing from home walks remaining steps then the anchor', () => {
    const path = movePath('blue', { kind: 'home', step: 2 }, { kind: 'finished' });
    expect(path).toEqual([
      homeCell('blue', 3),
      homeCell('blue', 4),
      finishAnchor('blue'),
    ]);
  });

  it('capture sends a token straight back to its yard spot', () => {
    const path = movePath('yellow', { kind: 'track', index: 30 }, { kind: 'yard' }, 1);
    expect(path).toEqual([yardSpots('yellow')[1]]);
  });

  it('each step in a track walk is a king-move neighbor of the previous', () => {
    const from = { kind: 'track', index: 3 } as const;
    const path = movePath('red', from, { kind: 'track', index: 9 });
    let prev = trackCell(from.index);
    for (const cell of path) {
      expect(isNeighbor(prev, cell)).toBe(true);
      prev = cell;
    }
  });
});
