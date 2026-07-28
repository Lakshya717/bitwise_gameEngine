import { describe, expect, it } from 'vitest';
import {
  GameRuntime,
  ScriptedRandomProvider,
  SeededRandomProvider,
} from '../src/framework/index.js';
import {
  LUDO_ACTION,
  LudoEngine,
  START_INDEX,
} from '../src/games/ludo/index.js';

function createRuntime(faces: number[]) {
  const random = new ScriptedRandomProvider(faces);
  const engine = new LudoEngine({ random });
  const runtime = new GameRuntime({ engine, gameId: 'test-game' });
  return { runtime, engine, random };
}

describe('LudoEngine via GameRuntime.submitAction', () => {
  it('starts with immutable snapshot and roll phase', () => {
    const { runtime } = createRuntime([6]);
    const snap = runtime.start();
    expect(snap.phaseId).toBe('roll');
    expect(snap.focusPlayerId).toBe('red');
    expect(snap.gameType).toBe('ludo.classic');
    expect(Object.isFrozen(snap)).toBe(true);
  });

  it('rolls a 6 and leaves yard onto start', () => {
    const { runtime } = createRuntime([6]);
    runtime.start();
    const result = runtime.submitAction({ type: LUDO_ACTION.rollDice });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.phaseId).toBe('move');
    expect(result.value.game['diceFace']).toBe(6);

    const legal = result.value.game['legalMoves'] as Array<{ tokenId: string }>;
    expect(legal.length).toBe(4);

    const move = runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-0' },
    });
    expect(move.ok).toBe(true);
    if (!move.ok) return;

    const tokens = move.value.game['tokens'] as Array<{
      id: string;
      position: { kind: string; index?: number };
    }>;
    const t0 = tokens.find((t) => t.id === 'red-0');
    expect(t0?.position).toEqual({ kind: 'track', index: START_INDEX.red });
    // Extra turn from six — still red
    expect(move.value.focusPlayerId).toBe('red');
    expect(move.value.phaseId).toBe('roll');
  });

  it('ends turn and rotates focus when no legal moves', () => {
    const { runtime } = createRuntime([1]);
    runtime.start();
    const result = runtime.submitAction({ type: LUDO_ACTION.rollDice });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.focusPlayerId).toBe('green');
    expect(result.value.phaseId).toBe('roll');
  });

  it('captures opponent on non-safe tile and grants extra turn', () => {
    // Setup: put green token on track index 2 via direct event apply after start,
    // then red rolls and moves onto 2.
    const random = new ScriptedRandomProvider([6, 1]);
    const engine = new LudoEngine({ random });
    const runtime = new GameRuntime({ engine, gameId: 'capture-game' });
    runtime.start();

    // Manually place tokens by replaying domain-like applies through engine after start:
    // Use submitAction path: red 6 leave yard, then we need green on cell 2.
    // Simpler: apply synthetic envelopes onto engine after start for setup is against
    // encapsulation — instead script a longer sequence.
    // Red: 6 → leave to 1 with red-0. Extra turn.
    runtime.submitAction({ type: LUDO_ACTION.rollDice });
    runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-0' },
    });
    // Red still focus (extra). Roll 1 → move to 2.
    // But we need an opponent on 2 first. Place green via second player turns.
    // Green: roll 6, leave yard to 14. Then many moves to reach 2 — too long.

    // Use event log injection for fixture: load positions by applying events.
    engine.apply({
      schemaVersion: 1,
      type: 'ludo.tokenMoved',
      sequence: 100,
      gameId: 'capture-game',
      timestamp: 0,
      payload: {
        playerId: 'green',
        tokenId: 'green-0',
        from: { kind: 'yard' },
        to: { kind: 'track', index: 2 },
        isSix: false,
      },
    });

    // Red focus still; roll 1 from start(1) → 2, capture green-0.
    // Dice script: already consumed 6; next is 1.
    const roll = runtime.submitAction({ type: LUDO_ACTION.rollDice });
    expect(roll.ok).toBe(true);
    if (!roll.ok) return;
    expect(roll.value.game['diceFace']).toBe(1);

    const after = runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-0' },
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;

    const tokens = after.value.game['tokens'] as Array<{
      id: string;
      position: { kind: string; index?: number };
    }>;
    expect(tokens.find((t) => t.id === 'green-0')?.position).toEqual({
      kind: 'yard',
    });
    expect(tokens.find((t) => t.id === 'red-0')?.position).toEqual({
      kind: 'track',
      index: 2,
    });
    // Capture grants extra turn → still red
    expect(after.value.focusPlayerId).toBe('red');
  });

  it('does not capture on safe start tiles', () => {
    const random = new ScriptedRandomProvider([6]);
    const engine = new LudoEngine({ random });
    const runtime = new GameRuntime({ engine, gameId: 'safe-game' });
    runtime.start();

    // Place green on red's start (safe)
    engine.apply({
      schemaVersion: 1,
      type: 'ludo.tokenMoved',
      sequence: 50,
      gameId: 'safe-game',
      timestamp: 0,
      payload: {
        playerId: 'green',
        tokenId: 'green-0',
        from: { kind: 'yard' },
        to: { kind: 'track', index: START_INDEX.red },
        isSix: true,
      },
    });

    runtime.submitAction({ type: LUDO_ACTION.rollDice });
    const after = runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-0' },
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    const tokens = after.value.game['tokens'] as Array<{
      id: string;
      position: { kind: string };
    }>;
    expect(tokens.find((t) => t.id === 'green-0')?.position.kind).toBe('track');
  });

  it('forfeits on three consecutive sixes', () => {
    const { runtime } = createRuntime([6, 6, 6]);
    runtime.start();

    runtime.submitAction({ type: LUDO_ACTION.rollDice });
    runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-0' },
    });
    // extra turn
    runtime.submitAction({ type: LUDO_ACTION.rollDice });
    runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-1' },
    });
    // extra turn — third six forfeits
    const third = runtime.submitAction({ type: LUDO_ACTION.rollDice });
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    expect(third.value.focusPlayerId).toBe('green');
    expect(third.value.phaseId).toBe('roll');
  });

  it('replays event log to identical game snapshot section', () => {
    const faces = [6, 2, 6, 3, 1, 4, 5, 6, 1];
    const random = new ScriptedRandomProvider(faces);
    const engine = new LudoEngine({ random });
    const runtime = new GameRuntime({
      engine,
      gameId: 'replay-game',
      now: () => 1000,
    });
    runtime.start();

    // Play a few automatic actions
    for (let i = 0; i < 8; i++) {
      const snap = runtime.getSnapshot();
      if (snap.terminal) break;
      if (snap.phaseId === 'roll') {
        runtime.submitAction({ type: LUDO_ACTION.rollDice });
      } else {
        const legal = snap.game['legalMoves'] as Array<{ tokenId: string }>;
        const first = legal[0];
        if (!first) break;
        runtime.submitAction({
          type: LUDO_ACTION.moveToken,
          payload: { tokenId: first.tokenId },
        });
      }
    }

    const original = runtime.getSnapshot();
    const replayEngine = new LudoEngine({
      random: new ScriptedRandomProvider([1]),
    });
    const replayed = runtime.replayInto(replayEngine);

    expect(replayed.game['tokens']).toEqual(original.game['tokens']);
    expect(replayed.game['diceFace']).toEqual(original.game['diceFace']);
    expect(replayed.winners).toEqual(original.winners);
  });

  it('enters home stretch and can finish a token', () => {
    const random = new ScriptedRandomProvider([1]);
    const engine = new LudoEngine({ random });
    const runtime = new GameRuntime({ engine, gameId: 'home-game' });
    runtime.start();

    engine.apply({
      schemaVersion: 1,
      type: 'ludo.tokenMoved',
      sequence: 10,
      gameId: 'home-game',
      timestamp: 0,
      payload: {
        playerId: 'red',
        tokenId: 'red-0',
        from: { kind: 'yard' },
        to: { kind: 'track', index: 51 },
        isSix: false,
      },
    });

    runtime.submitAction({ type: LUDO_ACTION.rollDice });
    const after = runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-0' },
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    const tokens = after.value.game['tokens'] as Array<{
      id: string;
      position: { kind: string; step?: number };
    }>;
    expect(tokens.find((t) => t.id === 'red-0')?.position).toEqual({
      kind: 'home',
      step: 0,
    });
  });

  it('declares winner when all four tokens finish', () => {
    const random = new ScriptedRandomProvider([1]);
    const engine = new LudoEngine({ random });
    const runtime = new GameRuntime({ engine, gameId: 'win-game' });
    runtime.start();

    for (let i = 0; i < 3; i++) {
      engine.apply({
        schemaVersion: 1,
        type: 'ludo.tokenMoved',
        sequence: 20 + i,
        gameId: 'win-game',
        timestamp: 0,
        payload: {
          playerId: 'red',
          tokenId: `red-${i}`,
          from: { kind: 'home', step: 4 },
          to: { kind: 'finished' },
          isSix: false,
        },
      });
      engine.apply({
        schemaVersion: 1,
        type: 'ludo.tokenFinished',
        sequence: 30 + i,
        gameId: 'win-game',
        timestamp: 0,
        payload: { tokenId: `red-${i}`, playerId: 'red' },
      });
    }
    engine.apply({
      schemaVersion: 1,
      type: 'ludo.tokenMoved',
      sequence: 40,
      gameId: 'win-game',
      timestamp: 0,
      payload: {
        playerId: 'red',
        tokenId: 'red-3',
        from: { kind: 'yard' },
        to: { kind: 'home', step: 4 },
        isSix: false,
      },
    });

    runtime.submitAction({ type: LUDO_ACTION.rollDice });
    const after = runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-3' },
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value.terminal).toBe(true);
    expect(after.value.winners).toEqual(['red']);
  });

  it('rejects actions from non-focus player', () => {
    const { runtime } = createRuntime([6]);
    runtime.start();
    const result = runtime.submitAction({
      type: LUDO_ACTION.rollDice,
      playerId: 'blue',
    });
    expect(result.ok).toBe(false);
  });

  it('seeded RNG is deterministic across runs', () => {
    const run = () => {
      const engine = new LudoEngine({ random: new SeededRandomProvider(42) });
      const runtime = new GameRuntime({ engine, gameId: 'seed' });
      runtime.start();
      runtime.submitAction({ type: LUDO_ACTION.rollDice });
      return runtime.getSnapshot().game['diceFace'];
    };
    expect(run()).toBe(run());
  });

  it('rotates turns only among active players when playerCount is 2', () => {
    const engine = new LudoEngine({ random: new ScriptedRandomProvider([1, 1]), playerCount: 2 });
    const twoPlayerRuntime = new GameRuntime({ engine, gameId: 'two-player' });
    const snap = twoPlayerRuntime.start();

    expect(snap.focusPlayerId).toBe('red');
    expect(engine.getPlayerSeats().map((s) => s.id)).toEqual(['red', 'green']);

    const redTurn = twoPlayerRuntime.submitAction({ type: LUDO_ACTION.rollDice });
    expect(redTurn.ok).toBe(true);
    if (!redTurn.ok) return;
    expect(redTurn.value.focusPlayerId).toBe('green');

    const greenTurn = twoPlayerRuntime.submitAction({ type: LUDO_ACTION.rollDice });
    expect(greenTurn.ok).toBe(true);
    if (!greenTurn.ok) return;
    expect(greenTurn.value.focusPlayerId).toBe('red');
  });

  it('rejects actions from inactive colors', () => {
    const engine = new LudoEngine({
      random: new ScriptedRandomProvider([6]),
      activeColors: ['red', 'green'],
    });
    const runtime = new GameRuntime({ engine, gameId: 'inactive' });
    runtime.start();

    const result = runtime.submitAction({
      type: LUDO_ACTION.rollDice,
      playerId: 'yellow',
    });
    expect(result.ok).toBe(false);
  });
});
