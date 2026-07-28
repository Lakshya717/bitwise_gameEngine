# Architecture

**Related:** [codebase-map.md](codebase-map.md) · [AGENTS.md](../AGENTS.md) · [event-sourcing.md](event-sourcing.md)

## Purpose

Reusable **deterministic game runtime** for in-memory board/card games. First game: Classic Indian Ludo.

Designed so a future multiplayer layer can wrap `GameRuntime` without changing game logic. This repo has **no networking code**.

## Layers

| Layer | Path | Owns | Must NOT own |
|-------|------|------|--------------|
| Framework | `src/framework/` | Lifecycle, turns, phases, clocks, event store, plugins, serialization | Dice, tokens, rules, any game domain |
| Game engine | `src/games/ludo/` | Board, rules, players, movement, dice, win conditions | Networking, RTC, framework lifecycle |
| Consumer | `examples/`, future GUIs | UI, action submission, snapshot rendering | Game rules, turn logic |

## Class relationships

```mermaid
classDiagram
  class GameRuntime {
    +start()
    +submitAction(action)
    +getSnapshot()
    +subscribe(listener)
  }
  class GameEngine {
    <<interface>>
    +validateAction()
    +execute()
    +apply()
    +projectSnapshot()
  }
  class LudoEngine {
    -Board board
    -Dice dice
    +execute()
    +apply()
  }
  class EventStore {
    +append()
    +getAll()
  }
  class TurnManager {
    +advance()
    +grantExtraTurn()
  }
  GameRuntime --> GameEngine : hosts
  GameRuntime --> EventStore
  GameRuntime --> TurnManager
  LudoEngine ..|> GameEngine
  LudoEngine --> Board : internal
  LudoEngine --> Dice : internal
```

## Public interaction boundary

```
Consumer
   │ submitAction(Action)
   ▼
GameRuntime ──────────────────────────────┐
   │ validate turn/phase                  │
   ▼                                      │ getSnapshot()
GameEngine.validateAction                 │ subscribe(Observation)
   ▼                                      ▼
GameEngine.execute → DomainEvent[]     Immutable GameSnapshot
   ▼
EventStore.append → EventEnvelope[]
   ▼
GameEngine.apply (each envelope)
   ▼
TurnDirective processing
   ▼
GameEngine.projectSnapshot → deepFreeze
```

**No other public gameplay methods exist.**

## GameEngine contract

Every game implements the same lifecycle:

| Phase | Method | Side effects |
|-------|--------|--------------|
| Setup | `reset()` | Clear aggregate |
| Start | `createInitialEvents()` | Return seed events |
| Command | `validateAction()` | Read-only check |
| Command | `execute()` | Return events; avoid mutating if possible |
| Fold | `apply(envelope)` | Mutate aggregate (live + replay) |
| Read | `projectSnapshot(ctx)` | Return frozen view |
| End | `isTerminal()`, `getWinners()` | Query terminal state |

Runtime owns `focusPlayerId`, `phaseId`, `turnIndex`. Engine reads them via `EngineContext`.

## OOP principles enforced

- **Encapsulation:** `Board`, `Token`, `Dice` are not exported from the ludo package
- **Cohesion:** Ludo rules in `src/games/ludo/domain/`; turn fairness in framework
- **Coupling:** Framework never imports games; games import framework types only
- **Composition:** `GameRuntime` composes managers; no deep inheritance trees

## Turn directives (framework ↔ game protocol)

Games communicate turn intent through event metadata, not framework callbacks:

```ts
interface TurnDirective {
  grantExtraTurn?: boolean;
  skipToPhase?: string;
  endTurn?: boolean;
}
```

Ludo examples:

- Roll 6 → `grantExtraTurn` on `diceRolled`; `endTurn` after move
- Capture → `grantExtraTurn` on `tokenCaptured`
- Roll with no moves → `endTurn` on `turnForfeited`
- After roll with moves → `skipToPhase: 'move'`

## Plugins

`RuntimePlugin` provides cross-cutting hooks (logging, analytics, clock policies).  
**Dice is not a plugin.** Randomness is injected into game engines via `RandomProvider`.

## Event sourcing

See [event-sourcing.md](event-sourcing.md). Summary: log is truth; snapshots are derived.

## Extension point: new games

Add `src/games/<name>/<Name>Engine.ts` implementing `GameEngine`. Register in `package.json` exports. Do not modify framework for game-specific behavior.

See [development-guide.md](development-guide.md).
