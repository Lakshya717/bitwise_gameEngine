<!-- CMS fields — copy into the Add post form -->
<!-- Title: The board is a lie: building a deterministic Ludo kernel -->
<!-- Slug: bitwise-game-engine -->
<!-- Summary: How @bitwise/game-engine turns a physical Ludo board into a 4×52 logical map, an event-sourced runtime, and a one-verb API — so UI and networking never own the rules. -->
<!-- External url: (repo or demo URL) -->
<!-- Body starts below -->

# The board is a lie: building a deterministic Ludo kernel

A Ludo board looks like a picture: yards in the corners, a cross of colored lanes, a ring of squares around the center. You move tokens clockwise, duck into your own home stretch, and try not to get sent back to the yard. That picture is what players see. It is a terrible thing to treat as the source of truth in software.

This essay is about `@bitwise/game-engine` — a TypeScript package that separates **what the rules mean** from **how a board is drawn** and **how peers sync**. The first shipped game is Classic Indian Ludo. The interesting part is not “we wrote Ludo.” It is how linearizing the board, event-sourcing every fact, and exposing a one-verb public API keep the kernel thin enough that a WebRTC host can wrap it without rewriting turns, dice, or captures.

---

## What problem this is solving

Board-game code tends to sprawl in the wrong places. GUIs start calling `rollDice()` and mutating token arrays. Network layers invent their own “current turn” flags. Tests become flaky because `Math.random` and wall clocks leak into rules. Late join and reconnect force awkward full-state dumps that disagree with what already happened.

The kernel here draws a hard line:

- **Consumers** may only play via `GameRuntime.submitAction(action)` and read **immutable** snapshots (`getSnapshot` / `subscribe`).
- There are **no** public game verbs like `rollDice()`, `moveToken()`, or `getMovableTokens()`. Legal moves live *inside* the snapshot after a roll.
- The append-only **event log** is canonical. Snapshots are projections. Replay folds the same events; it never re-executes actions or re-rolls dice.
- The framework (`GameRuntime`, turns, phases, clocks, `EventStore`) never imports Ludo. `LudoEngine` owns board, rules, dice, and win conditions. Networking stays in a sibling layer.

In other words: UI paints; the host (or local demo) submits intents; the engine turns intents into facts; everyone else applies facts.

---

## How play actually works

One pipeline, every time:

```
submitAction
  → runtime: focus player + phase guard
  → engine.validateAction
  → engine.execute → DomainEvent[]     // RNG happens here (host path only)
  → EventStore.append → EventEnvelope[]  // sequence, gameId, timestamp
  → engine.apply (each envelope)         // same fold as replay
  → process TurnDirective (extra turn / end turn / skip phase)
  → projectSnapshot → deepFreeze → subscribers
```

Ludo’s public vocabulary is tiny: `ludo.rollDice` in phase `roll`, and `ludo.moveToken` with a `tokenId` in phase `move`. After a roll with moves, the snapshot’s `game.legalMoves` tells the UI what is legal. After a move, events may include captures, finishes, and a `phaseHint` that ends the turn.

Games talk to the framework through **event metadata**, not callbacks:

```ts
interface TurnDirective {
  grantExtraTurn?: boolean; // queued until endTurn
  skipToPhase?: string;     // same turn, new phase
  endTurn?: boolean;        // then honor pending extra or rotate focus
}
```

A roll of six stamps `grantExtraTurn` on `ludo.diceRolled`, but the extra turn is only consumed when something later says `endTurn` (after a move or a forfeit). That latch matches Classic Indian feel: you finish the current roll/move story before the bonus turn begins. Captures can stack another `grantExtraTurn` on the same latch.

**The dice never rolls twice.** On the host path, `execute` rolls and writes the face into the event. Clients and `replayInto(freshEngine)` only `apply`. Determinism for *producing* a log needs a seeded or scripted `RandomProvider`; determinism for *replaying* a log needs only the log.

Remote peers use the twin API: `applyRemoteEvents(envelopes)` — same apply and directive processing, no `execute`. Late join can restore a versioned checkpoint. Clocks and disconnect holds live in the runtime so the network layer only marks, clears, abandons, and ticks — it never invents yard positions.

---

## Deriving the board map

Before the runtime story lands, you have to decide what a “position” is. That decision is the spine of this project.

### Figure 1 — The physical board

<!-- INSERT: cropped physical board with clockwise path into home -->
![fig-1-physical-board](INSERT_PHYSICAL_BOARD_CROP)

On a real board, green (or any color) leaves its start, walks the outer ring clockwise, then turns into its colored column toward the center. Arrows on the diagram make that path obvious to a human. Software that stores “row 8, column 12 on a 15×15 PNG grid” as rules state will drown in special cases: wrapping the perimeter, entering home, safe stars, and “are these two tokens on the same square?”

The physical picture is a **rendering target**, not the rule model. The engine still ships a pure `PhysicalMap` (15×15 cell projection) so GUIs can animate without inventing coordinates — but movement logic never consults it.

### Figure 2 — The shared 52-column track (engine truth for the loop)

<!-- INSERT: cropped 4×52 shared track map -->
![fig-2-track-52](INSERT_52_COL_MAP_CROP)

Rules want a **shared circular track** of length 52. All four colors sit on the same absolute indices `0..51`. Color meaning comes from columns, not from separate loops:

| Meaning | Indices (engine) |
|--------|-------------------|
| Exits (gateway to home) | red `0`, green `13`, yellow `26`, blue `39` |
| Starts (leave yard on 6; safe) | red `1`, green `14`, yellow `27`, blue `40` |
| Stars (safe) | `9`, `22`, `35`, `48` |

In the 4×52 mental-model grid, **rows** are colors (red → green → yellow → blue). Movement wraps with `(index + steps) % 52`. Safe tiles are starts ∪ stars — captures are blocked there.

This is what `LogicalMap.ts` encodes and what `ClassicRules.projectMove` walks. If a diagram marks purple bars at slightly different columns, treat the table above as authoritative for this codebase.

### Figure 3 — Unrolling one token’s journey (~57 teaching view)

<!-- INSERT: cropped per-color ~57 unrolled path (track + home) -->
![fig-3-unrolled-57](INSERT_57_COL_MAP_CROP)

It is tempting to store “progress” as a single integer from start to finish: most of the loop, then six home cells, done. Unrolling the path into a ~57-wide strip (shared approach + colored home block) is a great **teaching** picture. You can see where a token is in its personal story.

The engine deliberately does **not** use a 57-array as state. Home stretch is not “track index 52+.” It is a separate place in a small ADT:

```ts
type TokenPos =
  | { kind: 'yard' }
  | { kind: 'track'; index: number }  // 0..51
  | { kind: 'home'; step: number }   // 0..4
  | { kind: 'finished' };
```

Why? Because the 52-loop is **shared occupancy**. Captures care about “same track index, unsafe.” Home lanes are private. Collapsing both into one linear progress counter forces awkward encoding (“is 54 green-home or red-home?”) and makes opponent collision logic messier. Exact-finish and overshoot rules also read cleaner when home has its own length (`HOME_LENGTH = 5`) and finish is a distinct kind.

So: figure 3 explains the journey; figure 2 plus `TokenPos` implement it.

### Figure 4 — The wide exploratory strip

<!-- INSERT: cropped wider / ~98-column exploratory linear sketch -->
![fig-4-exploratory-98](INSERT_98_COL_MAP_CROP)

Early linear sketches often stretch further: pad every color’s home, duplicate markers, or lay “everything a piece might ever be” into one mega-row. That can help brainstorm offsets. It is a poor runtime model. Indices stop meaning “absolute track cell,” diagrams disagree with occupancy, and the type system cannot help you.

The design that stuck: **one shared 52**, **typed home/yard/finished**, and a **separate physical projection** for pixels. Domain objects (`Board`, `Token`, `Dice`, `ClassicRules`) stay inside `LudoEngine`. The package barrel exports the engine, action/event constants, map metadata, and `PhysicalMap` helpers — not a mutable board for consumers to poke.

---

## One concrete turn

Leave the yard on a six, then take the bonus turn — deferred, not magical:

```ts
const runtime = new GameRuntime({
  engine: new LudoEngine({ random: new ScriptedRandomProvider([6]) }),
});
runtime.start(); // focus red, phase roll

runtime.submitAction({ type: LUDO_ACTION.rollDice });
// diceRolled (face 6, grantExtraTurn queued)
// phaseHint → skipToPhase 'move'
// snapshot.game.legalMoves: yard tokens → track start (red: 1)

runtime.submitAction({
  type: LUDO_ACTION.moveToken,
  payload: { tokenId: 'red-0' },
});
// tokenMoved; phaseHint endTurn
// pending extra → still red, phase roll again
```

No legal moves (all in yard, roll a 1): `diceRolled` then `turnForfeited` with `endTurn` — focus advances. Three consecutive sixes forfeit the turn the same way. Captures emit `tokenCaptured` with another `grantExtraTurn` before the turn actually ends.

`execute` plans those events (and may peek “would this finish the last token?” for `playerWon`) without treating the board mutation as done until `apply` folds the envelopes. Replay only runs `apply`. If execute and apply ever diverge, the log lies — so they are kept in lockstep by construction and by tests that `replayInto` after `submitAction` sequences.

---

## What you get when the kernel stays thin

- **Tests that do not lie.** `ScriptedRandomProvider([6, 1, 3, …])` plus integration through `submitAction` gives reproducible Classic Indian scenarios.
- **Replay identity.** Same envelopes → same token positions, independent of wall-clock timestamps on the envelopes.
- **A sync recipe without networking in this repo.** Host submits and broadcasts `observation.appendedEvents`; clients apply envelopes; late join uses checkpoints. The sibling WebRTC layer wraps the runtime; it does not reimplement Ludo.
- **Room for other games.** Implement `GameEngine` (`validate` / `execute` / `apply` / `projectSnapshot`). Do not grow a generic “BoardPlugin” in the framework — the next game brings its own aggregate.

The board on the table will always be a picture. The useful lie is choosing which picture is rules and which is paint — then making every subsequent fact an event you can ship, freeze, and fold again.
