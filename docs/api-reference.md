# API reference

Complete public contract. Internal domain types are intentionally omitted.

**Related:** [architecture.md](architecture.md) · [event-sourcing.md](event-sourcing.md) · [codebase-map.md](codebase-map.md)

---

## Framework

Import: `@bitwise/game-engine/framework` or `src/framework/index.js`

### `GameRuntime`

```ts
interface GameRuntimeOptions {
  gameId?: string;
  engine: GameEngine;
  plugins?: RuntimePlugin[];
  perPlayerMs?: number | null;
  perTurnMs?: number | null;
  /** Wall-clock disconnect hold before auto-abandon. Default `300_000`. */
  disconnectHoldMs?: number;
  now?: () => number;
}
```

| Method | Returns | Notes |
|--------|---------|-------|
| `start()` | `Readonly<GameSnapshot>` | Idempotent guard; emits initial events |
| `submitAction(action)` | `Result<Readonly<GameSnapshot>>` | Primary in-game command entry |
| `markPlayerDisconnected(playerId, nowMs?)` | `void` | Start/restart disconnect hold |
| `clearPlayerDisconnected(playerId)` | `void` | Cancel hold (e.g. reconnect) |
| `abandonPlayer(playerId, reason)` | `Result<Readonly<GameSnapshot>>` | Yard + eliminate; may end game |
| `getSnapshot()` | `Readonly<GameSnapshot>` | Deep-frozen clone |
| `getEventLog()` | `readonly EventEnvelope[]` | Cloned envelopes |
| `subscribe(listener)` | `() => void` | Unsubscribe function |
| `getGameId()` | `string` | |
| `isStarted()` / `isEnded()` | `boolean` | |
| `registerPlugin(plugin)` | `void` | After construction |
| `tickClock(nowMs?)` | `void` | Turn timeout **and** disconnect-hold expiry |
| `serializeCheckpoint()` | `VersionedData` | For persistence |
| `applyRemoteEvents(envelopes)` | `Result<Readonly<GameSnapshot>>` | Apply host-authoritative events (multiplayer clients) |
| `deserializeCheckpoint(data, engine, options?)` | `GameRuntime` | Static factory restoring full runtime state |
| `replayInto(engine)` | `Readonly<GameSnapshot>` | Replay log into fresh engine |

Constant: `DEFAULT_DISCONNECT_HOLD_MS = 300_000`.

Mid-game disconnect/abandon details: [midgame-disconnect-abandon.md](midgame-disconnect-abandon.md).

### `Action`

```ts
interface Action {
  readonly type: string;
  readonly playerId?: PlayerId;   // defaults to focus player
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly requestId?: string;   // network dedup; ignored by runtime
}
```

Rejected if `playerId !== focusPlayerId` (when explicitly set or defaulted).

### `Result<T>`

```ts
type Result<T> = { ok: true; value: T } | { ok: false; error: string };
```

### `GameSnapshot`

```ts
interface GameSnapshot {
  readonly schemaVersion: number;
  readonly gameId: string;
  readonly gameType: string;        // e.g. "ludo.classic"
  readonly focusPlayerId: PlayerId;
  readonly phaseId: string;
  readonly turnIndex: number;
  readonly lastSequence: number;
  readonly terminal: boolean;
  readonly winners: readonly PlayerId[];
  readonly players: readonly PlayerSeat[];
  readonly eliminatedPlayerIds: readonly PlayerId[];
  readonly disconnectHolds: readonly {
    readonly playerId: PlayerId;
    readonly deadlineMs: number;
    readonly remainingMs: number;
  }[];
  readonly game: Readonly<Record<string, unknown>>;  // game-specific
}
```

Snapshot objects are `Object.isFrozen` recursively.

### `Observation`

```ts
interface Observation {
  readonly snapshot: Readonly<GameSnapshot>;
  readonly lastSequence: number;
  readonly focusPlayerId: PlayerId;
  readonly phaseId: string;
  readonly appendedEvents: readonly EventEnvelope[];
}
```

### `GameEngine` (implement for new games)

```ts
interface GameEngine {
  readonly id: string;
  readonly schemaVersion: number;
  readonly phases: readonly PhaseDefinition[];

  getPlayerSeats(): readonly PlayerSeat[];
  createInitialEvents(): DomainEvent[];
  validateAction(action: Action, ctx: EngineContext): Result<void>;
  execute(action: Action, ctx: EngineContext): DomainEvent[];
  createAbandonEvents(
    playerId: PlayerId,
    reason: string,
    ctx: EngineContext,
    options: { remainingActivePlayerIds: readonly PlayerId[] },
  ): DomainEvent[];
  apply(event: EventEnvelope): void;
  projectSnapshot(ctx: EngineContext): GameSnapshot;
  isTerminal(): boolean;
  getWinners(): readonly PlayerId[];
  reset(): void;
}
```

### `EngineContext` (passed to engine methods)

```ts
interface EngineContext {
  readonly gameId: string;
  readonly focusPlayerId: PlayerId;
  readonly phaseId: string;
  readonly turnIndex: number;
  readonly sequence: number;   // last appended sequence
  readonly now: number;
}
```

### `TurnDirective` (on domain events / envelopes)

```ts
interface TurnDirective {
  readonly grantExtraTurn?: boolean;  // queued until endTurn
  readonly skipToPhase?: string;
  readonly endTurn?: boolean;
}
```

### `RandomProvider`

```ts
interface RandomProvider {
  nextInt(minInclusive: number, maxInclusive: number): number;
  getState?(): VersionedData;
  setState?(state: VersionedData): void;
}
```

| Implementation | Use case |
|----------------|----------|
| `SeededRandomProvider(seed)` | Deterministic replay |
| `ScriptedRandomProvider([...])` | Unit tests |
| `MathRandomProvider()` | Non-deterministic demo |

### `RuntimePlugin`

Lifecycle hooks: `onAttach`, `onDetach`, `onTurnStart`, `onTurnEnd`, `onPhaseChange`, `onEventsAppended`, `onGameEnded`. No game verbs.

---

## Ludo

Import: `@bitwise/game-engine/games/ludo` or `src/games/ludo/index.js`

### `LudoEngine`

```ts
interface LudoEngineOptions {
  random: RandomProvider;
  playerNames?: Partial<Record<LudoColor, string>>;
}
```

Pass instance to `new GameRuntime({ engine })`. The engine is **not** interacted with directly during play.

### Player IDs and turn order

`red` (0) → `green` (1) → `yellow` (2) → `blue` (3)

### Phases

| ID | Label | Legal action |
|----|-------|--------------|
| `roll` | Roll dice | `ludo.rollDice` |
| `move` | Move token | `ludo.moveToken` |

Phase transitions via `ludo.phaseHint` events with `skipToPhase`.

### Actions

| Constant | Value | Phase | Payload |
|----------|-------|-------|---------|
| `LUDO_ACTION.rollDice` | `ludo.rollDice` | `roll` | — |
| `LUDO_ACTION.moveToken` | `ludo.moveToken` | `move` | `{ tokenId: string }` |

Token IDs: `{color}-{0..3}` e.g. `red-0`, `green-2`.

### Example session

```ts
runtime.start();
runtime.submitAction({ type: LUDO_ACTION.rollDice });
// snapshot.phaseId === 'move', legal moves in snapshot.game.legalMoves
runtime.submitAction({
  type: LUDO_ACTION.moveToken,
  payload: { tokenId: 'red-0' },
});
// back to phase 'roll' if turn ended; focus may stay if extra turn
```

### Snapshot `game` section

```ts
interface LudoGameSnapshot {
  diceFace: number | null;
  consecutiveSixes: number;
  maxConsecutiveSixes: number;  // 3
  legalMoves: Array<{
    tokenId: string;
    from: TokenPos;
    to: TokenPos;
    captures: string[];
  }>;
  tokens: Array<{
    id: string;
    color: LudoColor;
    position: TokenPos;
  }>;
  map: {
    trackLength: 52;
    homeLength: 5;
    tokensPerPlayer: 4;
    colors: LudoColor[];
    startIndex: Record<LudoColor, number>;
    exitIndex: Record<LudoColor, number>;
    starIndices: number[];
  };
}

type TokenPos =
  | { kind: 'yard' }
  | { kind: 'track'; index: number }
  | { kind: 'home'; step: number }
  | { kind: 'finished' };
```

### Domain events (event log)

See [event-sourcing.md](event-sourcing.md) for envelope format.

| Event type | Payload keys | Turn directive |
|------------|--------------|----------------|
| `ludo.gameStarted` | `colors`, `map` | — |
| `ludo.diceRolled` | `playerId`, `face`, `consecutiveSixes` | `grantExtraTurn` if 6 (not 3rd) |
| `ludo.turnForfeited` | `playerId`, `reason`, `face?` | `endTurn` |
| `ludo.phaseHint` | `phase` | `skipToPhase` |
| `ludo.tokenMoved` | `playerId`, `tokenId`, `from`, `to`, `isSix` | — |
| `ludo.tokenCaptured` | `tokenId`, `byTokenId`, `byPlayerId` | `grantExtraTurn` |
| `ludo.tokenFinished` | `tokenId`, `playerId` | — |
| `ludo.playerWon` | `playerId`, `reason?` | — |
| `ludo.playerAbandoned` | `playerId`, `reason`, `tokensReturnedToYard`, `clearTurnState` | — |

Move actions always end with `ludo.phaseHint` + `endTurn`.

### Exported map constants

`TRACK_LENGTH`, `HOME_LENGTH`, `LUDO_COLORS`, `START_INDEX`, `EXIT_INDEX`, `STAR_INDICES`, `isSafeTrackIndex`, `LudoColor`

**Not exported:** `Board`, `Token`, `Dice`, `ClassicRules`
