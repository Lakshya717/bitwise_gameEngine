/**
 * Per-player / per-turn clock management. Framework-only; no game knowledge.
 */
export class TimeManager {
  private readonly remainingMs = new Map<string, number>();
  private turnDeadlineMs: number | null = null;
  private paused = true;
  private lastTickAt: number | null = null;
  private defaultPerPlayerMs: number | null = null;
  private defaultPerTurnMs: number | null = null;

  configure(options: {
    perPlayerMs?: number | null;
    perTurnMs?: number | null;
    playerIds?: readonly string[];
  }): void {
    this.defaultPerPlayerMs = options.perPlayerMs ?? null;
    this.defaultPerTurnMs = options.perTurnMs ?? null;
    this.remainingMs.clear();
    if (options.playerIds && this.defaultPerPlayerMs != null) {
      for (const id of options.playerIds) {
        this.remainingMs.set(id, this.defaultPerPlayerMs);
      }
    }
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

  tick(nowMs: number): { timedOutPlayerId: string | null; turnExpired: boolean } {
    if (this.paused || this.lastTickAt == null) {
      return { timedOutPlayerId: null, turnExpired: false };
    }
    const delta = Math.max(0, nowMs - this.lastTickAt);
    this.lastTickAt = nowMs;

    let timedOutPlayerId: string | null = null;
    // Player bank clocks are optional; deplete focus bank if configured externally.
    void delta;

    const turnExpired =
      this.turnDeadlineMs != null && nowMs >= this.turnDeadlineMs;

    return { timedOutPlayerId, turnExpired };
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

  reset(): void {
    this.turnDeadlineMs = null;
    this.paused = true;
    this.lastTickAt = null;
  }
}
