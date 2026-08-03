# Documentation index

Standard documentation for humans and AI agents. **Agents: start at [../AGENTS.md](../AGENTS.md).**

## Reading order for new contributors

1. **[../AGENTS.md](../AGENTS.md)** — constraints, commands, where to edit
2. **[architecture.md](architecture.md)** — layers, action pipeline, turn directives
3. **[codebase-map.md](codebase-map.md)** — every file and module dependency
4. **[event-sourcing.md](event-sourcing.md)** — canonical event log, replay
5. **[mental-model.md](mental-model.md)** + **[rules-classic-indian.md](rules-classic-indian.md)** — Ludo domain
6. **[api-reference.md](api-reference.md)** — public contracts
7. **[development-guide.md](development-guide.md)** — extend, test, debug

## Document map

| Document | Audience | Contents |
|----------|----------|----------|
| [../AGENTS.md](../AGENTS.md) | AI agents | Onboarding, rules, quick reference |
| [architecture.md](architecture.md) | All | Framework vs game, OOP boundaries, pipeline |
| [codebase-map.md](codebase-map.md) | All | File-by-file map, dependency graph |
| [development-guide.md](development-guide.md) | Implementers | Add games, modify Ludo, test/debug |
| [event-sourcing.md](event-sourcing.md) | Implementers | Event log, replay, determinism |
| [serialization.md](serialization.md) | Implementers | Versioned payloads, migrations |
| [api-reference.md](api-reference.md) | Consumers | `GameRuntime`, `GameEngine`, Ludo actions |
| [midgame-disconnect-abandon.md](midgame-disconnect-abandon.md) | Consumers / host | Disconnect hold clock, abandon semantics |
| [mental-model.md](mental-model.md) | Game/UI | 4×52 logical grid, token positions |
| [rules-classic-indian.md](rules-classic-indian.md) | Game | Classic Indian Ludo rules |
| [temp-gui.md](temp-gui.md) | UI | Disposable test GUI |

## Repository layout

```
bitwise_gameEngine/
├── AGENTS.md                 ← AI agent entry point
├── README.md                 ← human quick start
├── package.json
├── tsconfig.json
├── tsconfig.build.json
├── vitest.config.ts
├── src/
│   ├── index.ts              ← re-exports framework + ludo
│   ├── framework/            ← reusable runtime (game-agnostic)
│   └── games/
│       └── ludo/             ← Classic Indian LudoEngine
├── tests/                    ← Vitest (not under src/)
├── examples/
│   └── ludo-test-gui/        ← Vite temp GUI
├── docs/                     ← this folder
└── dist/                     ← build output (gitignored)
```

## Public API surface

Only these entry points are intended for external use:

| Import path | Exports |
|-------------|---------|
| `@bitwise/game-engine` | framework + ludo barrel |
| `@bitwise/game-engine/framework` | `GameRuntime`, types, RNG, serialization |
| `@bitwise/game-engine/games/ludo` | `LudoEngine`, `LUDO_ACTION`, map constants |

Everything under `src/games/ludo/domain/` is **internal** unless explicitly re-exported from `src/games/ludo/index.ts`.
