import { describe, expect, it } from 'vitest';
import {
  GameRuntime,
  ScriptedRandomProvider,
  SeededRandomProvider,
} from '../src/framework/index.js';
import { LUDO_ACTION, LudoEngine } from '../src/games/ludo/index.js';

function createRuntime(faces: number[]) {
  const engine = new LudoEngine({ random: new ScriptedRandomProvider(faces) });
  const runtime = new GameRuntime({ engine, gameId: 'mp-test' });
  return { runtime, engine };
}

describe('GameRuntime multiplayer APIs', () => {
  it('continues the seeded sequence after checkpoint replay, remote moves and promotion', () => {
    const seed = 42;
    const createEngine = () => new LudoEngine({ random: new SeededRandomProvider(seed) });
    const host = new GameRuntime({ engine: createEngine(), gameId: 'continue' });
    host.start();
    const next = (runtime: GameRuntime) => {
      const snapshot = runtime.getSnapshot();
      const legal = snapshot.game['legalMoves'] as { tokenId: string }[];
      const result = runtime.submitAction(snapshot.phaseId === 'roll'
        ? { type: LUDO_ACTION.rollDice }
        : { type: LUDO_ACTION.moveToken, payload: { tokenId: legal[0]!.tokenId } });
      expect(result.ok).toBe(true);
    };
    for (let i = 0; i < 10; i++) next(host);
    const client = GameRuntime.deserializeCheckpoint(host.serializeCheckpoint(), createEngine());
    for (let i = 0; i < 10; i++) {
      const before = host.getSnapshot().lastSequence;
      next(host);
      expect(client.applyRemoteEvents(host.getEventLog().slice(before + 1)).ok).toBe(true);
    }
    for (let i = 0; i < 20; i++) {
      next(host);
      next(client);
      expect(client.getSnapshot()).toEqual(host.getSnapshot());
    }
    const expected = new SeededRandomProvider(seed);
    for (const event of client.getEventLog()) {
      if (event.type === 'ludo.diceRolled') expect(event.payload['face']).toBe(expected.nextInt(1, 6));
    }
  });

  it('skips one scripted draw per replayed roll without replacing recorded faces', () => {
    const { runtime } = createRuntime([1, 2, 3, 4]);
    runtime.start();
    runtime.submitAction({ type: LUDO_ACTION.rollDice });
    runtime.submitAction({ type: LUDO_ACTION.rollDice });
    const restored = GameRuntime.deserializeCheckpoint(runtime.serializeCheckpoint(),
      new LudoEngine({ random: new ScriptedRandomProvider([6, 6, 3, 4]) }));
    expect(restored.getSnapshot()).toEqual(runtime.getSnapshot());
    expect(restored.submitAction({ type: LUDO_ACTION.rollDice }).ok).toBe(true);
    expect(restored.getEventLog().filter((e) => e.type === 'ludo.diceRolled')
      .map((e) => e.payload['face'])).toEqual([1, 2, 3]);
  });

  it('applyRemoteEvents matches lockstep submitAction', () => {
    const host = createRuntime([6, 1]);
    host.runtime.start();
    host.runtime.submitAction({ type: LUDO_ACTION.rollDice });
    host.runtime.submitAction({
      type: LUDO_ACTION.moveToken,
      payload: { tokenId: 'red-0' },
    });

    const hostSnap = host.runtime.getSnapshot();
    const eventLog = host.runtime.getEventLog();

    const clientEngine = new LudoEngine({
      random: new ScriptedRandomProvider([6, 1]),
    });
    const client = new GameRuntime({ engine: clientEngine, gameId: 'mp-test' });
    client.start();

    // Apply events from host after initial start event
    const remoteEvents = eventLog.filter((e) => e.sequence > 0);
    const result = client.applyRemoteEvents(remoteEvents);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.focusPlayerId).toBe(hostSnap.focusPlayerId);
    expect(result.value.phaseId).toBe(hostSnap.phaseId);
    expect(result.value.game['tokens']).toEqual(hostSnap.game['tokens']);
  });

  it('deserializeCheckpoint round-trips runtime state', () => {
    const { runtime } = createRuntime([6]);
    runtime.start();
    runtime.submitAction({ type: LUDO_ACTION.rollDice });

    const checkpoint = runtime.serializeCheckpoint();
    const restoredEngine = new LudoEngine({
      random: new SeededRandomProvider(99),
    });
    const restored = GameRuntime.deserializeCheckpoint(checkpoint, restoredEngine);

    const original = runtime.getSnapshot();
    const replayed = restored.getSnapshot();

    expect(replayed.gameId).toBe(original.gameId);
    expect(replayed.focusPlayerId).toBe(original.focusPlayerId);
    expect(replayed.phaseId).toBe(original.phaseId);
    expect(replayed.turnIndex).toBe(original.turnIndex);
    expect(replayed.lastSequence).toBe(original.lastSequence);
    expect(replayed.game['tokens']).toEqual(original.game['tokens']);
  });

  it('applyRemoteEvents rejects sequence gaps', () => {
    const { runtime } = createRuntime([6]);
    runtime.start();
    const log = runtime.getEventLog();
    const gapEvent = { ...log[0]!, sequence: 99 };

    const result = runtime.applyRemoteEvents([gapEvent]);
    expect(result.ok).toBe(false);
  });
});
