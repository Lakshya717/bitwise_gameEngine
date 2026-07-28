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

  grantExtraTurn(): void {
    this.extraTurnsPending += 1;
  }

  eliminate(playerId: PlayerId): void {
    this.eliminated.add(playerId);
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

  reset(): void {
    this.focusIndex = 0;
    this.turnIndex = 0;
    this.extraTurnsPending = 0;
    this.eliminated.clear();
  }

  /**
   * Restore focus and turn index from a checkpoint (extra turns not persisted).
   */
  restoreState(options: {
    focusPlayerId: PlayerId;
    turnIndex: number;
  }): void {
    const idx = this.seats.findIndex((s) => s.id === options.focusPlayerId);
    if (idx < 0) {
      throw new Error(`Unknown focus player: ${options.focusPlayerId}`);
    }
    this.focusIndex = idx;
    this.turnIndex = options.turnIndex;
    this.extraTurnsPending = 0;
  }
}
