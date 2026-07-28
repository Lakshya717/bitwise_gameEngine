import type { RandomProvider } from '../../../framework/types.js';

/**
 * Dice owned by LudoEngine — not a framework plugin.
 */
export class Dice {
  private lastFace: number | null = null;

  constructor(private readonly random: RandomProvider) {}

  roll(): number {
    this.lastFace = this.random.nextInt(1, 6);
    return this.lastFace;
  }

  getLastFace(): number | null {
    return this.lastFace;
  }

  setLastFace(face: number | null): void {
    this.lastFace = face;
  }

  clear(): void {
    this.lastFace = null;
  }
}
