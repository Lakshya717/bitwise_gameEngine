export const LUDO_ACTION = {
  rollDice: 'ludo.rollDice',
  moveToken: 'ludo.moveToken',
} as const;

export const LUDO_EVENT = {
  gameStarted: 'ludo.gameStarted',
  diceRolled: 'ludo.diceRolled',
  turnForfeited: 'ludo.turnForfeited',
  tokenMoved: 'ludo.tokenMoved',
  tokenCaptured: 'ludo.tokenCaptured',
  tokenFinished: 'ludo.tokenFinished',
  playerWon: 'ludo.playerWon',
  playerAbandoned: 'ludo.playerAbandoned',
  phaseHint: 'ludo.phaseHint',
} as const;

export const LUDO_PHASE = {
  roll: 'roll',
  move: 'move',
} as const;
