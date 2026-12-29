/**
 * Core framework types shared across runtime, engines, and plugins.
 */

import type { VersionedData } from './serialization/index.js';

export type PlayerId = string;

export type Result<T, E = string> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export interface Action {
  readonly type: string;
  readonly playerId?: PlayerId;
  readonly payload?: Readonly<Record<string, unknown>>;
  /** Network-layer deduplication id; ignored by runtime. */
  readonly requestId?: string;
}

export interface DomainEvent {
  readonly type: string;
  readonly schemaVersion: number;
  readonly payload: Readonly<Record<string, unknown>>;
  /** Generic turn control; framework reads this, not game-specific names. */
  readonly turnDirective?: TurnDirective;
}

export interface TurnDirective {
  readonly grantExtraTurn?: boolean;
  readonly skipToPhase?: string;
  readonly endTurn?: boolean;
}

export interface EventEnvelope {
  readonly schemaVersion: number;
  readonly type: string;
  readonly sequence: number;
  readonly gameId: string;
  readonly timestamp: number;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly turnDirective?: TurnDirective;
}

export interface PhaseDefinition {
  readonly id: string;
  readonly label?: string;
}

export interface PlayerSeat {
  readonly id: PlayerId;
  readonly displayName: string;
  readonly order: number;
}

export interface RandomProvider {
  nextInt(minInclusive: number, maxInclusive: number): number;
  /** Move past one recorded draw without generating another value. */
  skipDraw?(): void;
  /** Optional seed state for checkpoint/replay. */
  getState?(): VersionedData;
  setState?(state: VersionedData): void;
}

export interface EngineContext {
  readonly gameId: string;
  readonly focusPlayerId: PlayerId;
  readonly phaseId: string;
  readonly turnIndex: number;
  readonly sequence: number;
  readonly now: number;
}

/** Disconnect hold exposed on snapshots for UI / host tooling. */
export interface DisconnectHoldSnapshot {
  readonly playerId: PlayerId;
  readonly deadlineMs: number;
  readonly remainingMs: number;
}

export interface GameSnapshot {
  readonly schemaVersion: number;
  readonly gameId: string;
  readonly gameType: string;
  readonly focusPlayerId: PlayerId;
  readonly phaseId: string;
  readonly turnIndex: number;
  readonly lastSequence: number;
  readonly terminal: boolean;
  readonly winners: readonly PlayerId[];
  readonly players: readonly PlayerSeat[];
  /** Seats removed from turn order (abandon / kick). */
  readonly eliminatedPlayerIds: readonly PlayerId[];
  /** Players currently on a disconnect hold (not yet abandoned). */
  readonly disconnectHolds: readonly DisconnectHoldSnapshot[];
  readonly game: Readonly<Record<string, unknown>>;
}

export interface Observation {
  readonly snapshot: Readonly<GameSnapshot>;
  readonly lastSequence: number;
  readonly focusPlayerId: PlayerId;
  readonly phaseId: string;
  readonly appendedEvents: readonly EventEnvelope[];
}

export interface AbandonPlayerOptions {
  /** Active seats that will remain after this abandon (excludes the abandoned player). */
  readonly remainingActivePlayerIds: readonly PlayerId[];
}

export interface GameEngine {
  readonly id: string;
  readonly schemaVersion: number;
  readonly phases: readonly PhaseDefinition[];

  getPlayerSeats(): readonly PlayerSeat[];
  createInitialEvents(): DomainEvent[];
  validateAction(action: Action, ctx: EngineContext): Result<void>;
  execute(action: Action, ctx: EngineContext): DomainEvent[];
  /**
   * Build domain events for a mid-game abandon (disconnect timeout, host kick, etc.).
   * When exactly one seat remains, engines should emit a win event for that seat.
   */
  createAbandonEvents(
    playerId: PlayerId,
    reason: string,
    ctx: EngineContext,
    options: AbandonPlayerOptions,
  ): DomainEvent[];
  apply(event: EventEnvelope): void;
  projectSnapshot(ctx: EngineContext): GameSnapshot;
  isTerminal(): boolean;
  getWinners(): readonly PlayerId[];
  reset(): void;
}

export type ObservationListener = (observation: Observation) => void;

export interface RuntimePlugin {
  readonly id: string;
  onAttach?(runtime: unknown): void;
  onDetach?(): void;
  onTurnStart?(ctx: EngineContext): void;
  onTurnEnd?(ctx: EngineContext): void;
  onPhaseChange?(from: string, to: string, ctx: EngineContext): void;
  onEventsAppended?(events: readonly EventEnvelope[], ctx: EngineContext): void;
  onGameEnded?(winners: readonly PlayerId[], ctx: EngineContext): void;
}
