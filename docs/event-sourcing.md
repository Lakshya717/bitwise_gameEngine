# Event sourcing

**Related:** [architecture.md](architecture.md) · [api-reference.md](api-reference.md) · [serialization.md](serialization.md)

## Source of truth

The append-only **event log** (`EventStore` in `src/framework/events/EventStore.ts`) is canonical.  
Mutable game state exists only inside `GameEngine` aggregates and is rebuilt by folding events.

Snapshots (`GameSnapshot`) are **projections** — never authoritative.

## Live path

```
Action
  → validateAction
  → execute → DomainEvent[]
  → EventStore.append → EventEnvelope[] (monotonic sequence)
  → apply(event) for each envelope
  → process TurnDirective on runtime
  → projectSnapshot → deepFreeze → Observation
```

## Replay

```ts
const fresh = new LudoEngine({ random: new ScriptedRandomProvider([1]) });
const replayed = runtime.replayInto(fresh);
// replayed.game.tokens === runtime.getSnapshot().game.tokens
```

Replay calls `engine.apply` for every envelope in order. It does **not** re-execute actions or re-roll dice.

### Determinism requirements

| Requirement | How |
|-------------|-----|
| Same events | Identical event log |
| Same RNG sequence | `SeededRandomProvider` or `ScriptedRandomProvider` with same seed/values |
| Same action order | Identical `submitAction` sequence |

Wall-clock `timestamp` on envelopes is **not** authoritative for game logic.

## Envelope shape

```ts
interface EventEnvelope {
  schemaVersion: number;       // envelope wrapper version (currently 1)
  type: string;                // e.g. "ludo.tokenMoved"
  sequence: number;            // 0-based, monotonic
  gameId: string;
  timestamp: number;           // from runtime.now(); observability only
  payload: Readonly<Record<string, unknown>>;
  turnDirective?: TurnDirective;
}
```

Domain events (`DomainEvent`) are pre-envelope: same fields except `sequence`, `gameId`, `timestamp`.

Helper to create domain events:

```ts
import { domainEvent } from '@bitwise/game-engine/framework';

domainEvent('ludo.diceRolled', { playerId: 'red', face: 6 }, {
  turnDirective: { grantExtraTurn: true },
});
```

## Turn directive semantics

Processed by `GameRuntime` after all envelopes from one `submitAction` are applied:

| Directive | Behavior |
|-----------|----------|
| `skipToPhase` | Change `phaseId` immediately (same turn, same focus) |
| `grantExtraTurn` | Set `pendingExtraTurn = true` (accumulates across events) |
| `endTurn` | If `pendingExtraTurn`, grant extra; else advance focus; reset phase to first |

**Important:** A roll of 6 emits `grantExtraTurn` on `dudo.diceRolled`, but the extra turn is only honored when `endTurn` fires (after move or forfeit).

## Ludo event catalog

Full list with typical ordering per action:

### `start()` → initial

1. `ludo.gameStarted`

### `submitAction({ type: rollDice })`

Typical sequences:

**Normal roll with moves:**
1. `ludo.diceRolled`
2. `ludo.phaseHint` (`skipToPhase: move`)

**No legal moves:**
1. `ludo.diceRolled`
2. `ludo.turnForfeited` (`endTurn`)

**Third consecutive six:**
1. `ludo.diceRolled` (may include `grantExtraTurn` — ignored due to forfeit)
2. `ludo.turnForfeited` (`endTurn`)

### `submitAction({ type: moveToken })`

1. `ludo.tokenMoved`
2. `ludo.tokenCaptured` (0..n, each with `grantExtraTurn`)
3. `ludo.tokenFinished` (if landing on finish)
4. `ludo.playerWon` (if all 4 tokens finished)
5. `ludo.phaseHint` (`endTurn`)

## Observation contract

```ts
runtime.subscribe((obs: Observation) => {
  obs.snapshot;          // frozen GameSnapshot
  obs.appendedEvents;    // envelopes from this action (or start)
});
```

Consumers must treat both as read-only. Never hold references expecting mutation.

## Checkpoint serialization

```ts
const checkpoint = runtime.serializeCheckpoint();
// VersionedData: framework.RuntimeCheckpoint
// Contains: gameId, phaseId, focusPlayerId, turnIndex, eventLog (framework.EventLog)

const restored = GameRuntime.deserializeCheckpoint(checkpoint, freshEngine);
```

## Multiplayer sync (host-authoritative)

For P2P layers wrapping this runtime:

| Role | API |
|------|-----|
| **Host** | `submitAction` → broadcast `observation.appendedEvents` |
| **Client** | `applyRemoteEvents(envelopes)` — never call `submitAction` for remote play |
| **Late join / reconnect** | `deserializeCheckpoint` or catch-up via missing envelopes |

Clients call `start()` locally after `game.start` (same `gameId` + engine config), then apply deltas from sequence `> 0`. Initial sequence-0 events are not re-broadcast.

`applyRemoteEvents` validates monotonic `sequence` and processes `turnDirective` identically to `submitAction`.

## `apply` must mirror `execute`

Every state change in `execute` must be reproducible in `apply`. If they diverge, replay breaks. When adding events, update both methods and add a replay test.
