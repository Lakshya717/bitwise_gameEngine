export type TokenPos =
  | { kind: 'yard' }
  | { kind: 'track'; index: number }
  | { kind: 'home'; step: number }
  | { kind: 'finished' };

export interface TokenIdParts {
  color: string;
  index: number;
}

export function makeTokenId(color: string, index: number): string {
  return `${color}-${index}`;
}

export function parseTokenId(tokenId: string): TokenIdParts {
  const match = /^([a-z]+)-(\d+)$/.exec(tokenId);
  if (!match) {
    throw new Error(`Invalid token id: ${tokenId}`);
  }
  return { color: match[1]!, index: Number(match[2]) };
}

export class Token {
  constructor(
    readonly id: string,
    readonly color: string,
    private position: TokenPos = { kind: 'yard' },
  ) {}

  getPosition(): TokenPos {
    return this.position;
  }

  setPosition(pos: TokenPos): void {
    this.position = pos;
  }

  isFinished(): boolean {
    return this.position.kind === 'finished';
  }

  clone(): Token {
    const t = new Token(this.id, this.color, { ...this.position });
    return t;
  }
}
