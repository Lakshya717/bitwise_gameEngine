# Temporary Ludo test GUI

**Related:** [AGENTS.md](../AGENTS.md) · Source: `examples/ludo-test-gui/`

Disposable Vite app for manual playtesting. **Not** the production GUI.

## Run

```bash
npm run dev:gui
```

Open `http://localhost:5173`.

## Architecture

```
main.ts
  ├── GameRuntime + LudoEngine(MathRandomProvider)
  ├── runtime.start() / submitAction() only
  ├── runtime.subscribe() → event log footer
  └── render(snapshot) → DOM
```

Imports from `../../src/` (source, not `dist/`).

## UI layout

| Region | Renders |
|--------|---------|
| Left panel | Focus player, phase, dice, controls |
| Main grid | 4 rows × 52 cols — exits, starts, stars colored |
| Side panels | Yards + home stretches from `snapshot.game.tokens` |
| Footer | Appended domain events |

## Interaction rules

- **Start game** → `runtime.start()`
- **Roll dice** → `submitAction({ type: LUDO_ACTION.rollDice })`
- **Move** → click highlighted token → `submitAction({ type: LUDO_ACTION.moveToken, payload: { tokenId } })`

Legal moves come from `snapshot.game.legalMoves` — no direct engine queries.

## Files

| File | Role |
|------|------|
| `index.html` | Shell |
| `main.ts` | Runtime wiring + render loop |
| `styles.css` | Mental-model colors |
| `vite.config.ts` | Minimal Vite config |

## Extending the GUI

- Read only from `GameSnapshot` — never import `domain/`
- All commands through `submitAction`
- Subscribe for reactive updates instead of polling if adding features

## Not for production

Final 2D board projection and polish belong in a separate consumer project.
