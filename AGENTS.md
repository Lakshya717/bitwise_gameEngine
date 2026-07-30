# Agent onboarding — read this first

This file is the **primary entry point** for AI agents (Cursor, Codex, etc.) working in this repository. Read it before making changes.

## What this repo is

**Deterministic in-memory game runtime** for board/card games, with **Classic Indian Ludo** as the first game implementation.

| Layer | Path | Role |
|-------|------|------|
| Framework | `src/framework/` | Game-agnostic runtime: turns, phases, clocks, event store, plugins, serialization |
| Game | `src/games/ludo/` | `LudoEngine` — complete Ludo (board, rules, dice, win conditions) |
| Example consumer | `examples/ludo-test-gui/` | Disposable test GUI; uses `submitAction` only |
| Tests | `tests/` | Vitest unit + integration tests |
| Docs | `docs/` | Full reference (see [docs/README.md](docs/README.md)) |

**Package name (npm):** `@bitwise/game-engine`  
**Repo folder:** `bitwise_gameEngine`

## Non-negotiable design rules

1. **Consumers interact only via `GameRuntime.submitAction(action)`** and read **immutable snapshots** (`getSnapshot`, `subscribe`). Never expose game verbs like `rollDice()`, `moveToken()`, or `getMovableTokens()` on public APIs.
2. **Event sourcing:** the append-only event log is canonical. Snapshots are projections from replaying events through `GameEngine.apply`.
3. **`LudoEngine` owns the entire game.** The board (`Board`) is an internal domain object, not a framework plugin.
4. **Dice/RNG belongs inside game engines** via injected `RandomProvider`. There is no `DicePlugin` in the framework.
5. **Framework has zero knowledge** of WebRTC, networking, or multiplayer sync. The sibling repo [`bitwise_webRTC`](../bitwise_webRTC) wraps this layer — see its [AGENTS.md](../bitwise_webRTC/AGENTS.md).
6. **Strict encapsulation:** never return mutable internal aggregates to consumers. Use `deepFreeze` on snapshots.
7. **Framework never imports games.** Games import framework contracts only.

## Commands (run before finishing work)

```bash
npm install          # first time
npm test             # must pass
npm run typecheck    # must pass
npm run build        # compiles src/ → dist/
npm run dev:gui      # temp Ludo GUI at http://localhost:5173
```

## Minimal usage pattern

```ts
import { GameRuntime, SeededRandomProvider } from './src/framework/index.js';
import { LudoEngine, LUDO_ACTION } from './src/games/ludo/index.js';

const runtime = new GameRuntime({
  engine: new LudoEngine({ random: new SeededRandomProvider(42) }),
});

runtime.start();
runtime.submitAction({ type: LUDO_ACTION.rollDice });
const snap = runtime.getSnapshot(); // frozen; legal moves in snap.game.legalMoves
```

## Action pipeline (memorize this)

```
submitAction(action)
  → runtime: focus player + phase guard
  → engine.validateAction(action, ctx)
  → engine.execute(action, ctx) → DomainEvent[]
  → EventStore.append → EventEnvelope[] (sequenced)
  → engine.apply(each envelope)
  → runtime: process TurnDirective (extraTurn / endTurn / skipToPhase)
  → engine.projectSnapshot(ctx) → deepFreeze → subscribers
```

## Where to change what

| Task | Start here |
|------|------------|
| Add a new game | [docs/development-guide.md](docs/development-guide.md) § "Adding a new game" |
| Change Ludo rules / movement | `src/games/ludo/domain/ClassicRules.ts`, `Board.ts` |
| Change physical board mapping (15×15) | `src/games/ludo/domain/PhysicalMap.ts` |
| Change Ludo turn flow / events | `src/games/ludo/LudoEngine.ts`, `actions/types.ts` |
| Change turn fairness / phases | `src/framework/runtime/GameRuntime.ts`, `turns/TurnManager.ts` |
| Change event log / replay | `src/framework/events/EventStore.ts` |
| Change snapshot shape | `GameEngine.projectSnapshot` in the relevant game engine |
| Add tests | `tests/` — use `ScriptedRandomProvider` for deterministic dice |
| Temp GUI | `examples/ludo-test-gui/main.ts` |

## Ludo quick reference

- **Actions:** `ludo.rollDice` (phase `roll`), `ludo.moveToken` + `{ tokenId }` (phase `move`)
- **Players:** `red` → `green` → `yellow` → `blue` (turn order when all four active)
- **Variable players:** `LudoEngine({ playerCount: 2 })` or `{ activeColors: ['red', 'green'] }` — only those colors get seats and turns
- **Track:** 52 cells; exits at 0/13/26/39; starts at 1/14/27/40; stars at 9/22/35/48
- **Home stretch:** 5 tiles per color, separate from the 52-loop
- **Rules:** see [docs/rules-classic-indian.md](docs/rules-classic-indian.md)

## Test patterns

- **Deterministic dice:** `ScriptedRandomProvider([6, 1, 3, ...])`
- **Integration tests:** always go through `GameRuntime.submitAction`, not direct engine methods
- **Fixture setup:** tests may call `engine.apply(envelope)` on the hosted engine for board setup (see `tests/ludo-integration.test.ts`)
- **Replay check:** `runtime.replayInto(freshEngine)` must match token state

## Import conventions

- TypeScript ESM with **`.js` extensions** in relative imports (e.g. `'./Board.js'`)
- Public exports: `src/index.ts`, `src/framework/index.ts`, `src/games/ludo/index.ts`
- Built output: `dist/` (do not edit by hand)

## Documentation index

| Doc | Purpose |
|-----|---------|
| [docs/README.md](docs/README.md) | Full doc map and reading order |
| [docs/codebase-map.md](docs/codebase-map.md) | Every source file explained |
| [docs/development-guide.md](docs/development-guide.md) | How to extend, test, and debug |
| [docs/architecture.md](docs/architecture.md) | Layer boundaries and data flow |
| [docs/event-sourcing.md](docs/event-sourcing.md) | Event log, replay, determinism |
| [docs/api-reference.md](docs/api-reference.md) | Public types and methods |
| [docs/mental-model.md](docs/mental-model.md) | 4×52 Ludo grid |
| [docs/rules-classic-indian.md](docs/rules-classic-indian.md) | Ludo ruleset |
| [docs/serialization.md](docs/serialization.md) | Versioned payloads and migrations |
| [docs/temp-gui.md](docs/temp-gui.md) | Example GUI |

## Common mistakes to avoid

- Adding Ludo-specific logic to `src/framework/`
- Exposing `Board`, `Token`, or `Dice` from the public game package export
- Mutating snapshots returned from `getSnapshot()`
- Using `MathRandomProvider` in tests that need reproducibility
- Forgetting `turnDirective.endTurn` on events that should pass the turn
- Forgetting `turnDirective.grantExtraTurn` is deferred until `endTurn` fires

## Out of scope (do not implement here)

- WebRTC / networking / multiplayer sync (see [`bitwise_webRTC`](../bitwise_webRTC))
- Production GUI / 2D board rendering — note: the *pure* 15×15 coordinate projection lives here (`src/games/ludo/domain/PhysicalMap.ts`); pixels, themes, and DOM stay in consumer apps
- Backend services / persistence beyond serialization helpers
- Non–Classic-Indian Ludo variants (unless explicitly requested)
