# Codebase map

Complete file reference. Use with [architecture.md](architecture.md) and [development-guide.md](development-guide.md).

## Dependency graph

```mermaid
flowchart TB
  subgraph consumers [Consumers]
    GUI[examples/ludo-test-gui]
    Tests[tests/]
  end
  subgraph games [src/games/ludo]
    LE[LudoEngine.ts]
    Board[domain/Board.ts]
    Rules[domain/ClassicRules.ts]
    Dice[domain/Dice.ts]
    Map[domain/LogicalMap.ts]
    Token[domain/Token.ts]
    ActTypes[actions/types.ts]
  end
  subgraph framework [src/framework]
    RT[runtime/GameRuntime.ts]
    ES[events/EventStore.ts]
    TM[turns/TurnManager.ts]
    CLK[time/TimeManager.ts]
    PH[plugins/PluginHost.ts]
    SER[serialization/index.ts]
    RNG[random/RandomProvider.ts]
    Types[types.ts]
  end
  GUI --> RT
  Tests --> RT
  Tests --> LE
  RT --> ES
  RT --> TM
  RT --> CLK
  RT --> PH
  RT --> Types
  LE --> Board
  LE --> Dice
  LE --> ActTypes
  LE --> Types
  LE --> ES
  LE --> SER
  Board --> Rules
  Board --> Map
  Board --> Token
  Dice --> RNG
  Dice --> Types
```

## Root

| File | Purpose |
|------|---------|
| `package.json` | npm scripts, exports map (`./framework`, `./games/ludo`) |
| `tsconfig.json` | Dev/typecheck config; includes tests + examples |
| `tsconfig.build.json` | Emit `dist/` from `src/` only |
| `vitest.config.ts` | Test glob: `src/**/*.test.ts`, `tests/**/*.test.ts` |
| `AGENTS.md` | AI agent onboarding (read first) |
| `README.md` | Human quick start |

## `src/index.ts`

Re-exports `./framework/index.js` and `./games/ludo/index.js`. Root package entry.

---

## Framework — `src/framework/`

Game-agnostic runtime. **Must not import from `src/games/`.**

### `types.ts`

Core contracts:

| Type | Role |
|------|------|
| `Action` | Consumer command: `{ type, playerId?, payload? }` |
| `DomainEvent` | Game intent before envelope wrapping |
| `EventEnvelope` | Persisted event with `sequence`, `gameId`, `timestamp` |
| `TurnDirective` | `grantExtraTurn`, `endTurn`, `skipToPhase` — runtime interprets these |
| `GameEngine` | Interface every game implements |
| `GameSnapshot` | Frozen read model; game-specific data in `.game` |
| `Observation` | Snapshot + appended events for subscribers |
| `RandomProvider` | `nextInt(min, max)` — injected into games, not framework |
| `RuntimePlugin` | Lifecycle hooks only |

### `runtime/GameRuntime.ts`

**Composition root.** Public methods:

- `start()` — reset, initial events, first turn
- `submitAction(action)` — sole command entry
- `getSnapshot()` / `getEventLog()` / `subscribe()`
- `tickClock()` — optional turn timers
- `serializeCheckpoint()` / `replayInto(engine)`

Internal collaborators: `EventStore`, `TurnManager`, `TimeManager`, `PluginHost`.

**Turn directive handling:** `grantExtraTurn` accumulates in `pendingExtraTurn` until an event with `endTurn` fires; then extra turn is granted before advancing focus.

### `events/EventStore.ts`

Append-only log. `append(domainEvents, timestamp)` → `EventEnvelope[]`.  
Helper: `domainEvent(type, payload, { turnDirective? })`.  
Serializable as `framework.EventLog`.

### `turns/TurnManager.ts`

Round-robin focus across `PlayerSeat[]`. Supports `grantExtraTurn()` and `eliminate(playerId)`.

### `time/TimeManager.ts`

Optional per-turn / per-player clocks. Framework-only; games do not depend on it.

### `plugins/PluginHost.ts`

Registers `RuntimePlugin` instances; invokes lifecycle hooks.

### `serialization/index.ts`

- `createSerializable`, `MigrationRegistry`, `deepFreeze`, `structuredCloneJson`
- Versioned `{ schemaVersion, type, data }` envelopes

### `random/RandomProvider.ts`

| Class | Use |
|-------|-----|
| `SeededRandomProvider` | Deterministic replay (mulberry32) |
| `ScriptedRandomProvider` | Tests — fixed dice sequence |
| `MathRandomProvider` | Non-deterministic (GUI demo) |

### `index.ts`

Public framework barrel export.

---

## Ludo game — `src/games/ludo/`

Complete game implementation. Implements `GameEngine`.

### `LudoEngine.ts`

**Single public class for the game.** Constructor options: `random`, `playerNames?`, `activeColors?`, `playerCount?` (2–4 players; default all four). `getPlayerSeats()` returns only active colors — drives `TurnManager` rotation.

Owns:

- `Board` (private)
- `Dice` (private, uses injected `RandomProvider`)
- Internal state: `diceFace`, `consecutiveSixes`, `legalMoves`, `winners`

| Method | When called |
|--------|-------------|
| `validateAction` | Before execute; phase + legality checks |
| `execute` | Returns `DomainEvent[]` (does not mutate for consumers) |
| `apply` | Folds one envelope into aggregate (live + replay) |
| `projectSnapshot` | Builds frozen `GameSnapshot` with `game` section |

Phases: `roll` → `move` (via `ludo.phaseHint` + `skipToPhase`).

### `actions/types.ts`

Constants:

```
LUDO_ACTION: ludo.rollDice | ludo.moveToken
LUDO_EVENT:  ludo.gameStarted | ludo.diceRolled | ludo.turnForfeited |
             ludo.tokenMoved | ludo.tokenCaptured | ludo.tokenFinished |
             ludo.playerWon | ludo.phaseHint
LUDO_PHASE:  roll | move
```

### `domain/LogicalMap.ts`

4×52 mental model constants:

- `EXIT_INDEX`: red 0, green 13, yellow 26, blue 39
- `START_INDEX`: red 1, green 14, yellow 27, blue 40
- `STAR_INDICES`: 9, 22, 35, 48
- `HOME_LENGTH`: 5
- `defaultActiveLudoColors(playerCount)`, `normalizeActiveLudoColors`, `resolveActiveLudoColors`

### `domain/Token.ts`

`TokenPos` union: `yard | track | home | finished`.  
`Token` class (internal). IDs: `{color}-{0..3}` e.g. `red-0`.

### `domain/ClassicRules.ts`

Pure movement logic: `projectMove(color, pos, dice)` → `{ ok, next?, landingTrackIndex? }`.  
No side effects.

### `domain/Board.ts`

Internal aggregate: 16 tokens, legal move computation, capture detection.  
`getLegalMoves(color, dice)` uses `ClassicRules` + occupancy.

### `domain/Dice.ts`

Wraps `RandomProvider`; `roll()` → 1..6.

### `index.ts`

Public exports: `LudoEngine`, `LUDO_*` constants, map helpers, `LudoColor` type.  
**Does not export** `Board`, `Token`, `Dice`, `ClassicRules`.

---

## Tests — `tests/`

| File | Covers |
|------|--------|
| `framework.test.ts` | Serialization, EventStore |
| `ludo-map.test.ts` | LogicalMap indices, ClassicRules movement |
| `ludo-integration.test.ts` | Full flows via `submitAction`, capture, home, win, replay |

**Pattern:** construct `GameRuntime` + `LudoEngine` + `ScriptedRandomProvider`, call `submitAction` only.

---

## Example — `examples/ludo-test-gui/`

| File | Purpose |
|------|---------|
| `index.html` | Shell |
| `main.ts` | Wires `GameRuntime` + `LudoEngine`; renders 4×52 grid from snapshot |
| `styles.css` | Mental-model colors (rows, exits, starts, stars) |

Imports from `../../src/...` (not built `dist/`). Run: `npm run dev:gui`.

---

## Build output — `dist/`

Generated by `npm run build`. Mirrors `src/` structure. Do not edit manually.
