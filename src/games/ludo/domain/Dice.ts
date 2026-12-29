import type { RandomProvider } from '../../../framework/types.js';
import type { VersionedData } from '../../../framework/serialization/index.js';

/**
 * Dice owned by LudoEngine — not a framework plugin.
 */
export class Dice {
  private lastFace: number | null = null;
  private pendingLocalRoll = false;
  private readonly initialState: VersionedData | undefined;

  constructor(private readonly random: RandomProvider) {
    this.initialState = random.getState?.();
  }

  reset(): void {
    this.clear();
    if (this.initialState) this.random.setState?.(this.initialState);
  }

  roll(): number {
    this.lastFace = this.random.nextInt(1, 6);
    this.pendingLocalRoll = true;
    return this.lastFace;
  }

  getLastFace(): number | null {
    return this.lastFace;
  }

  applyRoll(face: number): void {
    // Local execute already consumed this draw. Replaying its event must advance
    // a deterministic provider once so a future authority continues the stream.
    if (!this.pendingLocalRoll) this.random.skipDraw?.();
    this.pendingLocalRoll = false;
    this.lastFace = face;
  }

  clear(): void {
    this.pendingLocalRoll = false;
    this.lastFace = null;
  }
}
