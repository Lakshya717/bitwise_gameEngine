# Bitwise Game Engine

Deterministic in-memory game runtime for board/card games, with Classic Indian **LudoEngine**.

> **AI agents:** start with [AGENTS.md](AGENTS.md) — it explains the whole codebase, constraints, and where to edit.

## Install

```bash
npm install
```

## Scripts

| Script | Purpose |
|--------|---------|
| `npm test` | Run Vitest (22+ tests) |
| `npm run build` | Compile `src/` → `dist/` |
| `npm run typecheck` | TypeScript check |
| `npm run dev:gui` | Temporary Ludo mental-model GUI |

## Quick start

```ts
import { GameRuntime, SeededRandomProvider } from './src/framework/index.js';
import { LudoEngine, LUDO_ACTION } from './src/games/ludo/index.js';

const runtime = new GameRuntime({
  engine: new LudoEngine({ random: new SeededRandomProvider(42) }),
});

runtime.subscribe((obs) => {
  console.log(obs.snapshot.focusPlayerId, obs.snapshot.phaseId);
});

runtime.start();
runtime.submitAction({ type: LUDO_ACTION.rollDice });
const snap = runtime.getSnapshot(); // immutable
```

Consumers interact **only** via `submitAction` and immutable snapshots.

## Layout

```
src/framework/     GameRuntime — turns, phases, event store (game-agnostic)
src/games/ludo/    LudoEngine — complete game (board internal)
examples/          Disposable test GUI
tests/             Vitest
docs/              Full documentation
AGENTS.md          AI agent onboarding
```

## Documentation

| Doc | Description |
|-----|-------------|
| [AGENTS.md](AGENTS.md) | **Start here (AI agents)** |
| [docs/README.md](docs/README.md) | Documentation index |
| [docs/codebase-map.md](docs/codebase-map.md) | Every file explained |
| [docs/development-guide.md](docs/development-guide.md) | Extend, test, debug |
| [docs/architecture.md](docs/architecture.md) | Design and data flow |
| [docs/api-reference.md](docs/api-reference.md) | Public API |

## Out of scope

No WebRTC, networking, multiplayer sync, or backends — those wrap this runtime externally.
