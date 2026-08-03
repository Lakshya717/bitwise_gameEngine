# Mid-game clock & abandon

Host-facing runtime APIs for disconnect holds and player abandon. **Clock ownership lives in the engine** (`TimeManager` via `GameRuntime`); networking / WebRTC only call these methods and tick.

**Related:** [api-reference.md](api-reference.md) · [architecture.md](architecture.md) · Product rules (empty room, host succession, claimSeat, hold) live in sibling [ROOM_AND_MIDGAME.md](../../bitwiseproject.com/docs/ROOM_AND_MIDGAME.md).

---

## Clock ownership

| Clock | Owner | Tick | Effect on expiry |
|-------|--------|------|------------------|
| Per-turn (`perTurnMs`) | `TimeManager` | `GameRuntime.tickClock(nowMs?)` | Advance turn (unchanged) |
| Disconnect hold (`disconnectHoldMs`) | `TimeManager` | same `tickClock` | `abandonPlayer(id, 'disconnect_timeout')` |

Disconnect holds use **wall-clock deadlines** and are checked even when the turn clock is paused. They are independent of `perTurnMs`.

Default hold duration: **`300_000` ms** (`DEFAULT_DISCONNECT_HOLD_MS`). Pass `disconnectHoldMs` on `GameRuntime` options to override; the host supplies the value it wants.

---

## Public APIs

```ts
new GameRuntime({
  engine,
  disconnectHoldMs?: number, // default 300_000
  perTurnMs?: number | null,
  now?: () => number,
});

runtime.markPlayerDisconnected(playerId, nowMs?): void
runtime.clearPlayerDisconnected(playerId): void
runtime.abandonPlayer(playerId, reason): Result<Readonly<GameSnapshot>>
runtime.tickClock(nowMs?): void
```

`reason` is `'disconnect_timeout' | 'host_kick' | string`.

---

## Abandon semantics (Ludo)

On `abandonPlayer` / disconnect-hold expiry:

1. Emit `ludo.playerAbandoned` (and apply it).
2. That color’s **non-finished** tokens move to `{ kind: 'yard' }`; **finished** tokens stay finished.
3. Seat is **eliminated** from turn order (`eliminatedPlayerIds`).
4. If the abandoned seat had focus → focus advances immediately to the next non-eliminated seat; phase resets to the first phase (`roll`).
5. If exactly **one** non-eliminated seat remains → emit `ludo.playerWon` with `reason: 'last_player_standing'` and end the game.

---

## Snapshot fields (UI / Phase 4)

```ts
snapshot.eliminatedPlayerIds: PlayerId[]
snapshot.disconnectHolds: Array<{
  playerId: PlayerId;
  deadlineMs: number;
  remainingMs: number;
}>
```

Checkpoint serialize/restore persists eliminated seats, disconnect hold deadlines, and `disconnectHoldMs`.
