# Classic Indian Ludo rules

**Related:** [mental-model.md](mental-model.md) · [api-reference.md](api-reference.md) · Implementation: `src/games/ludo/LudoEngine.ts`

All rules live in the game engine, not the framework.

## Setup

- 4 players: `red`, `green`, `yellow`, `blue` (fixed turn order)
- 4 tokens per player (`{color}-0` .. `{color}-3`)
- All tokens start in **yard**

## Dice

- Single d6 (1–6)
- Rolled via `ludo.rollDice` action
- RNG: injected `RandomProvider` inside `LudoEngine` (not a framework plugin)

## Phases per turn

1. **`roll`** — submit `ludo.rollDice`
2. **`move`** — submit `ludo.moveToken` with `{ tokenId }` (if legal moves exist)

If no legal moves after roll, turn ends immediately (still in `roll` phase for next player).

## Leaving the yard

- Requires roll of **6**
- Token enters at that color's **start** index (see [mental-model.md](mental-model.md))

## Movement

- Track: move forward by dice face (circular 0..51)
- Home entry: exact path through exit gateway (see `ClassicRules.projectMove`)
- Home stretch: 5 steps then finish; **exact roll required** (overshoot rejected)

## Safe spots

- All **start** tiles (1, 14, 27, 40)
- All **star** tiles (9, 22, 35, 48)
- No capture on safe tiles

## Capture

- Land on opponent on non-safe track cell → opponent returns to **yard**
- Capture grants **extra turn** (`grantExtraTurn` on `ludo.tokenCaptured`)

## Extra turns

| Trigger | Extra turn? |
|---------|-------------|
| Roll 6 (not 3rd consecutive) | Yes — after move completes |
| Capture | Yes — after move completes |
| 3 consecutive sixes | **No** — turn forfeited |

Max consecutive sixes: `MAX_CONSECUTIVE_SIXES = 3` (`LogicalMap.ts`).

## Winning

- Move all 4 tokens to `finished`
- Emits `ludo.playerWon`; game becomes `terminal`
- `snapshot.winners` contains the player id

## Legal moves in snapshot

After roll, `snapshot.game.legalMoves` lists:

```ts
{ tokenId, from, to, captures: string[] }
```

Consumers pick a `tokenId` and submit `ludo.moveToken`. No separate query API.

## Event outcomes quick reference

| Situation | Events emitted |
|-----------|----------------|
| Roll, has moves | `diceRolled`, `phaseHint(move)` |
| Roll, no moves | `diceRolled`, `turnForfeited` |
| Roll, 3rd six | `diceRolled`, `turnForfeited` |
| Move | `tokenMoved`, optional `tokenCaptured`, optional `tokenFinished`, optional `playerWon`, `phaseHint(endTurn)` |

## Changing rules

Edit `ClassicRules.ts` (movement), `Board.ts` (occupancy/capture), `LudoEngine.ts` (turn flow).  
Always update `tests/ludo-map.test.ts` and `tests/ludo-integration.test.ts`.
