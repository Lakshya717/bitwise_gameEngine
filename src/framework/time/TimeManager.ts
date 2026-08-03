/**
 * Per-player / per-turn clock management. Framework-only; no game knowledge.
 * Disconnect holds are wall-clock deadlines, independent of the per-turn clock.
 */

export interface DisconnectHoldView {
  readonly playerId: string;
  readonly deadlineMs: number;
  readonly remainingMs: number;
}

export interface DisconnectHoldState {
  readonly playerId: string;
  readonly deadlineMs: number;
}

export class TimeManager {
  private readonly remainingMs = new Map<string, number>();
  /** playerId → absolute deadline (epoch ms) */
  private readonly disconnectDeadlines = new Map<string, number>();
  private turnDeadlineMs: number | null = null;
  private paused = true;
  private lastTickAt: number | null = null;
  private defaultPerPlayerMs: number | null = null;
  private defaultPerTurnMs: number | null = null;
  private disconnectHoldMs: number = 300_000;

  configure(options: {
    perPlayerMs?: number | null;
    perTurnMs?: number | null;
    disconnectHoldMs?: number;
    playerIds?: readonly string[];
  }): void {
    this.defaultPerPlayerMs = options.perPlayerMs ?? null;
    this.defaultPerTurnMs = options.perTurnMs ?? null;
    if (options.disconnectHoldMs !== undefined) {
      this.disconnectHoldMs = options.disconnectHoldMs;
    }
    this.remainingMs.clear();
    this.disconnectDeadlines.clear();
    if (options.playerIds && this.defaultPerPlayerMs != null) {
      for (const id of options.playerIds) {
        this.remainingMs.set(id, this.defaultPerPlayerMs);
      }
    }
  }

  getDisconnectHoldMs(): number {
    return this.disconnectHoldMs;
  }

  startTurn(playerId: string, nowMs: number): void {
    this.paused = false;
    this.lastTickAt = nowMs;
    if (this.defaultPerTurnMs != null) {
      this.turnDeadlineMs = nowMs + this.defaultPerTurnMs;
    } else {
      this.turnDeadlineMs = null;
    }
    void playerId;
  }

  pause(): void {
    this.paused = true;
    this.lastTickAt = null;
  }

  resume(nowMs: number): void {
    this.paused = false;
    this.lastTickAt = nowMs;
  }

  /**
   * Start or restart the disconnect hold deadline for a player.
   */
  markDisconnected(playerId: string, nowMs: number): void {
    this.disconnectDeadlines.set(playerId, nowMs + this.disconnectHoldMs);
  }

  clearDisconnected(playerId: string): void {
    this.disconnectDeadlines.delete(playerId);
  }

  isDisconnected(playerId: string): boolean {
    return this.disconnectDeadlines.has(playerId);
  }

  /**
   * Advance clocks. Disconnect holds are checked even while the turn clock is paused.
   * Expired disconnect entries are removed from the hold map (caller should abandon).
   */
  tick(nowMs: number): {
    timedOutPlayerId: string | null;
    turnExpired: boolean;
    disconnectExpiredPlayerIds: string[];
  } {
    const disconnectExpiredPlayerIds = this.collectExpiredDisconnects(nowMs);

    if (this.paused || this.lastTickAt == null) {
      return {
        timedOutPlayerId: null,
        turnExpired: false,
        disconnectExpiredPlayerIds,
      };
    }
    const delta = Math.max(0, nowMs - this.lastTickAt);
    this.lastTickAt = nowMs;

    let timedOutPlayerId: string | null = null;
    // Player bank clocks are optional; deplete focus bank if configured externally.
    void delta;

    const turnExpired =
      this.turnDeadlineMs != null && nowMs >= this.turnDeadlineMs;

    return { timedOutPlayerId, turnExpired, disconnectExpiredPlayerIds };
  }

  isTurnExpired(nowMs: number): boolean {
    return this.turnDeadlineMs != null && nowMs >= this.turnDeadlineMs;
  }

  getTurnRemainingMs(nowMs: number): number | null {
    if (this.turnDeadlineMs == null) {
      return null;
    }
    return Math.max(0, this.turnDeadlineMs - nowMs);
  }

  getPlayerRemainingMs(playerId: string): number | null {
    return this.remainingMs.get(playerId) ?? null;
  }

  getDisconnectHoldRemainingMs(playerId: string, nowMs: number): number | null {
    const deadline = this.disconnectDeadlines.get(playerId);
    if (deadline == null) {
      return null;
    }
    return Math.max(0, deadline - nowMs);
  }

  getDisconnectHolds(nowMs: number): DisconnectHoldView[] {
    const views: DisconnectHoldView[] = [];
    for (const [playerId, deadlineMs] of this.disconnectDeadlines) {
      views.push({
        playerId,
        deadlineMs,
        remainingMs: Math.max(0, deadlineMs - nowMs),
      });
    }
    return views;
  }

  serializeDisconnectHolds(): DisconnectHoldState[] {
    return [...this.disconnectDeadlines.entries()].map(([playerId, deadlineMs]) => ({
      playerId,
      deadlineMs,
    }));
  }

  restoreDisconnectHolds(holds: readonly DisconnectHoldState[]): void {
    this.disconnectDeadlines.clear();
    for (const hold of holds) {
      this.disconnectDeadlines.set(hold.playerId, hold.deadlineMs);
    }
  }

  reset(): void {
    this.turnDeadlineMs = null;
    this.paused = true;
    this.lastTickAt = null;
    this.disconnectDeadlines.clear();
  }

  private collectExpiredDisconnects(nowMs: number): string[] {
    const expired: string[] = [];
    for (const [playerId, deadlineMs] of this.disconnectDeadlines) {
      if (nowMs >= deadlineMs) {
        expired.push(playerId);
      }
    }
    for (const playerId of expired) {
      this.disconnectDeadlines.delete(playerId);
    }
    return expired;
  }
}
