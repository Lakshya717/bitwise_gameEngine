# Mental model — 4×52 Ludo track

**Related:** [rules-classic-indian.md](rules-classic-indian.md) · [codebase-map.md](codebase-map.md) · Source: `src/games/ludo/domain/LogicalMap.ts`

The engine uses a **logical grid of 4 rows × 52 columns**, not a 15×15 visual board. A separate GUI layer maps this to 2D later.

## Rows (players)

| Row | Color | Constant |
|-----|-------|----------|
| 0 | Red | `COLOR_ROW.red = 0` |
| 1 | Green | `COLOR_ROW.green = 1` |
| 2 | Yellow | `COLOR_ROW.yellow = 2` |
| 3 | Blue | `COLOR_ROW.blue = 3` |

All rows share the same absolute track indices `0..51`. Color-specific meaning comes from exit/start columns.

## Track (52 circular cells)

Movement wraps: `(index + steps) % 52`.

### Exit / base (black in diagram)

Gateway to home stretch. Token **leaves the main loop** here.

| Color | `EXIT_INDEX` |
|-------|--------------|
| Red | `0` |
| Green | `13` |
| Yellow | `26` |
| Blue | `39` |

Spaced 13 apart (four quadrants).

### Start (dark shaded — safe)

Entry point when leaving yard with a 6.

| Color | `START_INDEX` |
|-------|---------------|
| Red | `1` |
| Green | `14` |
| Yellow | `27` |
| Blue | `40` |

Each start is one cell after that color's exit.

### Stars (purple — safe)

Universal safe spots on every row:

```
STAR_INDICES = [9, 22, 35, 48]
```

## Safe spots

```ts
isSafeTrackIndex(index) =
  isStarIndex(index) || isStartIndex(index)
```

Captures are blocked on safe tiles. See `ClassicRules.isCaptureAllowedAt`.

## Home stretch (separate from 52-loop)

After passing through the exit gateway:

- 5 tiles: `home[0]` .. `home[4]`
- Then `finished`

Not part of the 52-column grid. Render in a separate UI panel.

## Token position model

```ts
type TokenPos =
  | { kind: 'yard' }                    // off board
  | { kind: 'track'; index: number }    // 0..51
  | { kind: 'home'; step: number }      // 0..4
  | { kind: 'finished' };               // done
```

Token IDs: `{color}-{0..3}` → `red-0`, `green-3`, etc.

## Movement example (Red)

1. Yard → roll 6 → track index `1` (start)
2. Advance along track, wrapping at 51 → 0
3. Last track cell before home: `51` (`lastTrackIndexBeforeHome('red')`)
4. Exact steps from `51`:
   - +1 → `home[0]`
   - +2 → `home[1]`
   - ...
   - +6 → `finished` (exact required; overshoot rejected)

Implementation: `ClassicRules.projectMove()` in `src/games/ludo/domain/ClassicRules.ts`.

## Snapshot map metadata

`snapshot.game.map` exposes:

```ts
{
  trackLength: 52,
  homeLength: 5,
  tokensPerPlayer: 4,
  colors: ['red', 'green', 'yellow', 'blue'],
  startIndex: { red: 1, green: 14, yellow: 27, blue: 40 },
  exitIndex: { red: 0, green: 13, yellow: 26, blue: 39 },
  starIndices: [9, 22, 35, 48]
}
```

Use this in GUIs — do not duplicate constants in consumer code.

## ASCII reference

```
Row 0 (Red):    [X][S][·][·][·][·][·][·][·][*][·] ... (52 cells)
                 ^exit ^start              ^star@9

Row 1 (Green):  same indices, green row semantics at 13/14

Row 2 (Yellow): exits@26, starts@27

Row 3 (Blue):   exits@39, starts@40

X = exit (black), S = start (safe), * = star (safe)
```

Stars also at 22, 35, 48 on all rows.
