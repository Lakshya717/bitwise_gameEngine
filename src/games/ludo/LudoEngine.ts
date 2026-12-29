import type {
  AbandonPlayerOptions,
  Action,
  DomainEvent,
  EngineContext,
  EventEnvelope,
  GameEngine,
  GameSnapshot,
  PhaseDefinition,
  PlayerId,
  PlayerSeat,
  RandomProvider,
  Result,
} from '../../framework/types.js';
import { domainEvent } from '../../framework/events/EventStore.js';
import { err, ok } from '../../framework/types.js';
import { deepFreeze, structuredCloneJson } from '../../framework/serialization/index.js';
import { Board } from './domain/Board.js';
import { Dice } from './domain/Dice.js';
import {
  MAX_CONSECUTIVE_SIXES,
  resolveActiveLudoColors,
  type LudoColor,
} from './domain/LogicalMap.js';
import type { TokenPos } from './domain/Token.js';
import { LUDO_ACTION, LUDO_EVENT, LUDO_PHASE } from './actions/types.js';

export interface LudoEngineOptions {
  random: RandomProvider;
  /** Draw the opening seat once, then follow the usual clockwise rotation. */
  randomizeStart?: boolean;
  playerNames?: Partial<Record<LudoColor, string>>;
  /** Subset of colors in this match; default all four. */
  activeColors?: readonly LudoColor[];
  /** Shorthand for first N colors in turn order (2–4). Ignored when activeColors is set. */
  playerCount?: number;
}

interface LudoInternalState {
  diceFace: number | null;
  consecutiveSixes: number;
  legalMoves: ReturnType<Board['getLegalMoves']>;
  winners: string[];
}

/**
 * Complete Classic Indian Ludo game engine.
 * Board, rules, dice, and win conditions are internal.
 */
export class LudoEngine implements GameEngine {
  readonly id = 'ludo.classic';
  readonly schemaVersion = 1;
  readonly phases: readonly PhaseDefinition[] = [
    { id: LUDO_PHASE.roll, label: 'Roll dice' },
    { id: LUDO_PHASE.move, label: 'Move token' },
  ];

  private readonly board = new Board();
  private readonly dice: Dice;
  private readonly seats: PlayerSeat[];
  private readonly activeColors: readonly LudoColor[];
  private state: LudoInternalState = this.freshState();

  constructor(options: LudoEngineOptions) {
    this.activeColors = resolveActiveLudoColors({
      ...(options.activeColors ? { activeColors: options.activeColors } : {}),
      ...(options.playerCount !== undefined ? { playerCount: options.playerCount } : {}),
    });
    const count = this.activeColors.length;
    const first = options.randomizeStart ? options.random.nextInt(0, count - 1) : 0;
    // Capture the dice's initial RNG state after the opening draw for resets and replay.
    this.dice = new Dice(options.random);
    this.seats = this.activeColors.map((color, index) => ({
      id: color,
      displayName: options.playerNames?.[color] ?? capitalize(color),
      order: (index - first + count) % count,
    }));
  }

  getPlayerSeats(): readonly PlayerSeat[] {
    return this.seats;
  }

  reset(): void {
    this.board.reset();
    this.dice.reset();
    this.state = this.freshState();
  }

  createInitialEvents(): DomainEvent[] {
    return [
      domainEvent(LUDO_EVENT.gameStarted, {
        colors: [...this.activeColors],
        map: this.board.getLogicalMapMeta(),
      }),
    ];
  }

  validateAction(action: Action, ctx: EngineContext): Result<void> {
    const playerId = action.playerId ?? ctx.focusPlayerId;
    if (!isLudoColor(playerId, this.activeColors)) {
      return err(`Unknown player: ${playerId}`);
    }

    if (action.type === LUDO_ACTION.rollDice) {
      if (ctx.phaseId !== LUDO_PHASE.roll) {
        return err(`Cannot roll in phase '${ctx.phaseId}'`);
      }
      return ok(undefined);
    }

    if (action.type === LUDO_ACTION.moveToken) {
      if (ctx.phaseId !== LUDO_PHASE.move) {
        return err(`Cannot move in phase '${ctx.phaseId}'`);
      }
      const tokenId = action.payload?.['tokenId'];
      if (typeof tokenId !== 'string') {
        return err('moveToken requires payload.tokenId');
      }
      const legal = this.state.legalMoves.find((m) => m.tokenId === tokenId);
      if (!legal) {
        return err(`Token ${tokenId} is not a legal move`);
      }
      const token = this.board.getToken(tokenId);
      if (!token || token.color !== playerId) {
        return err(`Token ${tokenId} does not belong to ${playerId}`);
      }
      return ok(undefined);
    }

    return err(`Unknown action type: ${action.type}`);
  }

  execute(action: Action, ctx: EngineContext): DomainEvent[] {
    const playerId = (action.playerId ?? ctx.focusPlayerId) as LudoColor;

    if (action.type === LUDO_ACTION.rollDice) {
      return this.executeRoll(playerId);
    }
    if (action.type === LUDO_ACTION.moveToken) {
      const tokenId = action.payload?.['tokenId'] as string;
      return this.executeMove(playerId, tokenId);
    }
    throw new Error(`Unknown action: ${action.type}`);
  }

  createAbandonEvents(
    playerId: PlayerId,
    reason: string,
    ctx: EngineContext,
    options: AbandonPlayerOptions,
  ): DomainEvent[] {
    if (!isLudoColor(playerId, this.activeColors)) {
      throw new Error(`Unknown player: ${playerId}`);
    }

    const tokensReturnedToYard = this.board
      .getTokensByColor(playerId)
      .filter((t) => !t.isFinished())
      .map((t) => t.id);

    const events: DomainEvent[] = [
      domainEvent(LUDO_EVENT.playerAbandoned, {
        playerId,
        reason,
        tokensReturnedToYard,
        clearTurnState: playerId === ctx.focusPlayerId,
      }),
    ];

    if (options.remainingActivePlayerIds.length === 1) {
      const winnerId = options.remainingActivePlayerIds[0]!;
      events.push(
        domainEvent(LUDO_EVENT.playerWon, {
          playerId: winnerId,
          reason: 'last_player_standing',
        }),
      );
    }

    return events;
  }

  apply(event: EventEnvelope): void {
    switch (event.type) {
      case LUDO_EVENT.gameStarted:
        this.board.reset();
        this.dice.reset();
        this.state = this.freshState();
        break;

      case LUDO_EVENT.diceRolled: {
        const face = event.payload['face'] as number;
        const consecutiveSixes = event.payload['consecutiveSixes'] as number;
        this.dice.applyRoll(face);
        this.state.diceFace = face;
        this.state.consecutiveSixes = consecutiveSixes;
        const color = event.payload['playerId'] as LudoColor;
        this.state.legalMoves = this.board.getLegalMoves(color, face);
        break;
      }

      case LUDO_EVENT.turnForfeited: {
        this.state.diceFace = null;
        this.state.legalMoves = [];
        this.state.consecutiveSixes = 0;
        this.dice.clear();
        break;
      }

      case LUDO_EVENT.tokenMoved: {
        const tokenId = event.payload['tokenId'] as string;
        const to = event.payload['to'] as TokenPos;
        this.board.setTokenPosition(tokenId, structuredCloneJson(to));
        this.state.diceFace = null;
        this.state.legalMoves = [];
        this.dice.clear();
        if (!(event.payload['isSix'] as boolean)) {
          this.state.consecutiveSixes = 0;
        }
        break;
      }

      case LUDO_EVENT.tokenCaptured: {
        const tokenId = event.payload['tokenId'] as string;
        this.board.setTokenPosition(tokenId, { kind: 'yard' });
        break;
      }

      case LUDO_EVENT.tokenFinished: {
        const tokenId = event.payload['tokenId'] as string;
        this.board.setTokenPosition(tokenId, { kind: 'finished' });
        break;
      }

      case LUDO_EVENT.playerAbandoned: {
        const playerId = event.payload['playerId'] as LudoColor;
        for (const token of this.board.getTokensByColor(playerId)) {
          if (!token.isFinished()) {
            this.board.setTokenPosition(token.id, { kind: 'yard' });
          }
        }
        if (event.payload['clearTurnState'] === true) {
          this.state.diceFace = null;
          this.state.legalMoves = [];
          this.state.consecutiveSixes = 0;
          this.dice.clear();
        }
        break;
      }

      case LUDO_EVENT.playerWon: {
        const playerId = event.payload['playerId'] as string;
        if (!this.state.winners.includes(playerId)) {
          this.state.winners = [...this.state.winners, playerId];
        }
        break;
      }

      default:
        break;
    }
  }

  projectSnapshot(ctx: EngineContext): GameSnapshot {
    const tokens = this.board.getTokens().map((t) => ({
      id: t.id,
      color: t.color,
      position: t.getPosition(),
    }));

    const game = {
      diceFace: this.state.diceFace,
      consecutiveSixes: this.state.consecutiveSixes,
      legalMoves: this.state.legalMoves.map((m) => ({
        tokenId: m.tokenId,
        from: m.from,
        to: m.to,
        captures: [...m.captures],
      })),
      tokens,
      map: this.board.getLogicalMapMeta(),
      maxConsecutiveSixes: MAX_CONSECUTIVE_SIXES,
    };

    return deepFreeze({
      schemaVersion: this.schemaVersion,
      gameId: ctx.gameId,
      gameType: this.id,
      focusPlayerId: ctx.focusPlayerId,
      phaseId: ctx.phaseId,
      turnIndex: ctx.turnIndex,
      lastSequence: ctx.sequence,
      terminal: this.isTerminal(),
      winners: [...this.state.winners],
      players: this.seats,
      // Runtime enriches these; engine projection uses empty defaults.
      eliminatedPlayerIds: [],
      disconnectHolds: [],
      game,
    });
  }

  isTerminal(): boolean {
    return this.state.winners.length > 0;
  }

  getWinners(): readonly string[] {
    return this.state.winners;
  }

  private executeRoll(playerId: LudoColor): DomainEvent[] {
    const face = this.dice.roll();
    let consecutiveSixes = this.state.consecutiveSixes;
    if (face === 6) {
      consecutiveSixes += 1;
    } else {
      consecutiveSixes = 0;
    }

    const grantExtra =
      face === 6 && consecutiveSixes < MAX_CONSECUTIVE_SIXES
        ? ({ grantExtraTurn: true } as const)
        : null;

    const events: DomainEvent[] = [
      domainEvent(
        LUDO_EVENT.diceRolled,
        {
          playerId,
          face,
          consecutiveSixes,
        },
        grantExtra ? { turnDirective: grantExtra } : {},
      ),
    ];

    // Three sixes in a row: forfeit turn, no move.
    if (face === 6 && consecutiveSixes >= MAX_CONSECUTIVE_SIXES) {
      events.push(
        domainEvent(
          LUDO_EVENT.turnForfeited,
          { playerId, reason: 'three_sixes' },
          { turnDirective: { endTurn: true } },
        ),
      );
      return events;
    }

    const legal = this.board.getLegalMoves(playerId, face);
    if (legal.length === 0) {
      events.push(
        domainEvent(
          LUDO_EVENT.turnForfeited,
          { playerId, reason: 'no_legal_moves', face },
          { turnDirective: { endTurn: true } },
        ),
      );
      return events;
    }

    events.push(
      domainEvent(
        LUDO_EVENT.phaseHint,
        { phase: LUDO_PHASE.move },
        { turnDirective: { skipToPhase: LUDO_PHASE.move } },
      ),
    );
    return events;
  }

  private executeMove(playerId: LudoColor, tokenId: string): DomainEvent[] {
    const move = this.state.legalMoves.find((m) => m.tokenId === tokenId);
    if (!move) {
      throw new Error(`Illegal move for ${tokenId}`);
    }

    const face = this.state.diceFace;
    const isSix = face === 6;
    const events: DomainEvent[] = [];

    events.push(
      domainEvent(LUDO_EVENT.tokenMoved, {
        playerId,
        tokenId,
        from: move.from,
        to: move.to,
        isSix,
      }),
    );

    for (const capturedId of move.captures) {
      events.push(
        domainEvent(
          LUDO_EVENT.tokenCaptured,
          {
            tokenId: capturedId,
            byTokenId: tokenId,
            byPlayerId: playerId,
          },
          { turnDirective: { grantExtraTurn: true } },
        ),
      );
    }

    if (move.to.kind === 'finished') {
      events.push(
        domainEvent(LUDO_EVENT.tokenFinished, {
          tokenId,
          playerId,
        }),
      );
    }

    // Apply positions tentatively to evaluate win (events not yet applied).
    // Win check uses projected board state after this move.
    const wouldFinishAll =
      move.to.kind === 'finished' &&
      this.board
        .getTokensByColor(playerId)
        .every((t) => t.id === tokenId || t.isFinished());

    if (wouldFinishAll) {
      events.push(
        domainEvent(LUDO_EVENT.playerWon, {
          playerId,
        }),
      );
    }

    events.push(
      domainEvent(
        LUDO_EVENT.phaseHint,
        { phase: LUDO_PHASE.roll },
        { turnDirective: { endTurn: true } },
      ),
    );

    return events;
  }

  private freshState(): LudoInternalState {
    return {
      diceFace: null,
      consecutiveSixes: 0,
      legalMoves: [],
      winners: [],
    };
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function isLudoColor(id: string, activeColors: readonly LudoColor[]): id is LudoColor {
  return activeColors.includes(id as LudoColor);
}
