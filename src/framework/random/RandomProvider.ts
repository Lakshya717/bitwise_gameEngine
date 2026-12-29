import type { VersionedData } from '../serialization/index.js';
import { createSerializable } from '../serialization/index.js';
import type { RandomProvider } from '../types.js';

/**
 * Deterministic mulberry32-based RNG for tests and replay.
 */
export class SeededRandomProvider implements RandomProvider {
  private state: number;

  constructor(seed: number = 1) {
    this.state = seed >>> 0 || 1;
  }

  nextInt(minInclusive: number, maxInclusive: number): number {
    if (maxInclusive < minInclusive) {
      throw new Error('maxInclusive must be >= minInclusive');
    }
    const span = maxInclusive - minInclusive + 1;
    this.skipDraw();
    const t = this.state;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    const next = ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    return minInclusive + Math.floor(next * span);
  }

  skipDraw(): void {
    this.state += 0x6d2b79f5;
  }

  getState(): VersionedData {
    return seededRandomSerializer.serialize({ state: this.state });
  }

  setState(state: VersionedData): void {
    const data = seededRandomSerializer.deserialize(state);
    this.state = data.state;
  }
}

/**
 * Non-deterministic provider wrapping Math.random.
 */
export class MathRandomProvider implements RandomProvider {
  nextInt(minInclusive: number, maxInclusive: number): number {
    if (maxInclusive < minInclusive) {
      throw new Error('maxInclusive must be >= minInclusive');
    }
    const span = maxInclusive - minInclusive + 1;
    return minInclusive + Math.floor(Math.random() * span);
  }
}

/**
 * Scripted provider that returns a fixed sequence (cycles if exhausted).
 */
export class ScriptedRandomProvider implements RandomProvider {
  private index = 0;

  constructor(private readonly values: readonly number[]) {
    if (values.length === 0) {
      throw new Error('ScriptedRandomProvider requires at least one value');
    }
  }

  nextInt(minInclusive: number, maxInclusive: number): number {
    const raw = this.values[this.index % this.values.length]!;
    this.skipDraw();
    if (raw < minInclusive || raw > maxInclusive) {
      throw new Error(
        `Scripted value ${raw} outside [${minInclusive}, ${maxInclusive}]`,
      );
    }
    return raw;
  }

  skipDraw(): void {
    this.index += 1;
  }

  getState(): VersionedData {
    return scriptedRandomSerializer.serialize({
      index: this.index,
      values: [...this.values],
    });
  }

  setState(state: VersionedData): void {
    const data = scriptedRandomSerializer.deserialize(state);
    this.index = data.index;
  }
}

const seededRandomSerializer = createSerializable<{ state: number }>({
  typeName: 'framework.SeededRandomProvider',
  currentVersion: 1,
  toData: (v) => v,
  fromData: (d) => d as { state: number },
});

const scriptedRandomSerializer = createSerializable<{
  index: number;
  values: number[];
}>({
  typeName: 'framework.ScriptedRandomProvider',
  currentVersion: 1,
  toData: (v) => v,
  fromData: (d) => d as { index: number; values: number[] },
});
