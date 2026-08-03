import type { PlayerId, PlayerSeat } from '../types.js';

/**
 * Fair round-robin turn focus among active seats.
 */
export class TurnManager {
  private seats: PlayerSeat[] = [];
  private focusIndex = 0;
  private turnIndex = 0;
  private extraTurnsPending = 0;
  private eliminated = new Set<PlayerId>();

  configure(seats: readonly PlayerSeat[]): void {
    this.seats = [...seats].sort((a, b) => a.order - b.order);
    this.focusIndex = 0;
    this.turnIndex = 0;
    this.extraTurnsPending = 0;
    this.eliminated.clear();
  }

  getFocusPlayerId(): PlayerId {
    const seat = this.seats[this.focusIndex];
    if (!seat) {
      throw new Error('TurnManager has no seats configured');
    }
    return seat.id;
  }

  getTurnIndex(): number {
    return this.turnIndex;
  }

  getEliminatedPlayerIds(): PlayerId[] {
    return [...this.eliminated];
  }

  getActivePlayerIds(): PlayerId[] {
    return this.seats
      .filter((s) => !this.eliminated.has(s.id))
      .map((s) => s.id);
  }

  grantExtraTurn(): void {
    this.extraTurnsPending += 1;
  }

  /**
   * Mark a seat eliminated. If that seat currently has focus, advance immediately
   * to the next non-eliminated seat (extra-turn queue is cleared).
   */
  eliminate(playerId: PlayerId): void {
    this.eliminated.add(playerId);
    const focus = this.seats[this.focusIndex];
    if (focus && focus.id === playerId) {
      this.extraTurnsPending = 0;
      this.advancePastCurrent();
    }
  }

  isEliminated(playerId: PlayerId): boolean {
    return this.eliminated.has(playerId);
  }

  /**
   * Advance focus. Honors pending extra turns before rotating.
   */
  advance(): PlayerId {
    if (this.extraTurnsPending > 0) {
      this.extraTurnsPending -= 1;
      this.turnIndex += 1;
      return this.getFocusPlayerId();
    }

    return this.advancePastCurrent();
  }

  reset(): void {
    this.focusIndex = 0;
    this.turnIndex = 0;
    this.extraTurnsPending = 0;
    this.eliminated.clear();
  }

  /**
   * Restore focus, turn index, and eliminated set from a checkpoint.
   */
  restoreState(options: {
    focusPlayerId: PlayerId;
    turnIndex: number;
    eliminatedPlayerIds?: readonly PlayerId[];
  }): void {
    const idx = this.seats.findIndex((s) => s.id === options.focusPlayerId);
    if (idx < 0) {
      throw new Error(`Unknown focus player: ${options.focusPlayerId}`);
    }
    this.focusIndex = idx;
    this.turnIndex = options.turnIndex;
    this.extraTurnsPending = 0;
    this.eliminated.clear();
    for (const id of options.eliminatedPlayerIds ?? []) {
      this.eliminated.add(id);
    }
  }

  /**
   * Rotate focus to the next non-eliminated seat. Does not honor extra turns.
   */
  private advancePastCurrent(): PlayerId {
    if (this.seats.length === 0) {
      throw new Error('TurnManager has no seats configured');
    }

    const start = this.focusIndex;
    do {
      this.focusIndex = (this.focusIndex + 1) % this.seats.length;
      const candidate = this.seats[this.focusIndex];
      if (candidate && !this.eliminated.has(candidate.id)) {
        this.turnIndex += 1;
        return candidate.id;
      }
    } while (this.focusIndex !== start);

    throw new Error('No active players remaining for turn advance');
  }
}
