import {
  HOME_LENGTH,
  START_INDEX,
  TRACK_LENGTH,
  isSafeTrackIndex,
  lastTrackIndexBeforeHome,
  trackDistance,
  type LudoColor,
} from './LogicalMap.js';
import type { TokenPos } from './Token.js';

export interface MoveOutcome {
  readonly ok: boolean;
  readonly reason?: string;
  readonly next?: TokenPos;
  /** Steps that would land on a track cell (for capture checks). */
  readonly landingTrackIndex?: number;
}

/**
 * Pure movement rules for Classic Indian Ludo on the 4×52 mental model.
 */
export class ClassicRules {
  canLeaveYard(dice: number): boolean {
    return dice === 6;
  }

  /**
   * Compute next position for a token given a dice roll, or reject illegal moves.
   */
  projectMove(
    color: LudoColor,
    current: TokenPos,
    dice: number,
  ): MoveOutcome {
    if (dice < 1 || dice > 6) {
      return { ok: false, reason: 'Invalid dice value' };
    }

    if (current.kind === 'finished') {
      return { ok: false, reason: 'Token already finished' };
    }

    if (current.kind === 'yard') {
      if (!this.canLeaveYard(dice)) {
        return { ok: false, reason: 'Need a 6 to leave yard' };
      }
      const start = START_INDEX[color];
      return {
        ok: true,
        next: { kind: 'track', index: start },
        landingTrackIndex: start,
      };
    }

    if (current.kind === 'home') {
      const target = current.step + dice;
      if (target === HOME_LENGTH) {
        return { ok: true, next: { kind: 'finished' } };
      }
      if (target > HOME_LENGTH) {
        return { ok: false, reason: 'Exact roll required to finish / advance home' };
      }
      return { ok: true, next: { kind: 'home', step: target } };
    }

    // track
    const last = lastTrackIndexBeforeHome(color);
    const stepsToLast = trackDistance(current.index, last);

    // Entering home: need stepsToLast + 1 to reach home[0]
    const stepsToHomeEntry = stepsToLast + 1;

    if (dice < stepsToHomeEntry) {
      const nextIndex = (current.index + dice) % TRACK_LENGTH;
      return {
        ok: true,
        next: { kind: 'track', index: nextIndex },
        landingTrackIndex: nextIndex,
      };
    }

    if (dice === stepsToHomeEntry) {
      return { ok: true, next: { kind: 'home', step: 0 } };
    }

    // dice > stepsToHomeEntry → remainder into home stretch
    const intoHome = dice - stepsToHomeEntry;
    // home[0] is first cell; intoHome steps from gateway means step = intoHome - 1? 
    // Landing with exact stepsToHomeEntry → home[0].
    // One extra → home[1], etc. So step = intoHome - 1? 
    // dice = stepsToHomeEntry + k → home step k? 
    // stepsToHomeEntry → home[0], so k=0 → step 0. dice = steps + k → step = k.
    const homeStep = intoHome; // wait: intoHome = dice - stepsToHomeEntry; if dice = steps+1, intoHome=1 → home[1]?
    // Correction: dice === steps → home[0]. dice === steps+1 → home[1]. So step = dice - stepsToHomeEntry.
    // intoHome = dice - steps; when dice = steps, intoHome=0 → home[0]. Good.
    // when dice = steps+1, intoHome=1 → home[1]. Good.

    if (homeStep === HOME_LENGTH) {
      return { ok: true, next: { kind: 'finished' } };
    }
    if (homeStep > HOME_LENGTH) {
      return { ok: false, reason: 'Exact roll required to enter/finish home' };
    }
    return { ok: true, next: { kind: 'home', step: homeStep } };
  }

  isCaptureAllowedAt(trackIndex: number): boolean {
    return !isSafeTrackIndex(trackIndex);
  }
}
