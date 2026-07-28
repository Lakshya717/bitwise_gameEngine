import {
  EXIT_INDEX,
  HOME_LENGTH,
  LUDO_COLORS,
  START_INDEX,
  STAR_INDICES,
  TOKENS_PER_PLAYER,
  TRACK_LENGTH,
  type LudoColor,
} from './LogicalMap.js';
import { ClassicRules } from './ClassicRules.js';
import { Token, makeTokenId, type TokenPos } from './Token.js';

export interface LegalMoveView {
  readonly tokenId: string;
  readonly from: TokenPos;
  readonly to: TokenPos;
  readonly captures: readonly string[];
}

/**
 * Internal board aggregate — not exported as a framework plugin.
 */
export class Board {
  private readonly tokens = new Map<string, Token>();
  private readonly rules = new ClassicRules();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.tokens.clear();
    for (const color of LUDO_COLORS) {
      for (let i = 0; i < TOKENS_PER_PLAYER; i++) {
        const id = makeTokenId(color, i);
        this.tokens.set(id, new Token(id, color, { kind: 'yard' }));
      }
    }
  }

  getToken(tokenId: string): Token | undefined {
    return this.tokens.get(tokenId);
  }

  getTokens(): readonly Token[] {
    return [...this.tokens.values()];
  }

  getTokensByColor(color: LudoColor): Token[] {
    return this.getTokens().filter((t) => t.color === color);
  }

  setTokenPosition(tokenId: string, pos: TokenPos): void {
    const token = this.tokens.get(tokenId);
    if (!token) {
      throw new Error(`Unknown token: ${tokenId}`);
    }
    token.setPosition(pos);
  }

  allFinished(color: LudoColor): boolean {
    return this.getTokensByColor(color).every((t) => t.isFinished());
  }

  getLegalMoves(color: LudoColor, dice: number): LegalMoveView[] {
    const moves: LegalMoveView[] = [];
    for (const token of this.getTokensByColor(color)) {
      const outcome = this.rules.projectMove(color, token.getPosition(), dice);
      if (!outcome.ok || !outcome.next) continue;

      const captures: string[] = [];
      if (
        outcome.landingTrackIndex != null &&
        this.rules.isCaptureAllowedAt(outcome.landingTrackIndex)
      ) {
        for (const other of this.tokensOnTrack(outcome.landingTrackIndex)) {
          if (other.color !== color) {
            captures.push(other.id);
          }
        }
      }

      moves.push({
        tokenId: token.id,
        from: token.getPosition(),
        to: outcome.next,
        captures,
      });
    }
    return moves;
  }

  tokensOnTrack(index: number): Token[] {
    return this.getTokens().filter((t) => {
      const p = t.getPosition();
      return p.kind === 'track' && p.index === index;
    });
  }

  getLogicalMapMeta() {
    return {
      trackLength: TRACK_LENGTH,
      homeLength: HOME_LENGTH,
      tokensPerPlayer: TOKENS_PER_PLAYER,
      colors: [...LUDO_COLORS],
      startIndex: { ...START_INDEX },
      exitIndex: { ...EXIT_INDEX },
      starIndices: [...STAR_INDICES],
    };
  }
}
