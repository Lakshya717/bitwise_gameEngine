import { EventStore } from '../events/EventStore.js';
import { PluginHost } from '../plugins/PluginHost.js';
import {
  deepFreeze,
  structuredCloneJson,
  type VersionedData,
  createSerializable,
} from '../serialization/index.js';
import { TimeManager } from '../time/TimeManager.js';
import { TurnManager } from '../turns/TurnManager.js';
import type {
  Action,
  EngineContext,
  EventEnvelope,
  GameEngine,
  GameSnapshot,
  Observation,
  ObservationListener,
  PlayerId,
  Result,
  RuntimePlugin,
} from '../types.js';
import { err, ok } from '../types.js';

/** Default disconnect hold duration (5 minutes). Callers may override via options. */
export const DEFAULT_DISCONNECT_HOLD_MS = 300_000;

export interface GameRuntimeOptions {
  gameId?: string;
  engine: GameEngine;
  plugins?: RuntimePlugin[];
  perPlayerMs?: number | null;
  perTurnMs?: number | null;
  /**
   * Wall-clock hold after `markPlayerDisconnected` before auto-abandon.
   * Defaults to {@link DEFAULT_DISCONNECT_HOLD_MS}.
   */
  disconnectHoldMs?: number;
  now?: () => number;
}

export class GameRuntime {
  private readonly gameId: string;
  private readonly engine: GameEngine;
  private readonly eventStore: EventStore;
  private readonly turnManager = new TurnManager();
  private readonly timeManager = new TimeManager();
  private readonly pluginHost = new PluginHost();
  private readonly listeners = new Set<ObservationListener>();
  private readonly nowFn: () => number;

  private started = false;
  private phaseId: string;
  private ended = false;
  /** Accumulates grantExtraTurn across phase events until endTurn. */
  private pendingExtraTurn = false;

  constructor(options: GameRuntimeOptions) {
    this.gameId = options.gameId ?? cryptoRandomId();
    this.engine = options.engine;
    this.eventStore = new EventStore(this.gameId);
    this.nowFn = options.now ?? (() => Date.now());

    const firstPhase = options.engine.phases[0];
    if (!firstPhase) {
      throw new Error('GameEngine must declare at least one phase');
    }
    this.phaseId = firstPhase.id;

    for (const plugin of options.plugins ?? []) {
      this.pluginHost.register(plugin);
    }

    this.turnManager.configure(this.engine.getPlayerSeats());
    this.timeManager.configure({
      perPlayerMs: options.perPlayerMs ?? null,
      perTurnMs: options.perTurnMs ?? null,
      disconnectHoldMs: options.disconnectHoldMs ?? DEFAULT_DISCONNECT_HOLD_MS,
      playerIds: this.engine.getPlayerSeats().map((s) => s.id),
    });
  }

  getGameId(): string {
    return this.gameId;
  }

  isStarted(): boolean {
    return this.started;
  }

  isEnded(): boolean {
    return this.ended;
  }

  registerPlugin(plugin: RuntimePlugin): void {
    this.pluginHost.register(plugin);
    if (this.started) {
      plugin.onAttach?.(this);
    }
  }

  start(): Readonly<GameSnapshot> {
    if (this.started) {
      throw new Error('GameRuntime already started');
    }
    this.started = true;
    this.ended = false;
    this.engine.reset();
    this.eventStore.clear();
    this.turnManager.configure(this.engine.getPlayerSeats());
    this.phaseId = this.requirePhase(0).id;

    this.pluginHost.attachAll(this);

    const initial = this.engine.createInitialEvents();
    const now = this.nowFn();
    const appended = this.eventStore.append(initial, now);
    for (const envelope of appended) {
      this.engine.apply(envelope);
    }

    const ctx = this.buildContext();
    this.timeManager.startTurn(ctx.focusPlayerId, now);
    this.pluginHost.forEach((p) => p.onTurnStart?.(ctx));
    this.pluginHost.forEach((p) => p.onEventsAppended?.(appended, ctx));

    const observation = this.buildObservation(appended);
    this.emit(observation);
    return observation.snapshot;
  }

  submitAction(action: Action): Result<Readonly<GameSnapshot>> {
    if (!this.started) {
      return err('Game has not started');
    }
    if (this.ended) {
      return err('Game has already ended');
    }

    const ctx = this.buildContext();
    const actor = action.playerId ?? ctx.focusPlayerId;
    if (actor !== ctx.focusPlayerId) {
      return err(`It is not ${actor}'s turn (focus: ${ctx.focusPlayerId})`);
    }
    if (this.turnManager.isEliminated(actor)) {
      return err(`Player ${actor} is eliminated`);
    }

    const validation = this.engine.validateAction(
      { ...action, playerId: actor },
      ctx,
    );
    if (!validation.ok) {
      return validation;
    }

    let domainEvents;
    try {
      domainEvents = this.engine.execute({ ...action, playerId: actor }, ctx);
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e));
    }

    const now = this.nowFn();
    const appended = this.eventStore.append(domainEvents, now);
    for (const envelope of appended) {
      this.engine.apply(envelope);
    }

    this.pluginHost.forEach((p) => p.onEventsAppended?.(appended, ctx));

    this.processTurnDirectives(appended);

    if (this.engine.isTerminal()) {
      this.ended = true;
      this.timeManager.pause();
      const endCtx = this.buildContext();
      this.pluginHost.forEach((p) =>
        p.onGameEnded?.(this.engine.getWinners(), endCtx),
      );
    }

    const observation = this.buildObservation(appended);
    this.emit(observation);
    return ok(observation.snapshot);
  }

  /**
   * Start or restart the disconnect hold for a player. Host should call
   * {@link tickClock} so expiry triggers {@link abandonPlayer}.
   */
  markPlayerDisconnected(playerId: PlayerId, nowMs?: number): void {
    if (!this.started || this.ended) {
      return;
    }
    if (this.turnManager.isEliminated(playerId)) {
      return;
    }
    if (!this.engine.getPlayerSeats().some((s) => s.id === playerId)) {
      return;
    }
    this.timeManager.markDisconnected(playerId, nowMs ?? this.nowFn());
    this.emit(this.buildObservation([]));
  }

  /** Cancel a pending disconnect hold (e.g. player reconnected). */
  clearPlayerDisconnected(playerId: PlayerId): void {
    this.timeManager.clearDisconnected(playerId);
    if (this.started) {
      this.emit(this.buildObservation([]));
    }
  }

  /**
   * Remove a player from the match: engine yards non-finished pieces, seat is
   * eliminated from turn order, and last remaining seat wins when applicable.
   */
  abandonPlayer(
    playerId: PlayerId,
    reason: 'disconnect_timeout' | 'host_kick' | string,
  ): Result<Readonly<GameSnapshot>> {
    if (!this.started) {
      return err('Game has not started');
    }
    if (this.ended) {
      return err('Game has already ended');
    }
    if (!this.engine.getPlayerSeats().some((s) => s.id === playerId)) {
      return err(`Unknown player: ${playerId}`);
    }
    if (this.turnManager.isEliminated(playerId)) {
      return err(`Player ${playerId} is already eliminated`);
    }

    const focusBefore = this.turnManager.getFocusPlayerId();
    const remainingActivePlayerIds = this.turnManager
      .getActivePlayerIds()
      .filter((id) => id !== playerId);

    if (remainingActivePlayerIds.length === 0) {
      return err('Cannot abandon the last remaining player');
    }

    const ctx = this.buildContext();
    let domainEvents;
    try {
      domainEvents = this.engine.createAbandonEvents(playerId, reason, ctx, {
        remainingActivePlayerIds,
      });
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e));
    }

    const now = this.nowFn();
    const appended = this.eventStore.append(domainEvents, now);
    for (const envelope of appended) {
      this.engine.apply(envelope);
    }

    this.timeManager.clearDisconnected(playerId);
    this.pendingExtraTurn = false;
    this.turnManager.eliminate(playerId);

    this.pluginHost.forEach((p) => p.onEventsAppended?.(appended, ctx));

    if (this.engine.isTerminal()) {
      this.ended = true;
      this.timeManager.pause();
      const endCtx = this.buildContext();
      this.pluginHost.forEach((p) =>
        p.onGameEnded?.(this.engine.getWinners(), endCtx),
      );
    } else if (this.turnManager.getFocusPlayerId() !== focusBefore) {
      // Focus moved because the abandoned seat had the turn.
      this.phaseId = this.requirePhase(0).id;
      const nextCtx = this.buildContext();
      this.timeManager.startTurn(nextCtx.focusPlayerId, now);
      this.pluginHost.forEach((p) => p.onTurnStart?.(nextCtx));
    }

    const observation = this.buildObservation(appended);
    this.emit(observation);
    return ok(observation.snapshot);
  }

  getSnapshot(): Readonly<GameSnapshot> {
    return deepFreeze(structuredCloneJson(this.project()));
  }

  getEventLog(): readonly EventEnvelope[] {
    return this.eventStore.getAll();
  }

  subscribe(listener: ObservationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  tickClock(nowMs?: number): void {
    const now = nowMs ?? this.nowFn();
    const result = this.timeManager.tick(now);

    for (const playerId of result.disconnectExpiredPlayerIds) {
      if (this.ended) {
        break;
      }
      this.abandonPlayer(playerId, 'disconnect_timeout');
    }

    // Re-check after abandons (abandon of focus resets the turn deadline).
    if (!this.ended && this.timeManager.isTurnExpired(now)) {
      this.advanceTurn();
      this.emit(this.buildObservation([]));
    }
  }

  /**
   * Rebuild engine state by replaying the event log into a fresh engine instance.
   */
  replayInto(targetEngine: GameEngine): Readonly<GameSnapshot> {
    targetEngine.reset();
    for (const envelope of this.eventStore.getAll()) {
      targetEngine.apply(envelope);
    }
    const ctx = this.buildContext();
    return deepFreeze(
      structuredCloneJson(
        this.enrichSnapshot(
          targetEngine.projectSnapshot({
            ...ctx,
          }),
          ctx.now,
        ),
      ),
    );
  }

  serializeCheckpoint(): VersionedData {
    return runtimeCheckpointSerializer.serialize({
      gameId: this.gameId,
      started: this.started,
      ended: this.ended,
      phaseId: this.phaseId,
      turnIndex: this.turnManager.getTurnIndex(),
      focusPlayerId: this.turnManager.getFocusPlayerId(),
      pendingExtraTurn: this.pendingExtraTurn,
      eliminatedPlayerIds: this.turnManager.getEliminatedPlayerIds(),
      disconnectHolds: this.timeManager.serializeDisconnectHolds(),
      disconnectHoldMs: this.timeManager.getDisconnectHoldMs(),
      eventLog: this.eventStore.serialize(),
    });
  }

  /**
   * Apply authoritative event envelopes from remote host without re-executing actions.
   */
  applyRemoteEvents(
    envelopes: readonly EventEnvelope[],
  ): Result<Readonly<GameSnapshot>> {
    if (!this.started) {
      return err('Game has not started');
    }
    if (this.ended) {
      return err('Game has already ended');
    }
    if (envelopes.length === 0) {
      return ok(this.getSnapshot());
    }

    let appended: EventEnvelope[];
    try {
      appended = this.eventStore.appendEnvelopes(envelopes);
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e));
    }

    for (const envelope of appended) {
      this.engine.apply(envelope);
    }

    const ctx = this.buildContext();
    this.pluginHost.forEach((p) => p.onEventsAppended?.(appended, ctx));

    this.processTurnDirectives(appended);

    if (this.engine.isTerminal()) {
      this.ended = true;
      this.timeManager.pause();
      const endCtx = this.buildContext();
      this.pluginHost.forEach((p) =>
        p.onGameEnded?.(this.engine.getWinners(), endCtx),
      );
    }

    const observation = this.buildObservation(appended);
    this.emit(observation);
    return ok(observation.snapshot);
  }

  /**
   * Restore runtime state from a serialized checkpoint.
   */
  static deserializeCheckpoint(
    data: VersionedData,
    engine: GameEngine,
    options?: Omit<GameRuntimeOptions, 'engine' | 'gameId'>,
  ): GameRuntime {
    const checkpoint = runtimeCheckpointSerializer.deserialize(data);
    const eventStore = EventStore.deserialize(checkpoint.eventLog);

    const runtime = new GameRuntime({
      ...options,
      engine,
      gameId: checkpoint.gameId,
      disconnectHoldMs:
        options?.disconnectHoldMs ??
        checkpoint.disconnectHoldMs ??
        DEFAULT_DISCONNECT_HOLD_MS,
    });

    runtime.started = checkpoint.started;
    runtime.ended = checkpoint.ended;
    runtime.phaseId = checkpoint.phaseId;
    runtime.pendingExtraTurn = checkpoint.pendingExtraTurn ?? false;
    runtime.eventStore.load(eventStore.getAll());
    runtime.turnManager.configure(engine.getPlayerSeats());
    runtime.turnManager.restoreState({
      focusPlayerId: checkpoint.focusPlayerId,
      turnIndex: checkpoint.turnIndex,
      eliminatedPlayerIds: checkpoint.eliminatedPlayerIds ?? [],
    });
    runtime.timeManager.restoreDisconnectHolds(
      checkpoint.disconnectHolds ?? [],
    );

    for (const envelope of eventStore.getAll()) {
      engine.apply(envelope);
    }

    runtime.pluginHost.attachAll(runtime);
    return runtime;
  }

  private processTurnDirectives(appended: readonly EventEnvelope[]): void {
    let endTurn = false;
    let skipToPhase: string | undefined;

    for (const event of appended) {
      const d = event.turnDirective;
      if (!d) continue;
      if (d.grantExtraTurn) this.pendingExtraTurn = true;
      if (d.endTurn) endTurn = true;
      if (d.skipToPhase) skipToPhase = d.skipToPhase;
    }

    if (skipToPhase) {
      this.transitionPhase(skipToPhase);
    }

    if (this.ended) {
      return;
    }

    if (endTurn) {
      if (this.pendingExtraTurn) {
        this.turnManager.grantExtraTurn();
        this.pendingExtraTurn = false;
      }
      this.advanceTurn();
    }
  }

  private advanceTurn(): void {
    const prevCtx = this.buildContext();
    this.pluginHost.forEach((p) => p.onTurnEnd?.(prevCtx));

    this.pendingExtraTurn = false;
    this.turnManager.advance();
    this.phaseId = this.requirePhase(0).id;

    const ctx = this.buildContext();
    this.timeManager.startTurn(ctx.focusPlayerId, this.nowFn());
    this.pluginHost.forEach((p) => p.onTurnStart?.(ctx));
  }

  private transitionPhase(to: string): void {
    const from = this.phaseId;
    if (!this.engine.phases.some((p) => p.id === to)) {
      throw new Error(`Unknown phase: ${to}`);
    }
    this.phaseId = to;
    const ctx = this.buildContext();
    this.pluginHost.forEach((p) => p.onPhaseChange?.(from, to, ctx));
  }

  private buildContext(): EngineContext {
    return {
      gameId: this.gameId,
      focusPlayerId: this.turnManager.getFocusPlayerId(),
      phaseId: this.phaseId,
      turnIndex: this.turnManager.getTurnIndex(),
      sequence: this.eventStore.getLastSequence(),
      now: this.nowFn(),
    };
  }

  private enrichSnapshot(base: GameSnapshot, nowMs: number): GameSnapshot {
    return {
      ...base,
      eliminatedPlayerIds: this.turnManager.getEliminatedPlayerIds(),
      disconnectHolds: this.timeManager.getDisconnectHolds(nowMs),
    };
  }

  private project(): GameSnapshot {
    return this.enrichSnapshot(
      this.engine.projectSnapshot(this.buildContext()),
      this.nowFn(),
    );
  }

  private buildObservation(
    appended: readonly EventEnvelope[],
  ): Observation {
    const snapshot = deepFreeze(structuredCloneJson(this.project()));
    return {
      snapshot,
      lastSequence: snapshot.lastSequence,
      focusPlayerId: snapshot.focusPlayerId,
      phaseId: snapshot.phaseId,
      appendedEvents: appended.map((e) => structuredCloneJson(e)),
    };
  }

  private emit(observation: Observation): void {
    for (const listener of this.listeners) {
      listener(observation);
    }
  }

  private requirePhase(index: number) {
    const phase = this.engine.phases[index];
    if (!phase) {
      throw new Error(`Missing phase at index ${index}`);
    }
    return phase;
  }
}

interface RuntimeCheckpointData {
  gameId: string;
  started: boolean;
  ended: boolean;
  phaseId: string;
  turnIndex: number;
  focusPlayerId: string;
  pendingExtraTurn?: boolean;
  eliminatedPlayerIds?: string[];
  disconnectHolds?: Array<{ playerId: string; deadlineMs: number }>;
  disconnectHoldMs?: number;
  eventLog: VersionedData;
}

const runtimeCheckpointSerializer = createSerializable<RuntimeCheckpointData>({
  typeName: 'framework.RuntimeCheckpoint',
  currentVersion: 1,
  toData: (v) => v,
  fromData: (d) => d as RuntimeCheckpointData,
});

function cryptoRandomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `game-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}
