import { describe, expect, it } from 'vitest';
import {
  MigrationRegistry,
  createSerializable,
  EventStore,
  domainEvent,
} from '../src/framework/index.js';

describe('serialization & EventStore', () => {
  it('round-trips versioned data', () => {
    const ser = createSerializable<{ n: number }>({
      typeName: 'test.Widget',
      currentVersion: 1,
      toData: (v) => v,
      fromData: (d) => d as { n: number },
    });
    const payload = ser.serialize({ n: 7 });
    expect(payload.schemaVersion).toBe(1);
    expect(ser.deserialize(payload)).toEqual({ n: 7 });
  });

  it('migrates across versions', () => {
    const registry = new MigrationRegistry();
    registry.register('test.Counter', 1, (data) => {
      const d = data as { value: number };
      return { count: d.value };
    });
    const ser = createSerializable<{ count: number }>({
      typeName: 'test.Counter',
      currentVersion: 2,
      toData: (v) => v,
      fromData: (d) => d as { count: number },
      registry,
    });
    const legacy = {
      schemaVersion: 1,
      type: 'test.Counter',
      data: { value: 9 },
    };
    expect(ser.deserialize(legacy)).toEqual({ count: 9 });
  });

  it('appends domain events into envelopes', () => {
    const store = new EventStore('g1');
    const appended = store.append(
      [domainEvent('demo.happened', { x: 1 })],
      123,
    );
    expect(appended[0]?.sequence).toBe(0);
    expect(store.getAll()).toHaveLength(1);
    expect(store.getLastSequence()).toBe(0);
  });
});
