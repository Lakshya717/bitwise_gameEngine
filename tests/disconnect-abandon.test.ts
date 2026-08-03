import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISCONNECT_HOLD_MS,
  GameRuntime,
  ScriptedRandomProvider,
} from '../src/framework/index.js';
import { LUDO_EVENT, LudoEngine } from '../src/games/ludo/index.js';

describe('disconnect hold + abandonPlayer', () => {
  it('mark disconnected → tick past hold → abandoned (yard + eliminated)', () => {
    let now = 1_000;
    const engine = new LudoEngine({
      random: new ScriptedRandomProvider([6]),
      playerCount: 4,
    });
    const runtime = new GameRuntime({
      engine,
      gameId: 'disconnect-abandon',
      disconnectHoldMs: 5_000,
      now: () => now,
    });
    runtime.start();

    // Put red-0 on track so abandon must return it to yard.
    engine.apply({
      schemaVersion: 1,
      type: LUDO_EVENT.tokenMoved,
      sequence: 50,
      gameId: 'disconnect-abandon',
      timestamp: 0,
      payload: {
        playerId: 'red',
        tokenId: 'red-0',
        from: { kind: 'yard' },
        to: { kind: 'track', index: 5 },
        isSix: true,
      },
    });

    runtime.markPlayerDisconnected('red', now);
    const holding = runtime.getSnapshot();
    expect(holding.disconnectHolds).toEqual([
      { playerId: 'red', deadlineMs: 6_000, remainingMs: 5_000 },
    ]);
    expect(holding.eliminatedPlayerIds).toEqual([]);

    now = 5_999;
    runtime.tickClock(now);
    expect(runtime.getSnapshot().eliminatedPlayerIds).toEqual([]);
    expect(runtime.getSnapshot().disconnectHolds).toHaveLength(1);

    now = 6_000;
    runtime.tickClock(now);

    const after = runtime.getSnapshot();
    expect(after.eliminatedPlayerIds).toEqual(['red']);
    expect(after.disconnectHolds).toEqual([]);
    expect(after.focusPlayerId).toBe('green');

    const tokens = after.game['tokens'] as Array<{
      id: string;
      position: { kind: string };
    }>;
    expect(tokens.find((t) => t.id === 'red-0')?.position).toEqual({
      kind: 'yard',
    });

    const abandoned = runtime
      .getEventLog()
      .filter((e) => e.type === LUDO_EVENT.playerAbandoned);
    expect(abandoned).toHaveLength(1);
    expect(abandoned[0]?.payload['reason']).toBe('disconnect_timeout');
  });

  it('clear disconnected before expiry → no abandon', () => {
    let now = 0;
    const engine = new LudoEngine({
      random: new ScriptedRandomProvider([1]),
      playerCount: 2,
    });
    const runtime = new GameRuntime({
      engine,
      gameId: 'clear-hold',
      disconnectHoldMs: 10_000,
      now: () => now,
    });
    runtime.start();

    runtime.markPlayerDisconnected('red', now);
    expect(runtime.getSnapshot().disconnectHolds).toHaveLength(1);

    runtime.clearPlayerDisconnected('red');
    expect(runtime.getSnapshot().disconnectHolds).toEqual([]);

    now = 50_000;
    runtime.tickClock(now);

    const snap = runtime.getSnapshot();
    expect(snap.eliminatedPlayerIds).toEqual([]);
    expect(snap.terminal).toBe(false);
    expect(snap.focusPlayerId).toBe('red');
    expect(
      runtime.getEventLog().some((e) => e.type === LUDO_EVENT.playerAbandoned),
    ).toBe(false);
  });

  it('abandon current focus → focus moves to next player', () => {
    const engine = new LudoEngine({
      random: new ScriptedRandomProvider([1]),
      playerCount: 4,
    });
    const runtime = new GameRuntime({
      engine,
      gameId: 'abandon-focus',
      now: () => 100,
    });
    runtime.start();
    expect(runtime.getSnapshot().focusPlayerId).toBe('red');

    const result = runtime.abandonPlayer('red', 'host_kick');
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.focusPlayerId).toBe('green');
    expect(result.value.phaseId).toBe('roll');
    expect(result.value.eliminatedPlayerIds).toEqual(['red']);
    expect(result.value.terminal).toBe(false);
  });

  it('two-player game, abandon one → remaining wins / game ended', () => {
    const engine = new LudoEngine({
      random: new ScriptedRandomProvider([1]),
      playerCount: 2,
    });
    const runtime = new GameRuntime({
      engine,
      gameId: 'last-standing',
      now: () => 100,
    });
    runtime.start();

    const result = runtime.abandonPlayer('red', 'host_kick');
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.eliminatedPlayerIds).toEqual(['red']);
    expect(result.value.terminal).toBe(true);
    expect(result.value.winners).toEqual(['green']);
    expect(runtime.isEnded()).toBe(true);

    const won = runtime
      .getEventLog()
      .find((e) => e.type === LUDO_EVENT.playerWon);
    expect(won?.payload['playerId']).toBe('green');
    expect(won?.payload['reason']).toBe('last_player_standing');
  });

  it('finished tokens stay finished on abandon', () => {
    const engine = new LudoEngine({
      random: new ScriptedRandomProvider([1]),
      playerCount: 3,
    });
    const runtime = new GameRuntime({
      engine,
      gameId: 'keep-finished',
      now: () => 100,
    });
    runtime.start();

    engine.apply({
      schemaVersion: 1,
      type: LUDO_EVENT.tokenMoved,
      sequence: 10,
      gameId: 'keep-finished',
      timestamp: 0,
      payload: {
        playerId: 'red',
        tokenId: 'red-0',
        from: { kind: 'home', step: 4 },
        to: { kind: 'finished' },
        isSix: false,
      },
    });
    engine.apply({
      schemaVersion: 1,
      type: LUDO_EVENT.tokenFinished,
      sequence: 11,
      gameId: 'keep-finished',
      timestamp: 0,
      payload: { tokenId: 'red-0', playerId: 'red' },
    });
    engine.apply({
      schemaVersion: 1,
      type: LUDO_EVENT.tokenMoved,
      sequence: 12,
      gameId: 'keep-finished',
      timestamp: 0,
      payload: {
        playerId: 'red',
        tokenId: 'red-1',
        from: { kind: 'yard' },
        to: { kind: 'track', index: 8 },
        isSix: true,
      },
    });
    engine.apply({
      schemaVersion: 1,
      type: LUDO_EVENT.tokenMoved,
      sequence: 13,
      gameId: 'keep-finished',
      timestamp: 0,
      payload: {
        playerId: 'red',
        tokenId: 'red-2',
        from: { kind: 'yard' },
        to: { kind: 'home', step: 2 },
        isSix: false,
      },
    });

    const result = runtime.abandonPlayer('red', 'host_kick');
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const tokens = result.value.game['tokens'] as Array<{
      id: string;
      position: { kind: string; step?: number; index?: number };
    }>;
    expect(tokens.find((t) => t.id === 'red-0')?.position).toEqual({
      kind: 'finished',
    });
    expect(tokens.find((t) => t.id === 'red-1')?.position).toEqual({
      kind: 'yard',
    });
    expect(tokens.find((t) => t.id === 'red-2')?.position).toEqual({
      kind: 'yard',
    });
    expect(tokens.find((t) => t.id === 'red-3')?.position).toEqual({
      kind: 'yard',
    });
  });

  it('checkpoint round-trip preserves eliminated + yard positions after abandon', () => {
    const engine = new LudoEngine({
      random: new ScriptedRandomProvider([1]),
      playerCount: 4,
    });
    const runtime = new GameRuntime({
      engine,
      gameId: 'ckpt-abandon',
      disconnectHoldMs: 12_000,
      now: () => 500,
    });
    runtime.start();

    engine.apply({
      schemaVersion: 1,
      type: LUDO_EVENT.tokenMoved,
      sequence: 20,
      gameId: 'ckpt-abandon',
      timestamp: 0,
      payload: {
        playerId: 'green',
        tokenId: 'green-0',
        from: { kind: 'yard' },
        to: { kind: 'track', index: 20 },
        isSix: true,
      },
    });

    const abandoned = runtime.abandonPlayer('green', 'host_kick');
    expect(abandoned.ok).toBe(true);
    if (!abandoned.ok) return;

    runtime.markPlayerDisconnected('yellow', 500);

    const original = runtime.getSnapshot();
    expect(original.eliminatedPlayerIds).toEqual(['green']);
    expect(original.disconnectHolds).toEqual([
      {
        playerId: 'yellow',
        deadlineMs: 500 + 12_000,
        remainingMs: 12_000,
      },
    ]);

    const checkpoint = runtime.serializeCheckpoint();
    const restoredEngine = new LudoEngine({
      random: new ScriptedRandomProvider([1]),
      playerCount: 4,
    });
    const restored = GameRuntime.deserializeCheckpoint(
      checkpoint,
      restoredEngine,
      { now: () => 500 },
    );

    const replayed = restored.getSnapshot();
    expect(replayed.eliminatedPlayerIds).toEqual(['green']);
    expect(replayed.disconnectHolds).toEqual(original.disconnectHolds);
    expect(replayed.focusPlayerId).toBe(original.focusPlayerId);
    expect(replayed.game['tokens']).toEqual(original.game['tokens']);

    const green0 = (
      replayed.game['tokens'] as Array<{
        id: string;
        position: { kind: string };
      }>
    ).find((t) => t.id === 'green-0');
    expect(green0?.position).toEqual({ kind: 'yard' });
  });

  it('defaults disconnectHoldMs to 300_000', () => {
    expect(DEFAULT_DISCONNECT_HOLD_MS).toBe(300_000);
    let now = 0;
    const engine = new LudoEngine({
      random: new ScriptedRandomProvider([1]),
      playerCount: 2,
    });
    const runtime = new GameRuntime({
      engine,
      gameId: 'default-hold',
      now: () => now,
    });
    runtime.start();
    runtime.markPlayerDisconnected('green', now);
    expect(runtime.getSnapshot().disconnectHolds[0]?.remainingMs).toBe(
      300_000,
    );
  });
});
