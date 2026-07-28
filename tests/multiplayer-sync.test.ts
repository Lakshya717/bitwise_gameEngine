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
