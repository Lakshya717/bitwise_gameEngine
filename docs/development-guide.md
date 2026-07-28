# Development guide

How to extend, modify, test, and debug this codebase. For agents: read [../AGENTS.md](../AGENTS.md) first.

## Prerequisites

- Node.js ≥ 18
- npm

## Workflow

```bash
npm install
npm test              # run after every logical change
npm run typecheck     # catch TS errors
npm run build         # verify dist emit
```

Use `npm run test:watch` during active development.

## Adding a new game

Create `src/games/<name>/` following the Ludo layout:

```
src/games/<name>/
├── <Name>Engine.ts      # implements GameEngine
├── index.ts             # public exports only
├── actions/types.ts     # ACTION / EVENT / PHASE constants
└── domain/              # internal aggregates (not exported)
```

### Implement `GameEngine`

```ts
class MyEngine implements GameEngine {
  readonly id = 'mygame.v1';
  readonly schemaVersion = 1;
  readonly phases = [{ id: 'main' }];

  getPlayerSeats(): readonly PlayerSeat[] { /* ... */ }
  createInitialEvents(): DomainEvent[] { /* ... */ }
  validateAction(action, ctx): Result<void> { /* ... */ }
  execute(action, ctx): DomainEvent[] { /* return events, minimal mutation */ }
  apply(event: EventEnvelope): void { /* fold into aggregate */ }
  projectSnapshot(ctx): GameSnapshot { /* deepFreeze */ }
  isTerminal(): boolean { /* ... */ }
  getWinners(): readonly PlayerId[] { /* ... */ }
  reset(): void { /* ... */ }
}
```

### Wire into package

1. Add export path in `package.json` → `exports`
2. Re-export from `src/index.ts` if desired
3. Add `tests/<name>-integration.test.ts`
4. Document actions/events in `docs/api-reference.md`

### Rules for new games

- Inject `RandomProvider` if randomness is needed — never add dice to framework
- Emit `turnDirective` on domain events for turn control:
  - `skipToPhase` — change phase within same turn
  - `endTurn` — pass focus (after move resolves)
  - `grantExtraTurn` — queued until paired `endTurn`
- Never expose internal domain objects in `index.ts`
- All consumer interaction goes through `GameRuntime.submitAction`

## Modifying Ludo

| Change | Files |
|--------|-------|
| Track indices / safe spots | `domain/LogicalMap.ts` + `tests/ludo-map.test.ts` |
| Movement math | `domain/ClassicRules.ts` |
| Capture / legal moves | `domain/Board.ts` |
| Turn flow (roll/move/win) | `LudoEngine.ts` |
| Action/event names | `actions/types.ts` + docs |
| Snapshot fields | `LudoEngine.projectSnapshot` |

After rule changes, update:

- `docs/rules-classic-indian.md`
- `docs/mental-model.md` (if map changes)
- Integration tests

## Testing

### Deterministic dice

```ts
import { ScriptedRandomProvider } from '../src/framework/index.js';

const random = new ScriptedRandomProvider([6, 1, 3]); // rolls in order
const engine = new LudoEngine({ random });
const runtime = new GameRuntime({ engine, gameId: 'test' });
runtime.start();
```

### Integration test template

```ts
const result = runtime.submitAction({ type: LUDO_ACTION.rollDice });
expect(result.ok).toBe(true);
if (!result.ok) return;
expect(result.value.phaseId).toBe('move');
```

Always check `result.ok` before reading `result.value`.

### Board fixture setup

Tests may apply synthetic envelopes directly to the hosted engine for setup:

```ts
engine.apply({
  schemaVersion: 1,
  type: 'ludo.tokenMoved',
  sequence: 99,
  gameId: 'test',
  timestamp: 0,
  payload: { /* ... */ },
});
```

This bypasses `submitAction` for **test setup only** — production consumers must not do this.

### Replay assertion

```ts
const original = runtime.getSnapshot();
const replayEngine = new LudoEngine({ random: new ScriptedRandomProvider([1]) });
runtime.replayInto(replayEngine);
// Compare game sections
```

## Debugging checklist

| Symptom | Likely cause |
|---------|----------------|
| Action rejected "not your turn" | `playerId` mismatch or wrong focus |
| Action rejected wrong phase | Submit roll in `move` or vice versa |
| Turn doesn't advance | Missing `turnDirective.endTurn` on final event of action |
| Extra turn not granted | `grantExtraTurn` without subsequent `endTurn` in same action batch |
| Snapshot mutable | Missing `deepFreeze` in `projectSnapshot` |
| Replay mismatch | `apply` doesn't match `execute` effects; or RNG not deterministic |
| Import error in tests | Use `.js` extension; path from `tests/` → `../src/...` |

## TypeScript notes

- `"module": "ESNext"`, `"moduleResolution": "bundler"`
- Relative imports require **`.js` extension** (TypeScript ESM convention)
- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` enabled
- Optional properties: use spread `...(x ? { key: x } : {})` not `key: undefined`

## GUI development

Temp GUI: `examples/ludo-test-gui/`. Rules:

- Read state from `runtime.getSnapshot()` or `subscribe`
- Send commands via `runtime.submitAction` only
- Do not import from `domain/` directly

Run: `npm run dev:gui`

## Serialization / migrations

When changing event payloads or snapshot shape:

1. Bump `schemaVersion` on affected type
2. Register migration in `MigrationRegistry` (see `serialization/index.ts`)
3. Document in `docs/serialization.md`
4. Add round-trip test

## What not to build in this repo

- Network transport, WebRTC, room sync
- Server/API layer
- Production UI framework
- Persistence layer beyond checkpoint serialization helpers

Those belong in a separate multiplayer/GUI layer that wraps `GameRuntime`.
