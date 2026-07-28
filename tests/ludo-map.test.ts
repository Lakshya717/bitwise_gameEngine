import { describe, expect, it } from 'vitest';
import { ClassicRules } from '../src/games/ludo/domain/ClassicRules.js';
import {
  EXIT_INDEX,
  HOME_LENGTH,
  START_INDEX,
  STAR_INDICES,
  TRACK_LENGTH,
  defaultActiveLudoColors,
  isSafeTrackIndex,
  lastTrackIndexBeforeHome,
  normalizeActiveLudoColors,
  resolveActiveLudoColors,
} from '../src/games/ludo/domain/LogicalMap.js';

describe('LogicalMap', () => {
  it('matches the 4×52 mental model indices', () => {
    expect(TRACK_LENGTH).toBe(52);
    expect(HOME_LENGTH).toBe(5);
    expect(EXIT_INDEX.red).toBe(0);
    expect(EXIT_INDEX.green).toBe(13);
    expect(EXIT_INDEX.yellow).toBe(26);
    expect(EXIT_INDEX.blue).toBe(39);
    expect(START_INDEX.red).toBe(1);
    expect(START_INDEX.green).toBe(14);
    expect(START_INDEX.yellow).toBe(27);
    expect(START_INDEX.blue).toBe(40);
    expect(STAR_INDICES).toEqual([9, 22, 35, 48]);
  });

  it('marks starts and stars as safe', () => {
    for (const s of Object.values(START_INDEX)) {
      expect(isSafeTrackIndex(s)).toBe(true);
    }
    for (const s of STAR_INDICES) {
      expect(isSafeTrackIndex(s)).toBe(true);
    }
    expect(isSafeTrackIndex(2)).toBe(false);
  });

  it('resolves active colors from playerCount or explicit list', () => {
    expect(defaultActiveLudoColors(2)).toEqual(['red', 'green']);
    expect(normalizeActiveLudoColors(['green', 'red'])).toEqual(['red', 'green']);
    expect(resolveActiveLudoColors({ playerCount: 3 })).toEqual(['red', 'green', 'yellow']);
    expect(resolveActiveLudoColors({ activeColors: ['blue', 'red'] })).toEqual(['red', 'blue']);
  });
});

describe('ClassicRules movement', () => {
  const rules = new ClassicRules();

  it('requires 6 to leave yard onto start', () => {
    expect(rules.projectMove('red', { kind: 'yard' }, 5).ok).toBe(false);
    const six = rules.projectMove('red', { kind: 'yard' }, 6);
    expect(six.ok).toBe(true);
    expect(six.next).toEqual({ kind: 'track', index: START_INDEX.red });
  });

  it('moves along track without entering home', () => {
    const move = rules.projectMove('green', { kind: 'track', index: 50 }, 2);
    expect(move.ok).toBe(true);
    expect(move.next).toEqual({ kind: 'track', index: 0 });
  });

  it('red approaching exit enters home instead of wrapping onto exit cell', () => {
    const move = rules.projectMove('red', { kind: 'track', index: 50 }, 2);
    expect(move.ok).toBe(true);
    expect(move.next).toEqual({ kind: 'home', step: 0 });
  });

  it('enters home stretch via exit gateway with exact steps', () => {
    const last = lastTrackIndexBeforeHome('red');
    expect(last).toBe(51);
    const enter = rules.projectMove('red', { kind: 'track', index: last }, 1);
    expect(enter.next).toEqual({ kind: 'home', step: 0 });
  });

  it('can finish from home with exact roll', () => {
    const finish = rules.projectMove('green', { kind: 'home', step: 3 }, 2);
    expect(finish.next).toEqual({ kind: 'finished' });
    const overshoot = rules.projectMove('green', { kind: 'home', step: 3 }, 3);
    expect(overshoot.ok).toBe(false);
  });

  it('rejects overshooting into home from track', () => {
    const last = lastTrackIndexBeforeHome('blue');
    // home has 5 tiles + finish = 6 max from last track cell
    const tooFar = rules.projectMove('blue', { kind: 'track', index: last }, 7);
    expect(tooFar.ok).toBe(false);
  });
});
